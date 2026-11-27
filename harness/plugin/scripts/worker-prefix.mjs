// Native executable prefix for a project launcher that already supplies sandbox flags, stdin and accounting.
import path from 'node:path';
import { launch } from './worker-run.mjs';
const [root, run, lane, owner, vendor, executable, ...args] = process.argv.slice(2);
try {
  if (!root || !path.isAbsolute(root)) throw Error('Supply absolute project root, run, lane, owner, vendor and native executable');
  process.exitCode = await launch(root, run, {lane, owner, role:'builder', vendor, executable, args,
    checkout:path.relative(root, process.cwd()) || '.'}, {forwardOutput:true});
} catch (err) { console.error(err.message); process.exitCode=1; }
