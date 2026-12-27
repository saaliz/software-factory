// Windows has no lsof: ask the process table which command lines or executables name a folder, for orphans.mjs and disk.mjs.
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const normalize = value => value.toLowerCase().replaceAll('/', '\\');

/** Every other process, asked once: { checked, list: [{ pid, values }] }. */
export function windowsProcesses() {
  const query = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); Get-CimInstance Win32_Process -ErrorAction Stop | Select-Object ProcessId,CommandLine,ExecutablePath | ConvertTo-Json -Compress'],
  { encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
  if (query.status !== 0) return { checked: false, list: [] };
  try {
    const list = [].concat(JSON.parse(query.stdout))
      .filter(entry => entry.ProcessId !== process.pid && entry.ProcessId !== query.pid)
      .map(entry => ({ pid: entry.ProcessId, values: [entry.CommandLine, entry.ExecutablePath].filter(Boolean).map(normalize) }));
    return { checked: true, list };
  } catch { return { checked: false, list: [] }; }
}

/** Those of an already read process list that name dir, as a Windows path or as a shell's /d/... path. */
export function processesNaming(dir, { checked, list }) {
  const target = normalize(path.resolve(dir));
  const forms = [target, target.replace(/^([a-z]):\\/, '\\$1\\')];
  const found = list.filter(p => p.values.some(value => forms.some(form => value.includes(form))))
    .map(p => ({ pid: p.pid, what: 'command line or executable uses the worktree' }));
  return { checked, found };
}

export function windowsProcessesIn(dir) {
  return processesNaming(dir, windowsProcesses());
}
