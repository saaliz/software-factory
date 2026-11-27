import test from 'node:test';
import assert from 'node:assert/strict';
import {laneStatus} from './public/lane-status.js';
test('live lane transitions are distinct from planned work, queued drivers and stale observations',()=>{
 const now=Date.now(), at=new Date(now).toISOString(), s={staleMinutes:30, incidents:[], questions:[],runs:[],
 lanePlans:[{lane:'A',name:'Feature',state:'blocked',reason:'repair required'},{lane:'B',name:'Dependent',state:'waiting for dependency'}]};
 const state=()=>laneStatus(s,now)[0].state;
 assert.equal(state(),'blocked');s.jobs=[{lane:'A',state:'queued',label:'proof',observedAt:at}];assert.equal(state(),'waiting for slot');
 s.jobs[0].state='running';assert.equal(state(),'running');s.jobs[0].observedAt=new Date(now-3600000).toISOString();assert.equal(state(),'blocked');
 s.runs=[{run:'r',lane:'A',role:'builder',state:'running',leaseAt:at}];assert.equal(state(),'running');
 s.questions=[{run:'r',id:'q',state:'needs_answer'}];assert.equal(state(),'waiting for answer');
 s.questions[0].state='answered';s.runs[0].state='launch_failed';assert.equal(state(),'blocked');
 assert.equal(laneStatus(s,now)[1].state,'waiting for dependency');
});
