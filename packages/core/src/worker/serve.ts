// The data worker's own end (CORE-07c; ADR-0008; 03 §3.3, §3.4.3, §6.6): what the worker entry
// (apps/web/src/data-worker.ts) runs. It waits for the boot message, then makes the worker's
// logger and the data runtime and serves them over CORE-02's RPC.
//
// - The logger redacts with exactly the secrets the runtime holds (`onSecrets` → `setSecrets`),
//   and each entry it keeps is forwarded to the main thread on the RPC's log channel
//   (`onEntry(server.forwardLog)`, CORE-03), where the main logger redacts it again.
// - After the boot, an uncaught error is logged without its message (it may hold a URL) and kept
//   from reaching the main thread's `error` event, which would close the client for good: the
//   calls keep their own error answers. An error before the boot has finished still reaches it.
import { createLogger } from '../app/diagnostics/index.ts';
import type { IndexPlace } from '../data/index.ts';
import type { AccountId } from '../domain/index.ts';
import type { RpcMessageEvent, RpcPort } from '../rpc/index.ts';
import { serveDataClient } from '../rpc/index.ts';
import { FALLBACK_LIMITS, readBoot } from './boot.ts';
import { readPlace } from './index-place.ts';
import { createDataRuntime, type DataRuntimeDeps } from './runtime.ts';

/** The part of an uncaught error's event this end uses. */
interface UncaughtError {
  preventDefault(): void;
}

/** The part of a worker's global scope (`self`) this end uses. */
export interface DataWorkerScope extends RpcPort {
  addEventListener(type: 'message', listener: (event: RpcMessageEvent) => void): void;
  addEventListener(type: 'error', listener: (event: UncaughtError) => void): void;
}

/** What the entry passes in; the boot message gives the limits, this end makes the logger. */
export type DataWorkerDeps = Omit<DataRuntimeDeps, 'log' | 'limits' | 'indexOf' | 'onSecrets'>;

export function serveDataWorker(scope: DataWorkerScope, deps: DataWorkerDeps): void {
  const log = createLogger({ thread: 'worker', clock: deps.clock });

  function onBoot(event: RpcMessageEvent): void {
    const boot = readBoot(event.data);
    if (boot === undefined) return;
    scope.removeEventListener('message', onBoot);
    const places = new Map<AccountId, IndexPlace | undefined>();
    scope.addEventListener('message', ({ data }) => {
      const told = readPlace(data);
      if (told !== undefined) places.set(told.accountId, told.place);
    });
    const runtime = createDataRuntime({
      ...deps,
      log,
      limits: boot === 'malformed' ? FALLBACK_LIMITS : boot,
      indexOf: (accountId) => places.get(accountId),
      onSecrets: (secrets) => log.setSecrets(secrets),
    });
    const server = serveDataClient(scope, runtime, { log });
    log.onEntry(server.forwardLog);
    if (boot === 'malformed') log.warn('data worker: malformed boot message, TV limits used');
    scope.addEventListener('error', (uncaught) => {
      log.error('data worker: uncaught error');
      uncaught.preventDefault();
    });
  }

  scope.addEventListener('message', onBoot);
}
