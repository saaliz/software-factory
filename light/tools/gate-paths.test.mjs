// Release B: item 14 (the gate runs the real path, and a denied one, as the seal names them) and the one wiring tool
// (the earlier item 5 with item 16 folded in: pairs of name lists, compared, inside the proof).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { seal, addPaths, check, parseReal, parseDenied, mergePaths, stamp } from './seal.mjs';
import { prove, proofProblems, canStart, state, sealedPathProblems, realPathMode, runRed } from './gate.mjs';
import { wiringPairs, compare, namesIn, runPair, runWiring, pairRed, pairWhy, report } from './wiring.mjs';
import { createHash } from 'node:crypto';
import { itemBlocks } from './blocked.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const item = 'work/01-sign-in';
const GREEN = 'node -e "process.exit(0)"';
const PROOF = 'entry :: node --test tests/sealed :: the check removed :: not ok 1 - a wrong password is refused';
const ITEM = `# Sign in\n\n## Criteria\n- A teacher signs in\n- A wrong password is refused\n\n## Seal\n\n## Review\n\n## Release\n`;
// A stand-in for a project's own command: prints lines, then exits with a code.
const say = (lines, code = 0) => `node -e "${[].concat(lines).map((l) => `console.log('${l}');`).join('')}process.exit(${code})"`;
const OK = `sign-in :: ${say(['starting', '200 signed in'])} :: 200 signed in`;
const NO = `sign-in :: ${say('403 not allowed', 1)} :: 403 not allowed`;

