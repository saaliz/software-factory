// Prints one criterion's register text: node scripts/register.mjs <id>
import fs from 'node:fs';
const id = process.argv[2];
const line = fs.readFileSync(new URL('../register.md', import.meta.url), 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${id}: `));
if (!line) process.exit(1);
console.log(line.slice(id.length + 2));
