// Shared lane-state rules. The board reevaluates leases while showing a saved snapshot.
export function laneStatus(snapshot, now = Date.now()) {
  const plans = snapshot.lanePlans ?? [];
  const observedJobs = (snapshot.jobs ?? []).filter(j => now - Date.parse(j.observedAt) <= snapshot.staleMinutes * 60000);
  const lanes = new Set([...observedJobs.map(j => j.lane), ...plans.map(p => p.lane), ...snapshot.runs.map(r => r.lane)]);
  return [...lanes].sort().map(lane => {
    const plan = plans.find(p => p.lane === lane);
    const runs = snapshot.runs.filter(r => r.lane === lane);
    const ids = new Set(runs.map(r => r.run));
    const pending = [...snapshot.questions.filter(q => ids.has(q.run) && q.state === 'needs_answer'), ...observedJobs.filter(j => j.lane === lane && j.state === 'needs_answer').map(j => ({ id: j.label, owner: plan?.owner }))];
    const waiting = new Set(pending.map(q => q.run));
    const fresh = r => now - Date.parse(r.leaseAt) <= snapshot.staleMinutes * 60000;
    const working = runs.filter(r => r.state === 'running' && fresh(r) && !waiting.has(r.run));
    const jobs = observedJobs.filter(j => j.lane === lane);
    const activeJobs = jobs.filter(j => j.state === 'running');
    const queuedJobs = jobs.filter(j => j.state === 'queued');
    const incident = snapshot.incidents.find(i => i.lane === lane);
    const stale = runs.some(r => r.state === 'stale' || ['launching','running'].includes(r.state) && !fresh(r));
    const launching = runs.some(r => r.state === 'launching' && fresh(r));
    const state = working.length || activeJobs.length ? 'running' : pending.length ? 'waiting for answer' : launching ? 'launching' : queuedJobs.length ? 'waiting for slot' : incident ? 'blocked' : stale ? 'stale' : plan?.state ?? 'idle';
    const reason = activeJobs.length ? activeJobs.map(j => j.label).join(', ') : working.length ? working.map(r => r.role + ' · ' + r.run).join(', ') :
      pending.length ? pending.map(q => q.id).join(', ') : queuedJobs.length ? queuedJobs.map(j => j.label).join(', ') : incident ? incident.occurrences.at(-1)?.reason : plan?.reason;
    return { lane, name: plan?.name ?? lane, state, reason: reason ?? '', owner: pending[0]?.owner ?? incident?.owner ?? plan?.owner ?? runs.at(-1)?.owner ?? '',
      pending: pending.length, next: plan?.handoff?.next ?? plan?.next ?? '', observedAt: plan?.at ?? null,
      ...(plan?.handoff ? {handoff: plan.handoff} : {}) };
  });
}
