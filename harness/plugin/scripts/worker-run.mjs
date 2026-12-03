// Wrap the project's existing command and sandbox unchanged. stdout is a vendor-specific NDJSON stream.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { signals, projectPath, sourceAdmission } from './signals.mjs';
import { eventObserver } from './worker-events.mjs';
import { codexObserver } from './codex-signals.mjs';
import { lineReader, rotatingLog } from './worker-log.mjs';

export function workerObserver(vendor, service, run, evidence) {
  if (vendor === 'factory') return eventObserver(service, run, evidence);
  const observer = codexObserver(service, run, evidence);
  if (vendor === 'codex') return observer;
  if (vendor !== 'claude') throw Error('Expected codex or claude');
  let first, resultError = false;
  return {
    line(line) {
      const entry = JSON.parse(line);
      if (entry.type === 'result' && (entry.is_error || entry.subtype !== 'success')) resultError = true;
      for (const part of Array.isArray(entry.message?.content) ? entry.message.content : []) {
        if (!first && part.type === 'tool_use' && ['Bash', 'PowerShell'].includes(part.name)) first = { id: part.id, command: part.input?.command };
        if (!first || part.type !== 'tool_result' || first.id !== part.tool_use_id) continue;
        const output = Array.isArray(part.content) ? part.content.filter(b => b.type === 'text').map(b => b.text).join('\n') : part.content;
        observer.line(JSON.stringify({ type: 'item.completed', item: { type: 'command_execution', command: first.command,
          exit_code: part.is_error ? 1 : 0, aggregated_output: output } }));
      }
    },
    end(code, streamError) { return observer.end(code, streamError ?? (resultError ? 'Claude reported a failed result' : null)); },
  };
}

export async function launch(root, run, spec, options = {}) {
  const protocol = spec.protocol ?? (['codex','claude'].includes(spec.vendor) ? spec.vendor : 'factory');
  if (!['factory', 'codex', 'claude'].includes(protocol) || typeof spec.executable !== 'string' || !spec.executable || !Array.isArray(spec.args) || !spec.args.every(x => typeof x === 'string')) throw Error('Invalid worker command');
  const service = signals(root, options);
  service.register(run, spec);
  // Exclusive ownership prevents two children sharing a run ID or appending to the same rotated segments.
  const base = 'tmp/ci/factory-signals/runs/' + run;
  fs.writeFileSync(projectPath(root, base + '/launcher.claim'), 'claimed\n', { flag: 'wx' });
  const evidence = base + '/stdout.jsonl';
  const stdout = rotatingLog(projectPath(root, evidence), options.log);
  const stderr = rotatingLog(projectPath(root, base + '/stderr.log'), options.log);
  const observer = workerObserver(protocol, service, run, evidence);
  let parseError, closeError;
  const reader = lineReader(line => {
    try { observer.line(line); } catch (e) { parseError ??= e.message; }
  });
  // Under the native adapter register() already published the launch in the snapshot inside its guard; a second refresh would be redundant.
  if (!sourceAdmission) service.refresh();
  const child = spawn(spec.executable, spec.args, {
    cwd: projectPath(root, spec.checkout), shell: false, windowsHide: true, stdio: ['inherit', 'pipe', 'pipe'],
    env: { ...process.env, FACTORY_RUN_ID: run, FACTORY_MAILBOX: 'tmp/ci/factory-mail/' + run },
  });
  function capture(operation) {
    try { operation(); } catch (e) { closeError ??= e.message; child.kill(); }
  }
  if (options.forwardOutput) {
    child.stdout.pipe(process.stdout, { end: false });
    child.stderr.pipe(process.stderr, { end: false });
  }
  child.stdout.on('data', b => capture(() => { stdout(b); reader.chunk(b); }));
  child.stderr.on('data', b => capture(() => stderr(b)));
  const timer = setInterval(() => capture(() => service.touch(run)), 30000);
  child.on('error', err => { closeError ??= err.message; });
  const code = await new Promise(resolve => child.once('close', c => resolve(c ?? 1)));
  clearInterval(timer);
  reader.end();
  if (closeError || parseError) stderr(Buffer.from('\nLauncher: ' + (closeError ?? parseError) + '\n'));
  observer.end(code, closeError ? 'Launcher failed; see stderr.log' : parseError ? 'Invalid structured event; see stderr.log' : null);
  const final = service.refresh().runs.find(row => row.run === run);
  return final.state === 'finished' ? 0 : 1;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [run, specFile] = process.argv.slice(2);
    const { root, config } = loadConfig();
    const options = { staleMinutes: config.heartbeat?.supervisorStaleMinutes ?? 30, log: config.workerSignals?.log };
    process.exitCode = await launch(root, run, JSON.parse(fs.readFileSync(specFile, 'utf8')), options);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
