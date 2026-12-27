// The container check before a folder is removed: what it takes for an answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { containers } from './orphans.mjs';

const docker = (gone) => (_, args) => {
  if (args[0] === 'ps') return { status: 0, stdout: 'aaa\nbbb\n' };
  if (args[0] === 'inspect' && args.at(-1) === 'bbb') return { status: 1, stderr: gone };
  return { status: 0, stdout: args[0] === 'inspect' ? '/kept|C:\\work\\x\n' : 'Docker version 1' };
};

test('a container gone between the list and the question mounts nothing; any other failure is still no answer', () => {
  const answered = containers({ run: docker('Error: No such object: bbb') });
  assert.equal(answered.checked, true);
  assert.deepEqual(answered.list.map((c) => c.name), ['kept']);
  assert.equal(containers({ run: docker('error during connect: the daemon is not running') }).checked, false);
});
