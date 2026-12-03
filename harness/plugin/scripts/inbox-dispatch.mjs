import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConfig } from './config.mjs';
import { inboxKind, openInbox } from './inbox.mjs';

function routes(handlers) {
  const entries = Object.entries(handlers ?? {});
  if (!entries.length) throw Error('Expected at least one trusted inbox handler');
  for (const [kind, handler] of entries) {
    inboxKind(kind);
    if (typeof handler !== 'function') throw Error('Invalid inbox handler for ' + kind);
  }
  return new Map(entries);
}

function checkInterval(value, label) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) throw Error('Invalid ' + label);
}

async function drain(inbox, handlers, { leaseMs = 30_000, retryMs = 5_000, limit = 32, signal } = {}) {
  checkInterval(leaseMs, 'dispatcher lease');
  checkInterval(retryMs, 'dispatcher retry delay');
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error('Invalid dispatcher limit');
  const kinds = [...handlers.keys()];
  const counts = { claimed: 0, acknowledged: 0, retried: 0, lost: 0 };
  while (counts.claimed < limit && !signal?.aborted) {
    const claim = inbox.claim(kinds, { leaseMs });
    if (!claim) break;
    counts.claimed++;
    const action = new AbortController();
    const renewal = setInterval(() => {
      try {
        if (!inbox.renew(claim, leaseMs)) action.abort();
      } catch (error) { action.abort(error); }
    }, Math.max(1, Math.floor(leaseMs / 3)));
    try {
      const event = Object.freeze(claim.event);
      const receipt = await handlers.get(event.kind)(event, { signal: action.signal });
      const acknowledged = !action.signal.aborted && inbox.ack(claim, receipt);
      counts[acknowledged ? 'acknowledged' : 'lost']++;
    } catch (error) {
      const retried = !action.signal.aborted && inbox.retry(claim, error, retryMs);
      counts[retried ? 'retried' : 'lost']++;
    } finally { clearInterval(renewal); }
  }
  return counts;
}

export function dispatchOnce(inbox, handlers, options) {
  return drain(inbox, routes(handlers), options);
}

export function watchInbox(inbox, handlers, {
  pollMs = 5_000, onError = error => console.error(error.message), onDispatch = () => {}, signal, ...options
} = {}) {
  const configured = routes(handlers);
  checkInterval(pollMs, 'dispatcher polling interval');
  const stop = new AbortController();
  let watcher, current;
  let requested = false;

  function wake() {
    if (stop.signal.aborted) return;
    if (current) { requested = true; return; }
    current = drain(inbox, configured, { ...options, signal: stop.signal })
      .then(counts => {
        if (counts.claimed) onDispatch(counts);
        if (counts.claimed === (options.limit ?? 32)) requested = true;
      }).catch(onError).finally(() => {
        current = undefined;
        if (requested) {
          requested = false;
          // Yield so timers and file notifications can run between full batches.
          setImmediate(wake);
        }
      });
  }

  // Watching the directory survives the wake file being created or replaced. Polling always runs.
  try {
    watcher = fs.watch(inbox.directory, (_event, filename) => { if (filename === null || filename === 'wake') wake(); });
    watcher.on('error', error => { watcher.close(); onError(error); });
  } catch (error) { onError(error); }
  const timer = setInterval(wake, pollMs);

  function close() {
    stop.abort();
    clearInterval(timer);
    watcher?.close();
    signal?.removeEventListener('abort', close);
    return current ?? Promise.resolve();
  }

  signal?.addEventListener('abort', close, { once: true });
  if (signal?.aborted) close();
  else wake();
  return { close };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let inbox, watcher;
  try {
    const [command, adapter, ...extra] = process.argv.slice(2);
    if (!['once', 'watch'].includes(command) || !adapter || extra.length) throw Error('Usage: inbox-dispatch.mjs once|watch TRUSTED_ADAPTER.mjs');
    const { handlers } = await import(pathToFileURL(path.resolve(adapter)).href);
    inbox = openInbox(loadConfig().root);
    if (command === 'once') console.log(JSON.stringify(await dispatchOnce(inbox, handlers)));
    else {
      watcher = watchInbox(inbox, handlers, { onDispatch: counts => console.log(JSON.stringify(counts)) });
      async function shutdown() {
        process.off('SIGINT', shutdown);
        process.off('SIGTERM', shutdown);
        try { await watcher.close(); } finally { inbox.close(); }
      }
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { if (!watcher) inbox?.close(); }
}
