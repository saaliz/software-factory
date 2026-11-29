// The chat host owns the schedule. This tool describes and checks its destination.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const installedRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const method = 'factory/methods/project-heartbeat.md';

function route(chatRoot, chatId) {
  if (!chatRoot || !path.isAbsolute(chatRoot) || !chatId || /[\s\[\]]/u.test(chatId)) {
    throw Error('Supply the absolute project folder and orchestration chat ID from the host.');
  }
  const root = fs.realpathSync.native(installedRoot);
  if (path.relative(root, fs.realpathSync.native(chatRoot)) || path.relative(root, fs.realpathSync.native('.'))) {
    throw Error('Run the installed tool in the project folder assigned to this orchestration chat.');
  }
  const identity = process.platform === 'win32' ? root.toLowerCase() : root;
  const key = createHash('sha256').update(identity).digest('hex').slice(0, 20);
  const file = path.join(root, 'factory/harness.json');
  const minutes = fs.existsSync(file) ? readJson(file).heartbeatMinutes ?? 10 : 10;
  if (!Number.isSafeInteger(minutes) || minutes < 1) throw Error('heartbeatMinutes must be a positive integer');
  const marker = '[factory-heartbeat ' + key + ' ' + chatId + ']';
  return {
    project:root, key, name:path.basename(root) + ' orchestration heartbeat (' + key + ')',
    targetThreadId:chatId, minutes, marker,
    instruction:marker + '\nOn each scheduled wake in this orchestration chat, follow ' + method +
      ' under "Verify and report a handoff". Use the project check-in. Verify the return, scheduled detection and resulting start or hold. Report the verified handoff once in this chat with its times and evidence.\n[/factory-heartbeat]',
  };
}

function readJson(source) {
  return JSON.parse(fs.readFileSync(source, 'utf8').replace(/^\uFEFF/, ''));
}

function checkEvidence(root, file) {
  if (typeof file !== 'string' || !file.trim() || path.isAbsolute(file)) throw Error('Expected a project-relative receipt path');
  const actual = fs.realpathSync.native(path.resolve(root, file));
  const relative = path.relative(root, actual);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw Error('Receipt is outside this project');
  const stat = fs.statSync(actual);
  if (!stat.isFile() || !stat.size) throw Error('Expected a nonempty receipt file');
}

function reconcile(schedules, expected, knownId) {
  if (!Array.isArray(schedules)) throw Error('Supply the host schedule list as JSON');
  const prefix = '[factory-heartbeat ' + expected.key + ' ';
  const matches = schedules.filter(s => (knownId && s.id === knownId) || s.name === expected.name || s.prompt?.includes(prefix));
  if (matches.length > 1) throw Error('Multiple schedules match this project. Resolve their ownership in the host.');
  const schedule = matches[0];
  if (!schedule && knownId) throw Error('Recorded heartbeat missing from host inventory. Recheck its disposition.');
  if (!schedule) {
    const unclassified = schedules.filter(s => s.kind === 'heartbeat' && s.targetThreadId === expected.targetThreadId);
    if (unclassified.length) return {action:'inspect', candidates:unclassified.map(s => s.id)};
    return {...expected, action:'create', prompt:expected.instruction};
  }
  if (!schedule.id || schedule.kind !== 'heartbeat' || typeof schedule.prompt !== 'string') throw Error('Expected an existing chat heartbeat');
  if (schedule.status === 'PAUSED') throw Error('The project heartbeat is paused. Preserve the pause until the owner resumes it.');
  if (knownId && schedule.id !== knownId) throw Error('The recorded automation ID and matching schedule disagree');
  if (schedule.targetThreadId !== expected.targetThreadId && !knownId) {
    throw Error('Confirm takeover of the existing orchestration chat and supply its recorded automation ID.');
  }
  const blocks = [...schedule.prompt.matchAll(/\[factory-heartbeat [^\]\r\n]+\][\s\S]*?\[\/factory-heartbeat\]/g)];
  if ((schedule.prompt.match(/\[factory-heartbeat /g) ?? []).length !== blocks.length ||
      blocks.length > 1 || (blocks.length && !blocks[0][0].startsWith(prefix))) {
    throw Error('Conflicting or incomplete project routing instructions');
  }
  let prompt = schedule.prompt;
  if (!blocks.length) prompt = [prompt,expected.instruction].filter(Boolean).join('\n\n');
  else if (blocks[0][0].replace(/\r\n/g,'\n') !== expected.instruction) {
    prompt = prompt.replace(blocks[0][0], () => expected.instruction);
  }
  const current = schedule.targetThreadId === expected.targetThreadId && schedule.status === 'ACTIVE' && schedule.prompt === prompt;
  return {action:current ? 'reuse' : 'update', automationId:schedule.id, targetThreadId:expected.targetThreadId, prompt};
}

