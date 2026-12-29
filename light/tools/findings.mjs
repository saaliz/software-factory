// The finding counter: review findings by kind, over the work items under work/ (merged or not, must-fix and can-follow alike).
//   node factory/tools/findings.mjs [--json]
// Each finding line under an item's "## Review" ends in one kind word in brackets, e.g. "- can follow: rename x [readability]"
// (the kinds are in gate.mjs KINDS; factory/skills/factory/references/review.md says what each means). It reads only item.md files,
// decides nothing and refuses nothing. A finding with no kind word is counted as "unkinded" so the gap shows in the number.
// Exit 0 always, except 2 on bad usage.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sections, reviewFindings, KINDS } from './gate.mjs';
import { items } from './blocked.mjs';

/** { kinds: { kind: { 'must-fix', 'can-follow' } }, unkinded, total, items } over every work item under root/work. */
export function count(root) {
  const kinds = Object.fromEntries([...KINDS, 'unkinded'].map((k) => [k, { 'must-fix': 0, 'can-follow': 0 }]));
  let total = 0;
  const list = items(root);
  for (const item of list) {
    const file = path.join(root, item, 'item.md');
    for (const f of reviewFindings(sections(fs.readFileSync(file, 'utf8')))) { kinds[f.kind ?? 'unkinded'][f.severity]++; total++; }
  }
  return { items: list.length, total, kinds };
}

export function report(c) {
  const rows = Object.entries(c.kinds).map(([k, v]) => `  ${k.padEnd(12)} must-fix ${String(v['must-fix']).padStart(3)}   can-follow ${String(v['can-follow']).padStart(3)}`);
  return [`${c.total} findings in ${c.items} work items`, ...rows].join('\n');
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--json')) { console.error('usage: findings.mjs [--json]'); process.exit(2); }
  const c = count(process.cwd());
  console.log(args.includes('--json') ? JSON.stringify(c, null, 2) : report(c));
}