function project({ paths = {}, mode, built = false, sealed = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-paths-'));
  fs.mkdirSync(path.join(root, 'work', '01-sign-in'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests', 'sealed'), { recursive: true });
  fs.mkdirSync(path.join(root, 'factory'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory', 'build-order'), 'tests-first\n');
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'x\n');
  fs.writeFileSync(path.join(root, item, 'item.md'), ITEM);
  if (mode) fs.writeFileSync(path.join(root, 'factory', 'real-path'), `${mode}\n`);
  if (built) fs.writeFileSync(path.join(root, item, '3-build.md'), 'built\n');
  if (sealed) seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN }, [PROOF], paths);
  return root;
}
const wiring = (root, pairs) => fs.writeFileSync(path.join(root, 'factory', 'wiring.json'), JSON.stringify({ pairs }));

test('item 14: a real line and a denied line are read in three parts; "not built" and "none" are said in words', () => {
  assert.deepEqual(parseReal('sign-in :: curl -s host/sign-in :: 200'), { port: 'sign-in', command: 'curl -s host/sign-in', last: '200' });
  assert.deepEqual(parseReal('report job :: not built'), { port: 'report job', built: false });
  assert.deepEqual(parseReal('none - the item changes a library only'), { none: 'the item changes a library only' });
  // The last line may itself hold "::" (a test runner's); only the first two part the line.
  assert.deepEqual(parseReal('a :: run :: tests/a.py::test_x PASSED').last, 'tests/a.py::test_x PASSED');
  assert.deepEqual(parseDenied('sign-in :: curl -s host/sign-in :: 403'), { port: 'sign-in', command: 'curl -s host/sign-in', last: '403' });
  assert.deepEqual(parseDenied('report job :: none - it runs as the system'), { port: 'report job', none: 'it runs as the system' });
  for (const bad of ['', 'sign-in', 'sign-in :: curl', 'sign-in :: <command> :: 200', 'sign-in :: curl :: <its last line>', ':: curl :: 200', 'none -']) assert.throws(() => parseReal(bad), /a real path names its port/, bad);
  for (const bad of ['sign-in', 'sign-in :: not built', 'sign-in :: none -', 'sign-in :: <command> :: 403']) assert.throws(() => parseDenied(bad), /a denied call names its port/, bad);
});

test('item 14: the seal keeps the lines; one named later fills a gap and never changes what is named without a reseal', () => {
  const root = project({ paths: { real: [OK, 'report :: not built'], denied: [NO] } });
  let c = check(root, item);
  assert.deepEqual(c.real.map((e) => [e.port, Boolean(e.command)]), [['sign-in', true], ['report', false]]);
  assert.deepEqual(c.denied.map((e) => e.port), ['sign-in']);
  const before = c.stamp;
  // Naming the port that was not built, and its denied line: the stamp changes, so an old proof is stale.
  addPaths(root, item, { real: [`report :: ${say('3 rows')} :: 3 rows`], denied: ['report :: none - it runs as the system'] });
  c = check(root, item);
  assert.equal(c.real[1].last, '3 rows');
  assert.deepEqual(c.denied[1], { port: 'report', none: 'it runs as the system' });
  assert.notEqual(c.stamp, before);
  // The same line again changes nothing; a different command for a named port is refused, and so is a denied line for no port.
  addPaths(root, item, { real: [`report :: ${say('3 rows')} :: 3 rows`] });
  assert.equal(check(root, item).stamp, c.stamp);
  assert.throws(() => addPaths(root, item, { real: ['report :: echo easier :: easier'] }), /already names the real path of "report": to change it, reseal/);
  assert.throws(() => addPaths(root, item, { denied: ['sign-in :: echo ok :: ok'] }), /already holds the denied call of "sign-in"/);
  assert.throws(() => addPaths(root, item, { denied: ['nowhere :: echo x :: x'] }), /no --real line for "nowhere"/);
  assert.throws(() => addPaths(root, item, { real: ['none - no port after all'] }), /already names a port/);
  assert.equal(check(root, item).stamp, c.stamp, 'a refused line writes nothing');
  // A reseal may change it, and says so.
  const again = seal(root, item, ['tests/sealed'], new Date(), 'the report runs through the queue now', {}, [], { real: [`report :: ${say('queued')} :: queued`] });
  assert.equal(again.real[1].last, 'queued');
  assert.deepEqual(again.reseals.at(-1).changed, ['the real path']);
  assert.equal(again.red.length, 1, 'no sealed file changed, so the red proof is kept');
  // "none" gives way to a port named later.
  const lib = project({ paths: { real: ['none - a library only'] } });
  assert.deepEqual(addPaths(lib, item, { real: [OK] }).real.map((e) => e.port), ['sign-in']);
  assert.deepEqual(mergePaths({}, {}), { real: [], denied: [] });
});

test('item 14: a seal that names no real path has the stamp it always had, and the gate asks what it asked before', () => {
  const root = project({ built: true });
  const record = JSON.parse(fs.readFileSync(path.join(root, item, 'seal.json'), 'utf8'));
  assert.ok(!('real' in record) && !('denied' in record));
  // The stamp of release A, computed here the way release A computed it.
  assert.equal(stamp(record), createHash('sha256').update(JSON.stringify([Object.keys(record.files).sort().map((f) => [f, record.files[f]]), record.command ?? '', record.whole ?? ''])).digest('hex'));
  assert.equal(realPathMode(root), 'noted');
  assert.deepEqual(sealedPathProblems(root, item, true), []);
  assert.deepEqual(prove(root, item).record.runs.map((r) => r.name), ['sealed']);
  assert.match(canStart(root, item, 'review').reasons[0], /3-build\.md holds no line starting "Real path:"/);
  fs.appendFileSync(path.join(root, item, '3-build.md'), 'Real path: none - no port\n');
  assert.equal(canStart(root, item, 'review').ok, true);
});

test('item 14: the gate runs each call the seal names and compares its last line; a builder\'s line is no longer asked', () => {
  const root = project({ built: true, paths: { real: [OK], denied: [NO] } });
  const r = prove(root, item);
  assert.equal(r.ok, true, JSON.stringify(r.reasons));
  assert.deepEqual(r.record.runs.map((x) => [x.name, x.kind ?? null, x.exitCode, x.last ?? null]), [['sealed', null, 0, null], ['real:sign-in', 'real', 0, '200 signed in'], ['denied:sign-in', 'denied', 1, '403 not allowed']]);
  assert.equal(runRed(r.record.runs[2]), false, 'a refusal may exit with any code: its last line is what is compared');
  assert.deepEqual(proofProblems(root, item), []);
  // 3-build.md holds no "Real path:" line, and the review may start: the gate ran the call itself.
  assert.equal(canStart(root, item, 'review').ok, true);
  assert.equal(state(root, item).next, 'review');
});

test('item 14: a real call that ends in another line, or fails, is red; so is a denied call that was let through', () => {
  const cases = [
    [{ real: [`sign-in :: ${say('500 error')} :: 200 signed in`], denied: [NO] }, /the real path of "sign-in" ended in "500 error", not in "200 signed in"/],
    [{ real: [`sign-in :: ${say('200 signed in', 3)} :: 200 signed in`], denied: [NO] }, /the real path of "sign-in" exited 3/],
    [{ real: [`sign-in :: ${say([])} :: 200 signed in`], denied: [NO] }, /the real path of "sign-in" ended in "", not in "200 signed in"/],
    [{ real: [OK], denied: [`sign-in :: ${say('200 signed in')} :: 403 not allowed`] }, /the denied call of "sign-in" ended in "200 signed in", not in "403 not allowed"/],
  ];
  for (const [paths, why] of cases) {
    const root = project({ built: true, paths });
    const r = prove(root, item);
    assert.equal(r.ok, false);
    assert.match(r.reasons[0], why);
    assert.match(proofProblems(root, item)[0], new RegExp(`the proof is red: ${why.source}`));
    assert.equal(canStart(root, item, 'review').ok, false);
    assert.equal(state(root, item).next, 'prove');
  }
});

test('item 14: no review while a port is "not built" or has no denied line; the test writer names it and the proof is run again', () => {
  const root = project({ built: true, paths: { real: ['sign-in :: not built'] } });
  let r = prove(root, item);
  assert.equal(r.ok, false);
  assert.match(r.reasons[0], /the seal says "sign-in" is not built: the test writer names its real path: node factory\/tools\/seal\.mjs work\/01-sign-in --real/);
  assert.match(r.reasons[1], /the seal holds no denied call for "sign-in"/);
  assert.ok(!fs.existsSync(path.join(root, item, 'proof.json')), 'nothing is run for a port that cannot be called');
  assert.deepEqual([canStart(root, item, 'review').ok, canStart(root, item, 'release').ok], [false, false]);
  const s = state(root, item);
  assert.equal(s.next, 'tests');
  assert.match(s.reasons[0], /is not built/);
  assert.deepEqual(itemBlocks(root, item).map((b) => [b.kind, b.route]), [['no-sealed-real-path', 'test-writer']]);
  // The build itself is not held: the port cannot be called before it exists.
  assert.equal(canStart(root, item, 'build').ok, true);
  addPaths(root, item, { real: [OK] });
  assert.match(prove(root, item).reasons[0], /holds no denied call/);
  addPaths(root, item, { denied: ['sign-in :: none - anyone may sign in'] });
  r = prove(root, item);
  assert.equal(r.ok, true);
  assert.deepEqual(r.record.runs.map((x) => x.name), ['sealed', 'real:sign-in']);
  assert.equal(canStart(root, item, 'review').ok, true);
  // An item with no port says so once, and nothing is run for it.
  const lib = project({ built: true, paths: { real: ['none - a library only'] } });
  assert.deepEqual(prove(lib, item).record.runs.map((x) => x.name), ['sealed']);
  assert.equal(canStart(lib, item, 'review').ok, true);
});

test('item 14: factory/real-path `sealed` makes it the rule: a seal says something about the real path before it is relied on', () => {
  const root = project({ mode: 'sealed' });
  assert.equal(realPathMode(root), 'sealed');
  const b = canStart(root, item, 'build');
  assert.equal(b.ok, false);
  assert.match(b.reasons[0], /the seal names no real path: the test writer adds one for each port/);
  assert.deepEqual([state(root, item).next, itemBlocks(root, item)[0].kind], ['tests', 'no-sealed-real-path']);
  assert.match(prove(root, item).reasons[0], /the seal names no real path/);
  // "not built" is enough to start the build; the review still waits for the command.
  addPaths(root, item, { real: ['sign-in :: not built'] });
  assert.equal(canStart(root, item, 'build').ok, true);
  assert.equal(state(root, item).next, 'build');
  assert.equal(canStart(root, item, 'review').ok, false);
  // Written `noted`, or not written: as before. Anything else is an error, never a guess.
  assert.equal(canStart(project({ mode: 'noted' }), item, 'build').ok, true);
  assert.throws(() => realPathMode(project({ mode: 'yes' })), /factory\/real-path holds "yes": write one of noted, sealed/);
  // The layered order seals after the build: the proof is the first step that relies on the seal, and it asks there.
  const layered = project({ mode: 'sealed', built: true });
  fs.writeFileSync(path.join(layered, 'factory', 'build-order'), 'layered\n');
  assert.equal(canStart(layered, item, 'build').ok, true);
  assert.match(canStart(layered, item, 'review').reasons[0], /the seal names no real path/);
});

test('the wiring tool: two lists of names, compared', () => {
  assert.deepEqual(namesIn('a\r\n\n  b  \nc\n'), ['a', 'b', 'c']);
  assert.deepEqual(compare(['a', 'b', 'c', 'c'], ['a', 'c', 'c', 'x', 'x', 'y']), { declared: 3, registered: 4, missing: ['b'], twice: ['c', 'x'], extra: 2 });
  assert.deepEqual(compare([], []), { declared: 0, registered: 0, missing: [], twice: [], extra: 0 });
  const root = project();
  assert.deepEqual(wiringPairs(root), []);
  assert.deepEqual(runWiring(root), []);
  assert.match(report([])[0], /no wiring pairs/);
  for (const [bad, why] of [['{', /cannot be read/], ['{"pairs":{}}', /"pairs" must be a list/], ['{"pairs":[{"name":"a","declared":"x"}]}', /pair 1 needs/],
    ['{"pairs":[{"name":"a","declared":"<a command>","registered":"y"}]}', /still holds its placeholder/], ['{"pairs":[{"name":"a","declared":"x","registered":"y"},{"name":"a","declared":"x","registered":"y"}]}', /used twice/]]) {
    fs.writeFileSync(path.join(root, 'factory', 'wiring.json'), bad);
    assert.throws(() => wiringPairs(root), why, bad);
  }
  // The kit's own example still holds its placeholders, so it cannot be copied in and pass unread.
  fs.copyFileSync(path.join(here, '..', '..', 'core', 'wiring.example.json'), path.join(root, 'factory', 'wiring.json'));
  assert.throws(() => wiringPairs(root), /pair "handlers": "declared" still holds its placeholder/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'core', 'wiring.example.json'), 'utf8')).pairs.map((p) => p.name), ['handlers', 'operations', 'ports']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'core', 'wiring.template.json'), 'utf8')), { pairs: [] });
});

