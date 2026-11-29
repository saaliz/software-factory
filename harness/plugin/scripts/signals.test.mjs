import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate } from '../../../core/schemas/validate.mjs';
import { signals } from './signals.mjs';
import { launch, workerObserver } from './worker-run.mjs';
import { rotatingLog, lineReader } from './worker-log.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-signals-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'clone'));
  const spec = { lane: 'delivery', owner: 'driver', checkout: 'clone' };
  const write = (name, data) => { const file = path.join(root, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); };
  return { root, spec, write };
}
const codex = (command, exit_code, aggregated_output) => JSON.stringify({ type: 'item.completed', item: { type: 'command_execution', command, exit_code, aggregated_output } });

test('Codex outer success with an inner launch failure persists once across replay and restart', t => {
  const { root, spec } = fixture(t);
  for (let i = 0; i < 2; i++) {
    const api = signals(root); api.register('r1', spec);
    const obs = workerObserver('codex', api, 'r1', 'run.log');
    obs.line(codex('powershell -Command Get-Location', -1, 'app runtime provisioning service is unavailable')); obs.end(0);
    const view = api.refresh();
    assert.deepEqual(validate('signals', view), []);
    assert.equal(view.runningBuilders, 0);
    assert.equal(view.runs[0].state, 'launch_failed');
    assert.equal(view.incidents.length, 1);
    assert.equal(view.incidents[0].occurrences.length, 1);
    assert.equal(view.incidents[0].occurrences[0].exitCode, -1);
    assert.equal(view.incidents[0].occurrences[0].outerCode, 0);
    assert.equal(view.incidents[0].owner, 'driver');
  }
  const api = signals(root); api.acknowledge('r1');
  assert.equal(api.refresh().incidents[0].acknowledged, true);
  api.acknowledge('r1', true); assert.deepEqual(api.refresh().incidents, []);
});

test('mail replay delivers one immutable reply and requires worker resumption evidence', t => {
  const { root, spec, write } = fixture(t);
  const api = signals(root); api.register('run', spec);
  write('clone/tmp/ci/factory-mail/run/worker-inbox/question.md', 'Private question');
  assert.equal(api.refresh().questions[0].state, 'needs_answer');
  signals(root).reply('run', 'question', 'Private reply');
  for (let i = 0; i < 2; i++) assert.equal(signals(root).refresh().questions[0].state, 'answered');
  assert.deepEqual(fs.readdirSync(path.join(root, 'clone/tmp/ci/factory-mail/run/worker-outbox')), ['question.md']);
  assert.throws(() => api.reply('run', 'question', 'conflict'));
  write('clone/tmp/ci/factory-mail/run/worker-resumed/question.ack', '');
  assert.equal(api.refresh().questions[0].state, 'resumed');
  fs.renameSync(path.join(root, 'clone'), path.join(root, 'retired'));
  assert.equal(signals(root).refresh().questions[0].state, 'resumed');
  assert.doesNotMatch(JSON.stringify(api.refresh()), /Private (question|reply)/);
});

test('Claude pairs the checkout result with its tool ID; process exit and proof have distinct evidence', t => {
  const { root, spec } = fixture(t);
  let now = Date.now();
  const api = signals(root, { now: () => now, staleMinutes: 1 });
  api.register('run', spec); api.supervisor();
  const obs = workerObserver('claude', api, 'run', 'stdout.jsonl');
  const line = content => obs.line(JSON.stringify({ type: 'assistant', message: { content: [content] } }));
  line({ type: 'tool_use', name: 'Bash', id: 'abc', input: { command: 'git rev-parse --show-toplevel' } });
  line({ type: 'tool_result', tool_use_id: 'different', content: '/unrelated' });
  assert.equal(api.refresh().runningBuilders, 0);
  line({ type: 'tool_result', tool_use_id: 'abc', content: path.join(root, 'clone') });
  assert.equal(api.refresh().runningBuilders, 1);
  now += 61000; const stale = api.refresh();
  assert.equal(stale.supervisor, 'stale'); assert.equal(stale.runningBuilders, 0);
  api.touch('run'); api.proof('run', { gate: 'unit', revision: 'abc123', passed: 3, failed: 1, evidence: 'unit.json' });
  obs.end(0);
  assert.equal(api.refresh().runs[0].proofs[0].failed, 1);
});

test('log segments have byte limits; parser spans chunks and skips an oversized record', t => {
  const { root } = fixture(t);
  const file = path.join(root, 'out.log'), log = rotatingLog(file, { bytes: 4, segments: 2 });
  log(Buffer.from('abcdefghijkl'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'ijkl'); assert.equal(fs.readFileSync(file + '.1', 'utf8'), 'efgh');
  assert.equal(fs.existsSync(file + '.2'), false);
  const seen = [], reader = lineReader(s => seen.push(s), 8);
  const bytes = Buffer.from('أ\n123456789\nok\nlast');
  reader.chunk(bytes.subarray(0, 1)); reader.chunk(bytes.subarray(1)); reader.end();
  assert.deepEqual(seen, ['أ', 'ok', 'last']);
});

test('independent projects may reuse a run and question ID; a reused checkout isolates consecutive runs', t => {
  const first = fixture(t), other = fixture(t);
  for (const f of [first, other]) {
    const api = signals(f.root);
    api.register('job', f.spec);
    f.write('clone/tmp/ci/factory-mail/job/worker-inbox/help.md', f.root);
    assert.equal(api.refresh().questions.length, 1);
  }
  const api = signals(first.root);
  api.reply('job', 'help', 'First project only'); api.refresh();
  assert.equal(signals(other.root).refresh().questions[0].state, 'needs_answer');
  api.register('new-job', first.spec);
  assert.equal(api.refresh().questions.filter(q => q.run === 'new-job').length, 0);
});

test('Claude final error survives an outer zero after verified checkout', t => {
  const { root, spec } = fixture(t);
  const api = signals(root);
  api.register('job', spec);
  const obs = workerObserver('claude', api, 'job', 'worker.jsonl');
  obs.line(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', id: '1', input: { command: 'pwd' } }] } }));
  obs.line(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: '1', content: path.join(root, 'clone') }] } }));
  obs.line(JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true }));
  obs.end(0);
  const view = api.refresh();
  assert.equal(view.runs[0].state, 'failed');
  assert.equal(view.incidents[0].occurrences[0].outerCode, 0);
  assert.equal(view.incidents[0].occurrences[0].exitCode, 1);
});

test('wrapped executable streams JSONL and exits nonzero on an inner failure; trimming preserves open incidents', async t => {
  const { root, spec, write } = fixture(t);
  const item = codex('pwd', -1, 'failed');
  write('clone/demo.cjs', 'console.log(' + JSON.stringify(item) + ');');
  assert.equal(await launch(root, 'a', { ...spec, vendor: 'codex', executable: process.execPath, args: ['demo.cjs'] }), 1);
  const api = signals(root); assert.deepEqual(api.trimLogs(0), []);
  api.acknowledge('a', true); assert.deepEqual(api.trimLogs(0), ['a/stderr.log', 'a/stdout.jsonl']);
  assert.equal(api.refresh().runs[0].state, 'launch_failed');
  assert.throws(() => api.register('outside', { ...spec, checkout: '../other-project' }));
});
