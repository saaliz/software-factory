// Optional adapter for a captured Codex JSONL stream. A launcher may feed the same observer live.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { signals } from './signals.mjs';
import { loadConfig } from './config.mjs';

export function codexObserver(service, run, evidence) {
  let ready = false, failure, firstCommand;
  return {
    line(line) {
      if (ready || failure || !line.trim()) return;
      const event = JSON.parse(line);
      const item = event.item;
      if (event.type !== 'item.completed' || item?.type !== 'command_execution') return;
      // The adapter requires a standalone checkout check as the first executed command.
      const command = String(item.command ?? '').trim();
      firstCommand = /Get-Location/i.test(command) ? 'Get-Location' : /git rev-parse --show-toplevel/.test(command) ? 'git rev-parse --show-toplevel' : /\bpwd\b/.test(command) ? 'pwd' : 'other command (see local evidence)';
      if (item.exit_code !== 0 || !Number.isInteger(item.exit_code)) {
        const provisioning = String(item.aggregated_output ?? '').includes('app runtime provisioning service is unavailable');
        failure = { exitCode: Number.isInteger(item.exit_code) ? item.exit_code : 1,
          incident: provisioning ? 'runtime-provisioning' : 'first-command-failed',
          reason: provisioning ? 'Worker runtime provisioning service unavailable' : 'First worker command failed before checkout verification' };
      } else if (/(?:^|\s-Command\s+|\s-l?c\s+)["']?(?:git rev-parse --show-toplevel|\(Get-Location\)\.Path|pwd)["']?$/i.test(command)) {
        try { service.started(run, String(item.aggregated_output ?? '').trim()); ready = true; }
        catch { failure = { exitCode: 1, incident: 'checkout-mismatch', reason: 'Checkout verification returned an unexpected directory' }; }
      } else {
        failure = { exitCode: 1, incident: 'unverified-checkout', reason: 'First worker command did not verify its checkout' };
      }
    },
    end(outerCode, streamError) {
      if (!Number.isInteger(outerCode)) throw Error('Expected launcher exit code');
      const diagnostic = streamError ? { exitCode: outerCode || 1, incident: 'worker-stream-error', reason: streamError } : null;
      service.finish(run, { evidence, command: firstCommand ?? null, outerCode, ...(failure ?? diagnostic ?? { exitCode: ready ? outerCode : outerCode || 1,
        incident: ready ? 'worker-exit' : 'unverified-checkout', reason: ready ? 'Worker process ended' : 'No verified first command' }) });
    },
  };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [run, evidence, code] = process.argv.slice(2);
    const { root, config } = loadConfig();
    const relative = path.relative(fs.realpathSync(root), fs.realpathSync(path.resolve(root, evidence)));
    if (!relative || relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) throw Error('Log must belong to this project');
    if (!/^-?\d+$/.test(code ?? '')) throw Error('Expected outer exit code');
    const service = signals(root, { staleMinutes: config.heartbeat?.supervisorStaleMinutes ?? 30 });
    const observer = codexObserver(service, run, relative.replaceAll(path.sep, '/'));
    for await (const line of readline.createInterface({ input: fs.createReadStream(path.join(root, relative)), crlfDelay: Infinity })) observer.line(line);
    observer.end(Number(code));
    service.refresh();
  } catch (err) { console.error(err.message); process.exitCode = 1; }
}
