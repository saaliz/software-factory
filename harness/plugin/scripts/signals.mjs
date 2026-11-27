// Project-local worker signals. The supervisor owns the registry; workers own only their clone mailbox.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';

const id = value => {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,95}$/.test(value ?? '') || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(value)) throw Error('Invalid signal ID');
  return value;
};
function required(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Missing ' + label);
  return value;
}
export function projectPath(root, relative) {
  required(relative, 'project-relative path');
  if (path.isAbsolute(relative) || relative.includes(':') || relative.split(/[\\/]/).includes('..')) throw Error('Expected project-relative path');
  let current = fs.realpathSync(root);
  for (const part of relative.split(/[\\/]/).filter(p => p && p !== '.')) {
    current = path.join(current, part);
    if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('Signal path crosses a link');
  }
  return current;
}
function publish(file, content, replace = false) {
  if (!replace && fs.existsSync(file)) {
    if (fs.readFileSync(file).equals(Buffer.from(content))) return;
    throw Object.assign(Error('Conflicting immutable signal at ' + path.basename(file)), { code: 'EEXIST' });
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, content, { flag: 'wx' });
  try {
    if (replace) fs.renameSync(tmp, file);
    else fs.linkSync(tmp, file);
  } catch (err) {
    if (err.code !== 'EEXIST' || !fs.readFileSync(file).equals(Buffer.from(content))) throw err;
  } finally { fs.rmSync(tmp, { force: true }); }
}
const read = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
const list = dir => fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
const json = value => JSON.stringify(value, null, 2) + '\n';

