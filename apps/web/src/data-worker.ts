// The data worker entry (CORE-07c; ADR-0008; 03 §3.3; 04 §1.5 B3). A classic worker: Vite bundles
// it into one IIFE file with no imports at run time, because Chromium 79 has no module workers.
// It serves the DataClient over the worker RPC: every provider request through one scheduler,
// `salon-cache` in this thread's IndexedDB, the open sessions' credentials in this thread's memory.
// The web adapters it needs come from platform-web (CORE-04d, CORE-07a): the Clock, the raw fetch
// transport (the byte guard, timeouts, abort, `retryAfterMs`), which the runtime wraps in its
// RequestScheduler, and the IndexedDB storage.
import { serveDataWorker } from '@salon/core/worker';
import { createFetchTransport, createIdbStorage, createWebClock } from '@salon/platform-web';

const clock = createWebClock();
const storage = createIdbStorage({ clock });
serveDataWorker(self, {
  transport: createFetchTransport({ clock }),
  clock,
  storage,
  deleteDatabase: (name) => storage.deleteDatabase(name),
});
