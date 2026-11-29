import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {launch} from './worker-run.mjs';
import {signals} from './signals.mjs';
import {nextActions} from './supervise.mjs';
const cli=fileURLToPath(new URL('./supervise.mjs',import.meta.url));
test('two independent CLI supervisors hand over a live third-party worker without a vendor session',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'factory-takeover-'));
 const clone=path.join(root,'worker');fs.mkdirSync(clone);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const run='third-party';
 const script=`const fs=require('node:fs'),path=require('node:path');const send=(type,fields)=>console.log(JSON.stringify({schema:'factory/worker-event@1',type,...fields}));
 send('started',{checkout:process.cwd()});send('needs_answer',{id:'pin',body:'Which verified revision?'});
 const answer=path.join(process.env.FACTORY_MAILBOX,'worker-outbox','pin.md');
 let ticks=0;const timer=setInterval(()=>{if(++ticks>200){clearInterval(timer);process.exitCode=2;return;}if(!fs.existsSync(answer))return;
 clearInterval(timer);if(fs.readFileSync(answer,'utf8')!=='verified revision')throw Error('wrong reply');
 send('resumed',{id:'pin'});send('proof',{gate:'unit',revision:'sample',passed:1,failed:0,evidence:'unit.json'});send('result',{exitCode:0});},25);`;
 fs.writeFileSync(path.join(clone,'model-bridge.cjs'),script);
 const processDone=launch(root,run,{protocol:'factory',vendor:'another-local-runner',role:'builder',lane:'build',owner:'driver',checkout:'worker',executable:process.execPath,args:['model-bridge.cjs']});
 const api=signals(root);
 function invoke(args,input){const r=spawnSync(process.execPath,[cli,...args],{cwd:root,input,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
 try{
   for(let i=0;i<100 && !api.refresh().questions.length;i++)await new Promise(r=>setTimeout(r,25));
   const first=invoke(['next','1']);assert.equal(first.actions[0].action,'read_question');
   assert.equal(first.runningBuilders,0);assert.ok(!JSON.stringify(first).includes('Which verified'));
   invoke(['handoff'],'Use the project revision record before replying.');
   const second=invoke(['takeover']);assert.equal(second.handoff.note,'Use the project revision record before replying.');
   assert.equal(second.actions[0].id,'pin');assert.equal(invoke(['question',run,'pin']).body,'Which verified revision?');
   invoke(['answer',run,'pin'],'verified revision');
 }finally{await processDone;}
 const action=invoke(['next','1']).actions[0];assert.equal(action.action,'review_completed_work');assert.equal(action.run,run);invoke(['ack',run]);assert.ok(!invoke(['next','1']).actions.some(a=>a.run===run));
 const snapshot=api.refresh();assert.equal(snapshot.runs[0].state,'finished');assert.equal(snapshot.questions[0].state,'resumed');assert.equal(snapshot.runs[0].proofs[0].passed,1);
});
test('a smaller controller receives bounded actions and does not dispatch a lane with an unresolved incident',()=>{
 const base={at:new Date().toISOString(),staleMinutes:30,questions:[],errors:[],runs:[],incidents:[{lane:'A',owner:'owner',occurrences:[{run:'bad',reason:'failure',evidence:'log'}]}],lanePlans:['A','B','C'].map(lane=>({lane,state:'ready',owner:'driver',next:'read approved brief'}))};
 const view=nextActions(base,{limit:1});assert.equal(view.actions.length,1);assert.equal(view.total,3);
 assert.deepEqual(nextActions(base,{lane:'A'}).actions.map(x=>x.action),['triage_failure']);
});
