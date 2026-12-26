// The Android app's data worker (AND-03; ADR-0021 §3): ../data-worker.ts with the app's transport in
// place of the browser's. The runtime wraps it in the same RequestScheduler. The worker has no bridge:
// what it gives up goes through the page (main.ts listens).
import { serveDataWorker } from '@salon/core/worker';
import { createNativeTransport, createRequestNames, tellAborts } from '@salon/platform-android';
import { createIdbStorage, createWebClock } from '@salon/platform-web';
import { categoryTagger } from '../category-tagger-loader.ts';

const clock = createWebClock();
const storage = createIdbStorage({ clock });
serveDataWorker(self, {
  transport: createNativeTransport({
    clock,
    names: createRequestNames(crypto.getRandomValues(new Uint8Array(8))),
    abort: tellAborts(self),
  }),
  clock,
  storage,
  tagger: categoryTagger,
  deleteDatabase: (name) => storage.deleteDatabase(name),
});
