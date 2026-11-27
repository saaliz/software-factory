// Provider-independent supervision. No model, credentials, desktop hook, or Git mutation is used.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadConfig} from './config.mjs';
import {signals} from './signals.mjs';

export function nextActions(snapshot, {limit=3,lane}={}) {
  if (!Number.isInteger(limit) || limit<1 || limit>20) throw Error('Limit must be 1 to 20');
  const actions=[];
  const runs=new Map(snapshot.runs.map(r=>[r.run,r]));
  const unavailable=new Set();
  const add=(action,fields)=>{
    if(lane && fields.lane!==lane)return;
    const compact=Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,typeof value==='string' && value.length>320 ? value.slice(0,317)+'...' : value]));
    actions.push({action,...compact});
  };
  for(const q of snapshot.questions.filter(q=>q.state==='needs_answer')) {
    const lane=runs.get(q.run)?.lane;
    unavailable.add(lane);add('read_question',{lane,run:q.run,id:q.id,owner:q.owner});
  }
  for(const e of snapshot.errors) {
    const lane=runs.get(e.run)?.lane;
    unavailable.add(lane);add('inspect_relay',{lane,run:e.run,reason:e.message});
  }
  for(const i of snapshot.incidents) {
    unavailable.add(i.lane);
    for(const o of i.occurrences) {
      if(!runs.get(o.run)?.acknowledged) add('triage_failure',{lane:i.lane,run:o.run,owner:i.owner,reason:o.reason,evidence:o.evidence});
    }
  }
  for(const r of snapshot.runs) {
    if(['running','launching','stale'].includes(r.state)) unavailable.add(r.lane);
    if(r.state==='stale') add('verify_worker',{lane:r.lane,run:r.run,owner:r.owner});
    for(const p of r.proofs.filter(p=>p.failed && !r.acknowledged)) {
      unavailable.add(r.lane);
      add('review_proof',{lane:r.lane,run:r.run,gate:p.gate,revision:p.revision,failed:p.failed,evidence:p.evidence,owner:r.owner});
    }
  }
  // A successful exit hands evidence back to the supervisor. Keep it actionable until acknowledged.
  for (const run of snapshot.runs) {
    if (run.state !== 'finished' || run.acknowledged || run.proofs.some(proof => proof.failed)) continue;
    unavailable.add(run.lane);
    add('review_completed_work', {lane:run.lane, run:run.run, owner:run.owner, evidence:run.evidence});
  }
  for(const j of snapshot.jobs ?? []) {
    if(Date.parse(snapshot.at)-Date.parse(j.observedAt)>snapshot.staleMinutes*60000)continue;
    unavailable.add(j.lane);
    if(j.state==='needs_answer')add('inspect_project_mailbox',{lane:j.lane,id:j.label});
  }
  for(const p of snapshot.lanePlans ?? []) if(p.state==='ready' && !unavailable.has(p.lane))
    add('prepare_next_step',{lane:p.lane,owner:p.owner,next:p.next});
  const holds=(snapshot.lanePlans ?? []).filter(p=>(!lane || p.lane===lane) && ['blocked','waiting for dependency'].includes(p.state) &&
    !snapshot.runs.some(r=>r.lane===p.lane && ['running','launching'].includes(r.state)) &&
    !(snapshot.jobs ?? []).some(j=>j.lane===p.lane && j.state==='running' && Date.parse(snapshot.at)-Date.parse(j.observedAt)<=snapshot.staleMinutes*60000));
  return {schema:'factory/supervision@1',at:snapshot.at,supervisor:snapshot.supervisor,
    runningBuilders:snapshot.runningBuilders,total:actions.length,actions:actions.slice(0,limit),holdCount:holds.length,holds:holds.slice(0,limit).map(p=>({lane:p.lane,state:p.state,owner:p.owner,reason:p.reason?.slice(0,240),next:p.next?.slice(0,240)}))};
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const [op='next',a,b]=process.argv.slice(2);
    const {root,config}=loadConfig();
    const service=signals(root,{staleMinutes:config.heartbeat?.supervisorStaleMinutes ?? 30});
    let output;
    switch(op){
      case 'next': output=nextActions(service.refresh(),{limit:a===undefined?3:Number(a),lane:b}); break;
      case 'takeover': output={handoff:service.lastHandoff(),...nextActions(service.refresh())};break;
      case 'question': output={run:a,id:b,body:service.message(a,b)}; break;
      case 'answer': service.reply(a,b,fs.readFileSync(0,'utf8')); break;
      case 'ack': case 'resolve': service.acknowledge(a,op==='resolve'); break;
      case 'beat': service.supervisor(); break;
      case 'handoff': service.handoff(fs.readFileSync(0,'utf8'));break;
      default: throw Error('Expected next [limit [lane]], takeover, question RUN ID, answer RUN ID, ack RUN, resolve RUN, beat or handoff');
    }
    if(!output){service.refresh();output={ok:true,action:op};}
    console.log(JSON.stringify(output));
  }catch(err){console.error(err.message);process.exitCode=1;}
}
