// A local runner emits one JSON object per line. The parent supplies the run ID and evidence location.
export function eventObserver(service, run, evidence) {
  let result;
  return {
    line(line) {
      const event = JSON.parse(line);
      if (event.schema !== 'factory/worker-event@1') throw Error('Unsupported worker event schema');
      if (result) throw Error('Worker event arrived after result');
      switch (event.type) {
        case 'started': service.started(run, event.checkout); break;
        case 'heartbeat': service.touch(run); break;
        case 'proof': service.proof(run, event); break;
        case 'needs_answer': service.request(run, event.id, event.body); break;
        case 'resumed': service.resumed(run, event.id); break;
        case 'result':
          if (!Number.isSafeInteger(event.exitCode)) throw Error('Invalid worker result');
          result = event.exitCode;
          break;
        default: throw Error('Unknown worker event');
      }
    },
    end(outerCode, streamError) {
      const code = outerCode || (streamError || result === undefined ? 1 : result);
      service.finish(run, {exitCode:code, outerCode, evidence,
        incident:streamError || result === undefined ? 'worker-stream-error' : 'worker-exit',
        reason:streamError ?? (result === undefined ? 'Missing worker result' : 'Worker process ended')});
    }
  };
}
