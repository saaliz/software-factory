import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {install} from '../../../init.mjs';
import {validate} from '../../../core/schemas/validate.mjs';
import {handoffChecks} from './handoffs.mjs';
import {nextActions} from './supervise.mjs';
import {beat} from './heartbeat.mjs';
import {signals} from './signals.mjs';

const at = '2026-11-29T12:00:00Z';
const earlier = '2026-11-29T11:00:00Z';
const view = {at, staleMinutes:5, jobs:[], runs:[], incidents:[], questions:[], errors:[], lanePlans:[]};
const lanes = ['A','B','C','D','E','localization'];
const row = lane => ({
  lane, name:'Item ' + lane, state:'waiting', branch:'candidate', reason:'Acceptance pending', next:'Verify delivery',
  handoff:{owner:'acceptance', run:'proof-' + lane.toLowerCase(), slotLabel:'integration-test'},
});
const hold = {owner:'provider', since:earlier, reason:'Missing dataset', resumeOn:'Dataset receipt arrives'};

test('light installs can check all outstanding handoffs without creating work in an empty project', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-light-handoffs-'));
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  install(root, {profile:'light'});
  const check = () => spawnSync(process.execPath, ['factory/tools/supervise.mjs','check'], {cwd:root,encoding:'utf8'});
  const quiet = check();
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.deepEqual(JSON.parse(quiet.stdout), {total:0,actions:[]});
  assert.equal(fs.existsSync(path.join(root,'tmp')), false);
  const file = path.join(root,'tmp/ci/main-merge-queue.json');
  fs.mkdirSync(path.dirname(file), {recursive:true});
  const items = Array.from({length:25}, (_, i) => row('lane-'+i));
  fs.writeFileSync(file, JSON.stringify({at,items}));
  const waiting = check();
  assert.equal(waiting.status, 1, waiting.stderr);
  assert.equal(JSON.parse(waiting.stdout).actions.length, 25);
  for (const item of items) item.state = 'merged';
  fs.writeFileSync(file, JSON.stringify({at,items}));
  assert.equal(check().status, 0);
});

for (const lane of lanes) {
  test('successor evidence stays specific to the item and lane ' + lane, () => {
    const item = row(lane);
    const run = {lane,run:item.handoff.run,state:'running',leaseAt:at};
    const job = {lane,label:item.handoff.slotLabel,state:'queued',observedAt:at};
    const state = (runs, jobs, fields = {}) => handoffChecks({...view,runs,jobs}, [
      {...item, handoff:{...item.handoff,...fields}},
    ])[0].state;
    assert.equal(state([],[]),'unclaimed');
    assert.equal(state([run],[]),'running');
    for (const status of ['launching','stale','finished','failed','launch_failed']) {
      assert.equal(state([{...run,state:status}],[]),'unclaimed');
    }
    assert.equal(state([{...run,leaseAt:earlier}],[]),'unclaimed');
    assert.equal(state([{...run,lane:'elsewhere'}],[{...job,lane:'elsewhere'}]),'unclaimed');
    assert.equal(state([{...run,run:'unrelated'}],[{...job,label:'unrelated'}]),'unclaimed');
    assert.equal(state([],[job]),'queued');
    assert.equal(state([],[{...job,state:'running'}]),'running');
    assert.equal(state([],[{...job,observedAt:earlier}]),'unclaimed');
    assert.equal(state([],[],{hold}),'held');
    assert.equal(state([],[],{hold:{...hold,since:null,observedSince:earlier}}),'held');
    assert.equal(state([],[],{hold:{...hold,since:null}}),'unclaimed');
    assert.equal(state([],[],{hold:{...hold,retryAt:at}}),'unclaimed');
    for (const name of Object.keys(hold)) {
      assert.equal(state([],[],{hold:{...hold,[name]:''}}),'unclaimed');
    }
    assert.deepEqual(handoffChecks(view,[{...item,state:'merged'}]),[]);
    assert.deepEqual(handoffChecks(view,[{...item,handoff:undefined}]),[]);
  });
}

