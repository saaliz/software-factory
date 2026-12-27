// Two things the kit's own text must hold: the bug route never lets a sealed test be changed, and the examples name no real project.
//   node --test light/tools/kit-rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

test('the bug route says a sealed test goes only to the independent test writer', () => {
  assert.match(read('skills/verify/SKILL.md'), /A sealed test goes only to the independent test writer/);
});
