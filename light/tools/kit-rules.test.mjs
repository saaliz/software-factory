// Two things the kit's own text must hold: the bug route never lets a sealed test be changed, and the examples name no real project.
//   node --test light/tools/kit-rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

test('the bug route says a sealed test goes only to the independent test writer', () => {
  assert.match(read('skills/verify/SKILL.md'), /A sealed test goes only to the independent test writer/);
});

test('the toy project and the installer guard use made-up names', () => {
  assert.equal(read('light/tools/verify-rules.test.mjs').split(/\r?\n/)[0], '// The verify rules, with a made-up toy project\'s names.');
  assert.match(JSON.parse(read('trials/toy-line/factory/line.json'))._, /^The toy project's line: a made-up second project/);
  assert.match(read('init.test.mjs'), /const nouns = \[\.\.\.MADE_UP_NOUNS, \.\.\.\(process\.env\.KIT_NOUNS/);
});
