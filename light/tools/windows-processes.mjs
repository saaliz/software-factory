// Windows has no lsof: ask the process table which command lines or executables name a folder, for orphans.mjs.
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function windowsProcessesIn(dir) {
  const normalize = value => value.toLowerCase().replaceAll('/', '\\');
  const target = normalize(path.resolve(dir));
  const query = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); Get-CimInstance Win32_Process -ErrorAction Stop | Select-Object ProcessId,CommandLine,ExecutablePath | ConvertTo-Json -Compress'],
  { encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
  const found = [];
  if (query.status !== 0) return { checked: false, found };
  try {
    for (const entry of [].concat(JSON.parse(query.stdout))) {
      if (entry.ProcessId === process.pid || entry.ProcessId === query.pid) continue;
      const values = [entry.CommandLine, entry.ExecutablePath].filter(Boolean).map(normalize);
      if (values.some(value => value.includes(target))) found.push({ pid: entry.ProcessId, what: 'command line or executable uses the worktree' });
    }
  } catch { return { checked: false, found }; }
  return { checked: true, found };
}