test('installed supervisor, takeover and scheduled heartbeat preserve handoffs across checks and restarts', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'factory-handoff-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  install(root,{profile:'harness'});
  const toolsDir = path.join(root,'factory/tools');
  function invoke(tool, args, expected = 0) {
    const result = spawnSync(process.execPath,[path.join(toolsDir,tool+'.mjs'),...args],{cwd:root,encoding:'utf8'});
    assert.equal(result.status,expected,result.stderr || result.stdout);
    return result.stdout;
  }
  const queueFile = path.join(root,'tmp/ci/main-merge-queue.json');
  fs.mkdirSync(path.dirname(queueFile),{recursive:true});
  const items = lanes.map(row);
  const save = () => fs.writeFileSync(queueFile,JSON.stringify({at,items}));
  save();
  for (const lane of lanes) {
    const report = JSON.parse(invoke('supervise',['next','1',lane]));
    assert.equal(report.actions[0].action,'reconcile_unclaimed_successor');
    assert.equal(report.actions[0].lane,lane);
  }
  assert.equal(JSON.parse(invoke('supervise',['takeover'])).total,lanes.length);
  for (let i=0;i<2;i++) {
    const beat = invoke('heartbeat',[],1);
    for (const lane of lanes) assert.ok(beat.includes('lane ' + lane + ' · Item ' + lane + ': verify'));
  }
  const file = path.join(root,'plan.json');
  const plan = {...structuredClone(items[0]),owner:'driver',state:'blocked'};
  fs.writeFileSync(file,JSON.stringify(plan));
  invoke('signals',['lane','A',file]);
  assert.equal(JSON.parse(invoke('supervise',['next','20'])).total,6,'the lane and queue describe one handoff');
  const recordedHold = {...hold, since:new Date(Date.now() - 60_000).toISOString()};
  items[0].handoff.hold = recordedHold;
  save();
  const waiting = JSON.parse(invoke('supervise',['next','1','A']));
  assert.equal(waiting.total,0);
  assert.equal(waiting.holds[0].since,recordedHold.since);
  assert.equal(waiting.holds[0].resumeOn,hold.resumeOn);
  fs.rmSync(queueFile);
  assert.equal(JSON.parse(invoke('supervise',['next','1','A'])).actions[0].item,plan.name,'lane-only project');
  fs.writeFileSync(file,JSON.stringify({...plan,handoff:{hold:recordedHold}}));
  invoke('signals',['lane','A',file]);
  fs.writeFileSync(file,JSON.stringify({...plan,handoff:{hold:{...recordedHold,since:new Date().toISOString()}}}));
  invoke('signals',['lane','A',file]);
  fs.writeFileSync(file,JSON.stringify({...plan,handoff:undefined}));
  invoke('signals',['lane','A',file]);
  assert.equal(JSON.parse(invoke('supervise',['takeover'])).holds[0].since,recordedHold.since);
  fs.writeFileSync(file,JSON.stringify(plan));
  invoke('signals',['lane','A',file]);
  const worker = 'proof-a';
  fs.writeFileSync(file,JSON.stringify([{lane:'B',label:plan.handoff.slotLabel,state:'queued'}]));
  invoke('signals',['jobs',file]);
  assert.equal(JSON.parse(invoke('supervise',['next','1','A'])).total,1);
  fs.writeFileSync(file,JSON.stringify([{lane:'A',label:plan.handoff.slotLabel,state:'running'}]));
  invoke('signals',['jobs',file]);
  assert.equal(JSON.parse(invoke('supervise',['next','1','A'])).total,0);
  fs.writeFileSync(file,'[]');
  invoke('signals',['jobs',file]);
  fs.writeFileSync(file,JSON.stringify({lane:'A',owner:'reviewer',checkout:'.',role:'reviewer'}));
  invoke('signals',['register',worker,file]);
  assert.equal(JSON.parse(invoke('supervise',['next','1','A'])).actions[0].action,'reconcile_unclaimed_successor');
  invoke('signals',['started',worker,root]);
  assert.equal(JSON.parse(invoke('supervise',['next','1','A'])).total,0);
  fs.writeFileSync(file,JSON.stringify({exitCode:0,evidence:'result.json',reason:'verified'}));
  invoke('signals',['finish',worker,file]);
  assert.match(invoke('heartbeat',[],1),/proof-a: review completed work/);
  invoke('supervise',['ack',worker]);
  assert.equal(JSON.parse(invoke('supervise',['next','1','A'])).actions[0].action,'reconcile_unclaimed_successor');
  fs.writeFileSync(file,JSON.stringify({...plan,state:'idle',handoff:undefined}));
  invoke('signals',['lane','A',file]);
  assert.equal(JSON.parse(invoke('supervise',['next','1','A'])).total,0);
  fs.writeFileSync(queueFile,'{');
  assert.equal(JSON.parse(invoke('supervise',['next'])).actions[0].action,'inspect_merge_queue');
  assert.match(invoke('heartbeat',[],1),/inspect merge queue/);
});

test('an unrelated item or another lane cannot clear a missing handoff', () => {
  const items = Array.from({length:25}, (_,i) => row('lane-'+i));
  const plan = {...row('lane-24'),name:'Another item',owner:'driver',state:'blocked',
    handoff:{owner:'reviewer',run:'another-review',slotLabel:'integration-test'}};
  const snapshot = {...view,lanePlans:[plan]};
  const queue = {at,items};
  assert.deepEqual(validate('main-merge-queue',queue),[]);
  const report = nextActions(snapshot,{limit:20,queue});
  assert.equal(report.total,26);
  assert.equal(report.actions.length,20);
  assert.equal(nextActions(snapshot,{queue,lane:'lane-24'}).total,2);
  const jobs = [{lane:'lane-24',label:'integration-test',state:'running',observedAt:at}];
  assert.equal(nextActions({...snapshot,jobs},{queue,lane:'lane-24'}).total,2,'an ambiguous job claims neither item');
});

test('one scheduled heartbeat checks every lane even beyond the compact action limit', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'factory-all-lanes-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const now = Date.parse(at);
  const api = signals(root,{now:()=>now});
  api.supervisor();
  const items = Array.from({length:25}, (_,i) => row('lane-'+i));
  const words = Object.fromEntries(items.map(item => [item.lane,item.lane]));
  const file = path.join(root,'tmp/ci/main-merge-queue.json');
  const check = () => {
    fs.writeFileSync(file,JSON.stringify({at,items}));
    return beat(root,{now, mergeAt:now, words, cfg:{}, locks:[], waits:[], log:[]});
  };
  assert.equal(check().findings.length,25);
  for (const item of items) item.handoff.hold = hold;
  assert.deepEqual(check().findings,[]);
  delete items.at(-1).handoff.hold;
  const repeated = check().findings;
  assert.equal(repeated.length,1);
  assert.match(repeated[0],/lane-24/);
  assert.deepEqual(check().findings,repeated);
});