function verify(schedule, expected) {
  if (!schedule || typeof schedule.id !== 'string' || !schedule.id.trim() || schedule.kind !== 'heartbeat' ||
      schedule.status !== 'ACTIVE' || schedule.targetThreadId !== expected.targetThreadId) {
    throw Error('The host must confirm an active heartbeat targeting this orchestration chat.');
  }
  const markers = typeof schedule.prompt === 'string' ? schedule.prompt.match(/\[factory-heartbeat [^\]\r\n]+\]/g) : [];
  if (markers?.length !== 1 || markers[0] !== expected.marker || !schedule.prompt.replace(/\r\n/g,'\n').includes(expected.instruction)) {
    throw Error('The saved heartbeat instructions do not match this project and chat.');
  }
  return {automationId:schedule.id, project:expected.project, targetThreadId:expected.targetThreadId};
}

function pickup(event, expected) {
  const destination = verify(event.schedule, expected);
  const wake = event.wake;
  if (wake?.kind !== 'heartbeat' || wake.automationId !== destination.automationId ||
      wake.targetThreadId !== destination.targetThreadId) throw Error('Expected the registered scheduled wake');
  const returned = event.returned;
  const outcome = event.outcome;
  const present = value => typeof value === 'string' && value.trim().length > 0;
  if (![event.item, event.revision, returned?.run, returned?.evidence, outcome?.evidence].every(present)) {
    throw Error('Missing item, revision, predecessor run or receipt reference');
  }
  if (!(outcome.state === 'started' && present(outcome.run) && outcome.run !== returned.run) &&
      !(outcome.state === 'held' && [outcome.owner, outcome.reason, outcome.resumeOn].every(present))) {
    throw Error('Expected a started successor or an owned hold with its reason and resume condition');
  }
  function time(value) {
    if (!present(value) || !/(?:Z|[+-]\d\d:\d\d)$/i.test(value)) return NaN;
    return Date.parse(value);
  }
  const detected = time(event.detectedAt);
  const returnTime = time(returned.at);
  if (!(returnTime <= detected && time(wake.at) <= detected && detected <= time(outcome.at) && time(outcome.at) <= Date.now())) {
    throw Error('The timestamps must show a scheduled detection followed by the verified action');
  }
  for (const receipt of [returned.evidence, event.detectionEvidence, outcome.evidence]) checkEvidence(expected.project, receipt);
  const reference = createHash('sha256').update(JSON.stringify([expected.key, event.item, returned.run, event.revision])).digest('hex').slice(0, 20);
  return {...destination, reference, item:event.item, revision:event.revision, returned, detectedAt:event.detectedAt, detectionEvidence:event.detectionEvidence,
    pickupSeconds:(detected - returnTime) / 1000, outcome};
}

try {
  const [op, chatRoot, chatId, knownId] = process.argv.slice(2);
  const expected = route(chatRoot, chatId);
  let result;
  if (op === 'plan') result = expected;
  else if (op === 'reconcile') result = reconcile(readJson(0), expected, knownId);
  else if (op === 'verify') result = verify(readJson(0), expected);
  else if (op === 'pickup') result = pickup(readJson(0), expected);
  else throw Error('Expected plan, reconcile, verify or pickup, followed by the host project folder and chat ID');
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