test('the wiring tool: declared and not registered is red; twice and extra are counted; a pair that compared nothing is red', () => {
  const root = project();
  const pair = (declared, registered) => runPair(root, { name: 'handlers', declared, registered });
  const clean = pair(say(['a', 'b']), say(['b', 'a', 'z']));
  assert.deepEqual([pairRed(clean), clean.declared, clean.registered, clean.missingCount, clean.twiceCount, clean.extra], [false, 2, 3, 0, 0, 1]);
  const gap = pair(say(['a', 'b', 'c']), say(['a']));
  assert.equal(pairRed(gap), true);
  assert.deepEqual(gap.missing, ['b', 'c']);
  assert.match(pairWhy(gap), /"handlers" has 2 declared and not registered: b, c/);
  const twice = pair(say(['a']), say(['a', 'a']));
  assert.deepEqual([pairRed(twice), twice.twice], [false, ['a']]);
  const empty = pair(say([]), say(['a']));
  assert.equal(pairRed(empty), true);
  assert.match(pairWhy(empty), /compared nothing: its declared command printed no name/);
  const failed = pair(say(['a']), say(['a'], 7));
  assert.deepEqual([pairRed(failed), failed.failed, failed.exitCode], [true, 'registered', 7]);
  assert.match(pairWhy(failed), /could not be compared: its registered command exited 7/);
  // A long list is kept as its count and its first names.
  const many = pair(say(Array.from({ length: 30 }, (_, i) => `n${i}`)), say(['other']));
  assert.deepEqual([many.missingCount, many.missing.length], [30, 20]);
  assert.match(report([clean, gap, twice, empty])[1], /^handlers: RED {2}declared 3, registered 1, missing 2 \(b, c\), twice 0, extra 0$/);

  wiring(root, [{ name: 'handlers', declared: say(['a', 'b']), registered: say(['a']) }, { name: 'ports', declared: say(['p']), registered: say(['p', 'p']) }]);
  const cli = (...args) => spawnSync(process.execPath, [path.join(here, 'wiring.mjs'), ...args], { cwd: root, encoding: 'utf8' });
  let r = cli();
  assert.equal(r.status, 1);
  assert.match(r.stdout, /handlers: RED {2}declared 2, registered 1, missing 1 \(b\), twice 0, extra 0\nports: ok {3}declared 1, registered 1, missing 0, twice 1 \(p\), extra 0/);
  assert.deepEqual(JSON.parse(cli('--json').stdout).map((x) => [x.pair, x.missingCount]), [['handlers', 1], ['ports', 0]]);
  wiring(root, [{ name: 'ports', declared: say(['p']), registered: say(['p']) }]);
  assert.equal(cli().status, 0);
  fs.writeFileSync(path.join(root, 'factory', 'wiring.json'), '{');
  assert.equal(cli().status, 2);
  assert.equal(cli('--loud').status, 2);
});