export function signals(root, { now = () => Date.now(), staleMinutes = 30 } = {}) {
  root = fs.realpathSync(root);
  if (!Number.isFinite(staleMinutes) || staleMinutes <= 0) throw Error('Expected positive staleMinutes');
  const at = () => new Date(now()).toISOString();
  const file = suffix => projectPath(root, 'tmp/ci/factory-signals/' + suffix);
  const get = (run, name) => read(file('runs/' + id(run) + '/' + name + '.json'));
  function put(run, name, fields) {
    const target = file('runs/' + id(run) + '/' + name + '.json');
    const record = read(target);
    // Preserve the first observation time across replay, including concurrent deliveries.
    if (record) {
      if (json(record.fields) !== json(fields)) throw Error('Conflicting ' + name + ' for ' + run);
      return;
    }
    try { publish(target, json({ at: at(), fields })); }
    catch (err) {
      if (err.code !== 'EEXIST' || json(read(target)?.fields) !== json(fields)) throw err;
    }
  }
  function runInfo(run) {
    const info = get(run, 'launch')?.fields;
    if (!info) throw Error('Unregistered run ' + run);
    return info;
  }
  function register(run, { lane, owner, checkout, role = 'builder' }) {
    publish(file('.gitignore'), '*\n');
    const clone = projectPath(root, checkout);
    if (!fs.statSync(clone).isDirectory()) throw Error('Checkout must be a directory');
    publish(projectPath(clone, 'tmp/ci/factory-mail/.gitignore'), '*\n');
    put(run, 'launch', { lane: required(lane, 'lane'), owner: required(owner, 'owner'), checkout, role: required(role, 'role') });
  }
  function started(run, observed) {
    const expected = projectPath(root, runInfo(run).checkout);
    if (get(run, 'finished') && !get(run, 'started')) throw Error('Launch already ended before verification');
    if (!path.isAbsolute(observed) || path.relative(expected, path.resolve(observed)) !== '') throw Error('Worker checkout mismatch');
    put(run, 'started', {});
    touch(run);
  }
  function touch(run) {
    runInfo(run);
    publish(file('runs/' + id(run) + '/lease.json'), json({ at: at() }), true);
  }
  function finish(run, result) {
    runInfo(run);
    if (!Number.isInteger(result.exitCode)) throw Error('Expected integer exit code');
    projectPath(root, result.evidence);
    put(run, 'finished', { exitCode: result.exitCode, evidence: result.evidence,
      reason: required(result.reason, 'finish reason'), command: result.command ?? null, outerCode: result.outerCode ?? null, incident: id(result.incident ?? 'worker-exit') });
  }
  function proof(run, data) {
    runInfo(run);
    if (![data.passed, data.failed].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('Invalid proof counts');
    projectPath(root, data.evidence);
    put(run, 'proof-' + id(data.gate), { gate: data.gate, revision: required(data.revision, 'revision'), passed: data.passed, failed: data.failed, evidence: data.evidence });
  }
  function relay(run, info) {
    const clone = projectPath(root, info.checkout);
    const cloneExists = fs.existsSync(clone);
    const mailbox = 'tmp/ci/factory-mail/' + id(run) + '/';
    const inbox = cloneExists ? projectPath(clone, mailbox + 'worker-inbox') : null;
    const questions = [];
    const center = 'mail/' + id(run) + '/';
    for (const entry of (inbox ? list(inbox) : []).filter(n => n.endsWith('.md'))) {
      id(entry.slice(0, -3));
      const incoming = projectPath(clone, mailbox + 'worker-inbox/' + entry);
      const st = fs.statSync(incoming);
      if (!st.isFile() || st.size > 65536) throw Error('Invalid mailbox message ' + entry);
      publish(file(center + 'requests/' + entry), fs.readFileSync(incoming));
    }
    for (const entry of list(file(center + 'requests')).filter(n => n.endsWith('.md'))) {
      const key = id(entry.slice(0, -3));
      const answer = file(center + 'replies/' + entry);
      let state = fs.existsSync(answer) ? 'answered' : 'needs_answer';
      if (fs.existsSync(file(center + 'resumed/' + key + '.ack'))) state = 'resumed';
      else if (fs.existsSync(answer) && cloneExists) {
        publish(projectPath(clone, mailbox + 'worker-outbox/' + entry), fs.readFileSync(answer));
        state = 'answered';
        if (fs.existsSync(projectPath(clone, mailbox + 'worker-resumed/' + key + '.ack'))) {
          publish(file(center + 'resumed/' + key + '.ack'), '');
          state = 'resumed';
        }
      }
      questions.push({ run, id: key, owner: info.owner, state, at: fs.statSync(file(center + 'requests/' + entry)).mtime.toISOString() });
    }
    return questions;
  }
  function request(run, question, body) {
    const clone = projectPath(root, runInfo(run).checkout);
    required(body, 'question');
    if (Buffer.byteLength(body) > 65536) throw Error('Question exceeds 64 KiB');
    publish(projectPath(clone, 'tmp/ci/factory-mail/' + run + '/worker-inbox/' + id(question) + '.md'), body);
    relay(run, runInfo(run));
  }
  function resumed(run, question) {
    const clone = projectPath(root, runInfo(run).checkout);
    const folder = 'tmp/ci/factory-mail/' + run;
    if (!fs.existsSync(projectPath(clone, folder + '/worker-outbox/' + id(question) + '.md'))) throw Error('No delivered reply');
    publish(projectPath(clone, folder + '/worker-resumed/' + question + '.ack'), '');
  }
  function message(run, question) {
    runInfo(run);
    return fs.readFileSync(file('mail/' + run + '/requests/' + id(question) + '.md'), 'utf8');
  }
  function handoff(note) {
    required(note, 'handoff');
    if (Buffer.byteLength(note) > 2048) throw Error('Handoff exceeds 2 KiB');
    publish(file('handoff.json'), json({at:at(), note}), true);
  }
  const lastHandoff = () => read(file('handoff.json'));
  function reply(run, question, body) {
    runInfo(run);
    const base = 'mail/' + id(run) + '/';
    if (!fs.existsSync(file(base + 'requests/' + id(question) + '.md'))) throw Error('Unknown question');
    publish(file(base + 'replies/' + question + '.md'), required(body, 'reply'));
  }
  function acknowledge(run, resolved = false) {
    if (!get(run, 'finished')) throw Error('No finished run');
    put(run, resolved ? 'resolved' : 'acknowledged', {});
  }
  function supervisor(observedAt = at()) {
    const time = Date.parse(observedAt);
    if (!Number.isFinite(time) || time > now() + 5000) throw Error('Invalid supervisor observation time');
    publish(file('supervisor.json'), json({ at: new Date(time).toISOString() }), true);
  }
  function jobs(items) {
    if (!Array.isArray(items)) throw Error('Expected observed jobs');
    const rows = items.map(({lane, label, state}) => {
      if (!['running', 'queued', 'needs_answer'].includes(state)) throw Error('Invalid job state');
      return { lane: required(lane, 'lane'), label: required(label, 'label'), state, observedAt: at() };
    });
    publish(file('jobs.json'), json(rows), true);
  }
  function lane(lane, data) {
    id(required(lane, "lane").toLowerCase());
    if (!['ready','blocked','waiting for dependency','idle'].includes(data.state)) throw Error('Invalid planned lane state');
    const fields = Object.fromEntries(['name','owner','reason','next'].map(k => [k, required(data[k], k)]));
    publish(file('lanes/' + lane + '.json'), json({ lane, ...fields, state: data.state, at: at() }), true);
  }
  function refresh() {
    const runs = [], questions = [], incidents = new Map(), errors = [];
    for (const run of list(file('runs'))) {
      const registered = get(run, 'launch');
      if (!registered) continue; // The creator may still be publishing its atomic registration.
      const info = registered.fields, start = get(run, 'started'), end = get(run, 'finished');
      const leaseAt = get(run, 'lease')?.at ?? get(run, 'launch').at;
      const stale = now() - Date.parse(leaseAt) > staleMinutes * 60000;
      const state = end ? (!start ? 'launch_failed' : end.fields.exitCode ? 'failed' : 'finished') : stale ? 'stale' : start ? 'running' : 'launching';
      const proofs = list(file('runs/' + run)).filter(n => n.startsWith('proof-') && n.endsWith('.json')).map(n => get(run, n.slice(0, -5)).fields);
      runs.push({ run, leaseAt, acknowledged: Boolean(get(run, 'acknowledged') || get(run, 'resolved')), lane: info.lane, role: info.role, owner: info.owner, state, evidence: end?.fields.evidence ?? null, proofs });
      if (end && ['launch_failed', 'failed'].includes(state) && !get(run, 'resolved')) {
        const key = JSON.stringify([info.lane, info.owner, end.fields.incident]);
        const group = incidents.get(key) ?? { lane: info.lane, owner: info.owner, kind: end.fields.incident, acknowledged: true, occurrences: [] };
        group.acknowledged &&= Boolean(get(run, 'acknowledged'));
        group.occurrences.push({ run, at: end.at, ...end.fields });
        incidents.set(key, group);
      }
      try { questions.push(...relay(run, info)); }
      catch (e) { errors.push({ run, message: e.message }); }
    }
    const beat = read(file('supervisor.json'));
    const waiting = new Set(questions.filter(q => q.state === 'needs_answer').map(q => q.run));
    const snapshot = { schema: 'factory/signals@1', at: at(), supervisorAt: beat?.at ?? null, staleMinutes,
      supervisor: !beat || now() - Date.parse(beat.at) > staleMinutes * 60000 ? 'stale' : 'online',
      runningBuilders: runs.filter(r => r.role === 'builder' && r.state === 'running' && !waiting.has(r.run)).length,
      jobs: read(file('jobs.json')) ?? [], lanePlans: list(file('lanes')).filter(n => n.endsWith('.json')).map(n => read(file('lanes/' + n))), runs, incidents: [...incidents.values()], questions, errors };
    publish(projectPath(root, 'tmp/ci/signals.json'), json(snapshot), true);
    return snapshot;
  }
  function trimLogs(days = 7) {
    if (!Number.isFinite(days) || days < 0) throw Error('Expected non-negative retention days');
    const snapshot = refresh();
    const protectedRuns = new Set([
      ...snapshot.incidents.flatMap(i => i.occurrences.map(o => o.run)),
      ...snapshot.questions.filter(q => q.state !== 'resumed').map(q => q.run),
      ...snapshot.errors.map(e => e.run),
    ]);
    const trimmed = [];
    for (const r of snapshot.runs) {
      const end = get(r.run, 'finished');
      if (!end || protectedRuns.has(r.run) || r.proofs.some(p => p.failed) && !r.acknowledged || now() - Date.parse(end.at) < days * 86400000) continue;
      const base = 'runs/' + r.run + '/';
      for (const name of list(file(base)).filter(n => /^(?:stdout\.jsonl|stderr\.log)(?:\.\d+)?$/.test(n))) {
        fs.unlinkSync(file(base + name));
        trimmed.push(r.run + '/' + name);
      }
    }
    return trimmed;
  }
  return { message, request, resumed, handoff, lastHandoff, jobs, lane, trimLogs, register, started, touch, finish, proof, reply, acknowledge, supervisor, refresh };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { root, config } = loadConfig();
    const service = signals(root, { staleMinutes: config.heartbeat?.supervisorStaleMinutes ?? 30 });
    const [action, run, arg] = process.argv.slice(2);
    if (action === 'lane') service.lane(run, JSON.parse(fs.readFileSync(arg, 'utf8')));
    else if (action === 'register') service.register(run, JSON.parse(fs.readFileSync(arg, 'utf8')));
    else if (action === 'started') service.started(run, arg);
    else if (action === 'touch') service.touch(run);
    else if (action === 'finish' || action === 'proof') service[action](run, JSON.parse(fs.readFileSync(arg, 'utf8')));
    else if (action === 'reply') service.reply(run, arg, fs.readFileSync(0, 'utf8'));
    else if (action === 'ack' || action === 'resolve') service.acknowledge(run, action === 'resolve');
    else if (action === 'supervisor') service.supervisor();
    else if (action === 'trim') service.trimLogs(run === undefined ? config.workerSignals?.retentionDays ?? 7 : Number(run));
    else if (action !== 'watch' && action !== 'refresh') throw Error('Expected register, started, finish, proof, reply, ack, resolve, supervisor or refresh');
    const snapshot = service.refresh();
    console.log(JSON.stringify(snapshot));
    if (snapshot.errors.length) process.exitCode = 1;
    if (action === 'watch') {
      const tick = () => {
        try { service.trimLogs(config.workerSignals?.retentionDays ?? 7); }
        catch (err) { console.error(err.message); }
      };
      setInterval(tick, 60000);
    }
  } catch (err) { console.error(err.message); process.exitCode = 1; }
}
