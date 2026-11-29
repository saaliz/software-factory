import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {install} from '../../../init.mjs';

function project(t, profile) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-route-'));
  t.after(() => fs.rmSync(parent, {recursive:true,force:true}));
  const root = path.join(parent,'service');
  fs.mkdirSync(root);
  install(root,{profile});
  const thread = 'project-' + profile;
  function invoke(op, data, {chat=thread, chatRoot=root, recorded, expected=0}={}) {
    const args = ['factory/tools/project-heartbeat.mjs', op, chatRoot, chat];
    if (recorded) args.push(recorded);
    const result = spawnSync(process.execPath, args, {cwd:root,encoding:'utf8',input:JSON.stringify(data)});
    assert.equal(result.status,expected,result.stderr || result.stdout);
    return expected ? result.stderr : JSON.parse(result.stdout);
  }
  return {root,thread,invoke};
}

test('two installed projects with the same name reconcile only their own schedule', t => {
  const a = project(t,'light'), b = project(t,'harness');
  const file = path.join(b.root,'factory/harness.json');
  const cfg = JSON.parse(fs.readFileSync(file,'utf8'));
  cfg.heartbeatMinutes = 17;
  fs.writeFileSync(file,JSON.stringify(cfg));
  const first = a.invoke('reconcile',[]);
  const schedule = {id:'schedule-a',name:first.name,kind:'heartbeat',status:'ACTIVE',targetThreadId:a.thread,prompt:first.prompt};
  assert.equal(first.action,'create');
  assert.equal(first.minutes,10);
  assert.equal(a.invoke('reconcile',[schedule]).action,'reuse');
  assert.equal(a.invoke('verify',schedule).targetThreadId,a.thread);
  const windows = {...schedule,prompt:schedule.prompt.replace(/\n/g,'\r\n')};
  assert.equal(a.invoke('reconcile',[windows]).action,'reuse');
  assert.equal(a.invoke('verify',windows).automationId,schedule.id);
  const second = b.invoke('reconcile',[schedule]);
  assert.equal(second.action,'create');
  assert.equal(second.minutes,17);
  assert.notEqual(first.key,second.key);
  assert.match(b.invoke('verify',schedule,{expected:2}),/targeting this orchestration chat/);
  assert.match(b.invoke('verify',{...schedule,targetThreadId:b.thread},{expected:2}),/instructions/);
  assert.match(a.invoke('plan',null,{chatRoot:b.root,expected:2}),/project folder/);
  assert.match(a.invoke('reconcile',[schedule,{...schedule,id:'duplicate'}],{expected:2}),/Multiple schedules/);
  assert.match(a.invoke('reconcile',[{...schedule,status:'PAUSED'}],{expected:2}),/paused/);
  const native = {...schedule,name:'Historical supervisor',prompt:'Run native check-in and preserve its gates.'};
  assert.deepEqual(a.invoke('reconcile',[native]),{action:'inspect',candidates:[native.id]});
  const adopted = a.invoke('reconcile',[native],{recorded:native.id});
  assert.equal(adopted.action,'update');
  assert.equal(adopted.automationId,native.id);
  assert.ok(adopted.prompt.startsWith(native.prompt+'\n\n'));
  assert.match(a.invoke('reconcile',[schedule],{chat:'next-chat',expected:2}),/takeover/);
  const moved = a.invoke('reconcile',[{...native,prompt:adopted.prompt}],{chat:'next-chat',recorded:native.id});
  assert.equal(moved.automationId,native.id);
  assert.ok(moved.prompt.startsWith(native.prompt+'\n\n'));
  assert.ok(!moved.prompt.includes(first.marker));
  assert.equal(a.invoke('verify',{...native,prompt:moved.prompt,targetThreadId:'next-chat'},{chat:'next-chat'}).automationId,native.id);
});

test('an installed supervisor detects a worker return and routes its pickup receipt to the receiving chat', async t => {
  const p = project(t,'light');
  const plan = p.invoke('plan');
  const schedule = {id:'timer',kind:'heartbeat',status:'ACTIVE',targetThreadId:p.thread,prompt:plan.instruction};
  const {signals} = await import(pathToFileURL(path.join(p.root,'factory/tools/signals.mjs')));
  let clock = Date.parse('2025-01-01T00:01:00Z');
  const api = signals(p.root,{now:()=>clock});
  const worker = {lane:'payments',owner:'delivery',checkout:'.'};
  api.register('build-1',worker);
  api.started('build-1',p.root);
  api.finish('build-1',{exitCode:0,reason:'Ready for review',evidence:'build.log'});
  const check = spawnSync(process.execPath,['factory/tools/supervise.mjs','check'],{cwd:p.root,encoding:'utf8'});
  assert.equal(check.status,1,check.stderr);
  assert.ok(JSON.parse(check.stdout).actions.some(a => a.action === 'review_completed_work' && a.run === 'build-1'));
  fs.writeFileSync(path.join(p.root,'check-in.json'),check.stdout);
  clock = Date.parse('2025-01-01T00:02:02Z');
  api.register('review-1',{...worker,role:'reviewer'});
  api.started('review-1',p.root);
  assert.equal(api.refresh().runs.find(r => r.run === 'review-1').state,'running');
  const record = relative => JSON.parse(fs.readFileSync(path.join(p.root,relative),'utf8'));
  const finish = 'tmp/ci/factory-signals/runs/build-1/finished.json';
  const start = 'tmp/ci/factory-signals/runs/review-1/started.json';
  const event = {
    schedule, wake:{kind:'heartbeat',automationId:'timer',targetThreadId:p.thread,at:'2025-01-01T00:02:00Z'},
    item:'Invoice review', revision:'test-revision',
    returned:{run:'build-1',at:record(finish).at,evidence:finish},
    detectedAt:'2025-01-01T00:02:01Z', detectionEvidence:'check-in.json',
    outcome:{state:'started',run:'review-1',at:record(start).at,evidence:start},
  };
  const receipt = p.invoke('pickup',event);
  assert.equal(receipt.targetThreadId,p.thread);
  assert.equal(receipt.pickupSeconds,61);
  assert.deepEqual(p.invoke('pickup',event),receipt);
  const held = {state:'held',at:event.outcome.at,evidence:'hold.json',owner:'payments',reason:'Awaiting statement',resumeOn:'Statement arrives'};
  fs.writeFileSync(path.join(p.root,'hold.json'),JSON.stringify(held));
  assert.equal(p.invoke('pickup',{...event,outcome:held}).reference,receipt.reference);
  for (const patch of [{kind:'manual'},{automationId:'another-timer'},{targetThreadId:'maintenance'}]) {
    assert.match(p.invoke('pickup',{...event,wake:{...event.wake,...patch}},{expected:2}),/scheduled wake/);
  }
  for (const outcome of [{...event.outcome,state:'queued'},{...held,owner:''},{...event.outcome,at:event.returned.at}]) {
    assert.ok(p.invoke('pickup',{...event,outcome},{expected:2}));
  }
  assert.match(p.invoke('pickup',{...event,detectionEvidence:'missing.json'},{expected:2}), /ENOENT/);
  const outside = path.join(path.dirname(p.root),'foreign.json');
  fs.writeFileSync(outside,'{}');
  assert.match(p.invoke('pickup',{...event,detectionEvidence:'../foreign.json'},{expected:2}),/outside this project/);
});