test('the wiring tool inside the proof: a name declared and not registered refuses the review; no file changes nothing', () => {
  const root = project({ built: true });
  fs.appendFileSync(path.join(root, item, '3-build.md'), 'Real path: none - no port\n');
  wiring(root, [{ name: 'handlers', declared: say(['sign-in', 'sign-out']), registered: say(['sign-in', 'sign-in']) }]);
  let r = prove(root, item);
  assert.equal(r.ok, false);
  const run = r.record.runs[1];
  assert.deepEqual([run.name, run.kind, run.declared, run.registered, run.missing, run.twice, run.extra], ['wiring:handlers', 'wiring', 2, 1, ['sign-out'], ['sign-in'], 0]);
  assert.match(r.reasons[0], /the wiring pair "handlers" has 1 declared and not registered: sign-out/);
  assert.match(proofProblems(root, item)[0], /the proof is red: the wiring pair "handlers" has 1 declared and not registered: sign-out/);
  assert.equal(canStart(root, item, 'review').ok, false);
  // Registered: green, and the double mapping is kept in the record without refusing.
  wiring(root, [{ name: 'handlers', declared: say(['sign-in', 'sign-out']), registered: say(['sign-in', 'sign-in', 'sign-out']) }]);
  r = prove(root, item);
  assert.equal(r.ok, true);
  assert.deepEqual(r.record.runs[1].twice, ['sign-in']);
  assert.equal(canStart(root, item, 'review').ok, true);
  // The order in the proof: sealed tests, the real path, the wiring, then the project's own checks.
  const all = project({ built: true, paths: { real: [OK], denied: [NO] } });
  wiring(all, [{ name: 'ports', declared: say(['p']), registered: say(['p']) }]);
  fs.writeFileSync(path.join(all, 'factory', 'checks.json'), JSON.stringify({ checks: [{ name: 'types', command: GREEN }] }));
  assert.deepEqual(prove(all, item).record.runs.map((x) => x.name), ['sealed', 'real:sign-in', 'denied:sign-in', 'wiring:ports', 'check:types']);
  // A wiring file that cannot be read stops the proof; it is never skipped.
  fs.writeFileSync(path.join(all, 'factory', 'wiring.json'), '{');
  assert.match(prove(all, item).reasons[0], /factory\/wiring\.json cannot be read/);
});

