// The page of ./search-check.ts: a device without a screen (./search-device.ts) in a browser, on the
// test build's own data worker. Bundled when the check runs, and in no build.
import { fail } from '@salon/core/domain';
import type { HttpTransport } from '@salon/core/ports';
import type { DataWorkerPort } from '@salon/core/worker';
import { createMemoryStorage } from '../../../packages/core/src/data/memory-storage.test-support.ts';
import { systemClock } from '../src/modules/search-index/clock.ts';
import { cardsIn, startDevice, type DeviceParts, type SearchDevice } from './search-device.ts';

declare const Worker: new (url: string) => DataWorkerPort;

const http: Pick<HttpTransport, 'send'> = {
  async send({ url, method = 'GET', headers = {}, body = null, timeoutMs, signal, op }) {
    const own = new AbortController();
    const stop = (): void => {
      own.abort();
    };
    const cancel = systemClock.after(timeoutMs, stop);
    signal?.addEventListener('abort', stop);
    try {
      const answer = await fetch(url, { method, headers, body, signal: own.signal });
      const text = await answer.text();
      return { status: answer.status, finalUrl: url, text: () => Promise.resolve(text) };
    } catch {
      throw fail('PROVIDER_UNREACHABLE', op);
    } finally {
      cancel();
    }
  },
};

/** What a text gave, in milliseconds after its last letter. */
export interface Asked {
  readonly firstMs: number;
  readonly allMs: number;
  readonly cards: readonly string[];
  readonly line: string;
}

/** Past it something hangs: a companion that is silent takes 3 s. */
const GIVE_UP_MS = 20_000;

let device: SearchDevice | undefined;
const started = (): SearchDevice => {
  if (device === undefined) throw new Error('start() first');
  return device;
};
let visit: ReturnType<SearchDevice['search']['open']> | undefined;

const page = {
  async start(worker: string, logins: DeviceParts['logins']): Promise<void> {
    device = await startDevice({
      worker: new Worker(worker),
      storage: createMemoryStorage(),
      http,
      baseUrl: '/api/v1',
      clock: systemClock,
      logins,
    });
  },
  openFilms: (n: number, words: string): Promise<number> => started().openFilms(n, words),
  /** Search opens. */
  open(): void {
    visit = started().search.open();
  },
  /** Until the builds stand so, one phase for each account. */
  builds: (...phases: string[]): Promise<void> =>
    new Promise((done) => {
      const { plan } = started().indexes;
      const isThere = (): boolean =>
        plan
          .get()
          .map(({ phase }) => phase.at)
          .join() === phases.join();
      if (isThere()) {
        done();
        return;
      }
      const stop = plan.subscribe(() => {
        if (!isThere()) return;
        stop();
        done();
      });
    }),
  /** Another text than the one before: that one is on screen already. */
  ask: (text: string): Promise<Asked> =>
    new Promise((done, failed) => {
      if (visit === undefined) throw new Error('open() first');
      const { view, line } = visit;
      const from = performance.now();
      const since = (): number => Math.round(performance.now() - from);
      const giveUp = systemClock.after(GIVE_UP_MS, () => {
        failed(new Error('no answer'));
      });
      let firstMs: number | undefined;
      const stop = view.subscribe((now) => {
        if (now.query !== text) return;
        firstMs ??= since();
        if (now.busy) return;
        stop();
        giveUp();
        const { ids } = started();
        const said = JSON.stringify(line.get(), (key, value: unknown) =>
          key === 'accountId' ? ids.findIndex((id) => id === value) + 1 : value,
        );
        done({ firstMs, allMs: since(), cards: cardsIn({ ids }, now), line: said });
      });
      visit.type(text);
    }),
};

export type SearchPage = typeof page;
Object.assign(globalThis, { salonSearch: page });
