// The main thread's end of the data worker (CORE-07c; ADR-0008 §3, §5; 03 §3.4.3, §3.4.10, §6.4):
// sends the boot message with the device profile's limits, then serves the app CORE-02's DataClient
// over the worker. The composition root makes the worker itself (`new Worker(new URL(...))`, so
// Vite bundles it as a classic worker, 04 §1.5 B3) and hands it here.
//
// - The worker's log entries go to the main logger's `ingest`, which checks them and redacts them
//   again with the main thread's secrets (CORE-03).
// - The worker's `error` event (it failed to load or to start, 03 §6.4 "Worker can't start")
//   closes the client: every call still waiting rejects with UNKNOWN and its op, and so does any
//   later call. `onFailed` tells the root once; there is no automatic restart and no `'main'`
//   runtime to fall back to (ADR-0008 §5, OD-08). An uncaught error after the boot is the worker's
//   to log (serve.ts): it doesn't reach this event.
// - Before a category is asked for, the worker is told where the account's index is (index-place.ts).
import type { AppLogger } from '../app/diagnostics/index.ts';
import type { CatalogueRepository, IndexPlace } from '../data/index.ts';
import type { AccountId } from '../domain/index.ts';
import type { CapabilityLimits, Logger } from '../ports/index.ts';
import { connectDataClient } from '../rpc/index.ts';
import type { RemoteDataClient, RpcMessageEvent, RpcPort } from '../rpc/index.ts';
import { bootMessage } from './boot.ts';
import { placeMessage } from './index-place.ts';

/** The part of a `Worker` this end uses; the DOM's `Worker` fits it. */
export interface DataWorkerPort extends RpcPort {
  addEventListener(type: 'message', listener: (event: RpcMessageEvent) => void): void;
  addEventListener(type: 'error', listener: () => void): void;
}

export interface ConnectDataWorkerOptions {
  /** The device profile's limits (`CapabilityProfile.limits`). */
  readonly limits: CapabilityLimits;
  /** The main thread's logger: the RPC client's warnings, the failure, the worker's entries. */
  readonly log?: Logger & Pick<AppLogger, 'ingest'>;
  /** The account's index as its record has it now (CMP-05); absent: no account has one. */
  readonly indexOf?: (accountId: AccountId) => IndexPlace | undefined;
  /** Called once if the worker fails. */
  readonly onFailed?: () => void;
}

export function connectDataWorker(
  worker: DataWorkerPort,
  options: ConnectDataWorkerOptions,
): RemoteDataClient {
  const { log, onFailed, indexOf } = options;
  worker.postMessage(bootMessage(options.limits));
  const client = connectDataClient(worker, log === undefined ? {} : { log });
  if (log !== undefined) client.onLog((entry) => log.ingest(entry));
  let failed = false;
  worker.addEventListener('error', () => {
    if (failed) return;
    failed = true;
    // Never the event's message or file name: they may hold a URL.
    log?.error('the data worker failed');
    client.close();
    onFailed?.();
  });
  if (indexOf === undefined) return client;
  return {
    ...client,
    catalogue(accountId): CatalogueRepository {
      const catalogue = client.catalogue(accountId);
      return {
        ...catalogue,
        items(kind, categoryId, o) {
          worker.postMessage(placeMessage(accountId, indexOf(accountId)));
          return catalogue.items(kind, categoryId, o);
        },
      };
    },
  };
}