test('the commands: seal.mjs takes the lines, gate.mjs --prove prints each call\'s last line, --checks names what will run', () => {
  const root = project({ sealed: false, built: true });
  const node = (script, ...args) => spawnSync(process.execPath, [path.join(here, script), ...args], { cwd: root, encoding: 'utf8' });
  let r = node('seal.mjs', item, '--real', 'sign-in :: not built', '--red', PROOF, '--command', GREEN, 'tests/sealed');
  assert.equal(r.status, 0, r.stderr);
  assert.match(node('seal.mjs', item, '--check').stdout, /real paths: sign-in \(not built\); denied calls: 0/);
  assert.equal(node('seal.mjs', item, '--real', 'sign-in :: only two parts').status, 2);
  r = node('seal.mjs', item, '--real', OK, '--denied', NO);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /named 1 real and 1 denied lines in work\/01-sign-in\/seal\.json: 1 ports; the proof is run again/);
  assert.match(node('seal.mjs', item, '--real', 'sign-in :: echo other :: other').stderr, /to change it, reseal/);
  assert.match(node('seal.mjs', 'work/01-sign-in', '--check').stdout, /real paths: sign-in; denied calls: 1/);
  wiring(root, [{ name: 'ports', declared: say(['p']), registered: say(['p']) }]);
  r = node('gate.mjs', item, '--prove');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /real:sign-in: exit 0 .* => 200 signed in\ndenied:sign-in: exit 1 .* => 403 not allowed\nwiring:ports: declared 1, registered 1, missing 0, twice 0, extra 0/);
  r = node('gate.mjs', '--checks');
  assert.match(r.stdout, /1 wiring pairs run by --prove:\n {2}ports: /);
  assert.match(r.stdout, /the real path: noted/);
  fs.writeFileSync(path.join(root, 'factory', 'real-path'), 'sealed\n');
  assert.match(node('gate.mjs', '--checks').stdout, /the real path: sealed/);
  // On an item not sealed yet, a line with no paths has nothing to be added to.
  const bare = project({ sealed: false });
  const out = spawnSync(process.execPath, [path.join(here, 'seal.mjs'), item, '--real', OK], { cwd: bare, encoding: 'utf8' });
  assert.deepEqual([out.status, out.stderr.trim()], [2, 'not sealed yet: seal it first, with the paths']);
});
