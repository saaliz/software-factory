// Provider-independent supervision. No model, credentials, desktop hook, or Git mutation is used.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {loadConfig} from './config.mjs';
import {signals} from './signals.mjs';
import {handoffChecks, readMergeQueue} from './handoffs.mjs';

export function supervision(snapshot, {lane, queue = {items: []}}={}) {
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
  const plans = snapshot.lanePlans ?? [];
  if (queue.problem) add('inspect_merge_queue', {lane, reason:queue.problem});
  // A published item is more specific than a lane's summary of that same handoff.
  const extraPlans = plans.filter(plan => plan.handoff && !queue.items.some(item => {
    const itemLane = item.lane ?? item.handoff?.lane ?? runs.get(item.handoff?.run)?.lane;
    return itemLane === plan.lane && (item.name === plan.name ||
      (plan.handoff.run && item.handoff?.run === plan.handoff.run));
  }));
  const checks = handoffChecks(snapshot, [...queue.items, ...extraPlans]);
  for (const check of checks) {
    unavailable.add(check.lane);
    if (check.state === 'unclaimed') add('reconcile_unclaimed_successor', check);
  }
  for(const p of plans) if(p.state==='ready' && !unavailable.has(p.lane))
    add('prepare_next_step',{lane:p.lane,owner:p.owner,next:p.next});
  const trackedLanes = new Set(checks.map(check => check.lane));
  const holds=plans.filter(p=>(!lane || p.lane===lane) && !trackedLanes.has(p.lane) && ['blocked','waiting for dependency'].includes(p.state) &&
    !snapshot.runs.some(r=>r.lane===p.lane && ['running','launching'].includes(r.state)) &&
    !(snapshot.jobs ?? []).some(j=>j.lane===p.lane && j.state==='running' && Date.parse(snapshot.at)-Date.parse(j.observedAt)<=snapshot.staleMinutes*60000))
    .map(p=>({lane:p.lane,state:p.state,owner:p.owner,reason:p.reason?.slice(0,240),next:p.next?.slice(0,240)}));
  for (const check of checks) {
    if (check.state === 'held' && (!lane || lane === check.lane)) {
      const {owner, reason, since, observedSince, resumeOn, retryAt} = check.hold;
      holds.push({lane:check.lane, item:check.item, state:'held', owner, reason, since, observedSince, resumeOn, retryAt});
    }
  }
  return {schema:'factory/supervision@1',at:snapshot.at,supervisor:snapshot.supervisor,
    runningBuilders:snapshot.runningBuilders,total:actions.length,actions,holdCount:holds.length,holds};
}

export function nextActions(snapshot, {limit=3, ...options}={}) {
  if (!Number.isInteger(limit) || limit<1 || limit>20) throw Error('Limit must be 1 to 20');
  const result = supervision(snapshot, options);
  return {...result, actions:result.actions.slice(0,limit), holds:result.holds.slice(0,limit)};
}

async function branchHealth(root) {
  const tool = path.join(root, 'factory', 'tools', 'branch.mjs');
  if (!fs.existsSync(tool)) return {lines:[]};
  const {projectLineHealth} = await import(pathToFileURL(tool).href);
  const health = projectLineHealth?.(root, {report:true}) ?? [];
  return Array.isArray(health) ? {lines:health} : health;
}

async function check(root, service) {
  const queue = readMergeQueue(root);
  const {lines, uncheckedBranches} = await branchHealth(root);
  const actions = lines.filter(line => line.colour === 'RED').map(line =>
    ({action:'inspect_line', branch:line.name, colour:line.colour, reason:line.flags.join(' | ')}));
  if (queue.problem || queue.items.some(item => item.state !== 'merged' && (item.handoff || item.state === 'ready')) ||
      fs.existsSync(path.join(root, 'tmp/ci/factory-signals'))) {
    actions.push(...supervision(service.refresh(), {queue}).actions);
  }
  return {total:actions.length, actions, ...(uncheckedBranches === undefined ? {} : {uncheckedBranches})};
}

if(process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)){
  try{
    const [op='next',a,b]=process.argv.slice(2);
    const {root,config}=loadConfig();
    const service=signals(root,{staleMinutes:config.heartbeat?.supervisorStaleMinutes ?? 30});
    let output;
    switch(op){
      case 'check': {
        output = await check(root, service);
        if (output.total) process.exitCode = 1;
        break;
      }
      case 'next': output=nextActions(service.refresh(),{queue:readMergeQueue(root),limit:a===undefined?3:Number(a),lane:b}); break;
      case 'takeover':
        output = {handoff:service.lastHandoff(),
          heartbeat:{action:'verify_project_chat_schedule', method:'factory/methods/project-heartbeat.md'},
          ...nextActions(service.refresh(), {queue:readMergeQueue(root)})};
        break;
      case 'question': output={run:a,id:b,body:service.message(a,b)}; break;
      case 'answer': service.reply(a,b,fs.readFileSync(0,'utf8')); break;
      case 'ack': case 'resolve': service.acknowledge(a,op==='resolve'); break;
      case 'beat': service.supervisor(); break;
      case 'handoff': service.handoff(fs.readFileSync(0,'utf8'));break;
      default: throw Error('Expected check, next [limit [lane]], takeover, question RUN ID, answer RUN ID, ack RUN, resolve RUN, beat or handoff');
    }
    if(!output){service.refresh();output={ok:true,action:op};}
    console.log(JSON.stringify(output));
  }catch(err){console.error(err.message);process.exitCode=process.argv[2]==='check'?2:1;}
}
