// A household whose accounts all have a category of one name, some of them a film that fails in the
// first one, and whose panels and home server take their time (CORE-21b), imported by tests only: the
// waits of the finder (finder.wait.test.ts) and of the policy (../playback/other-sources.wait.test.ts).
// Every name is invented.
import { flush, NOW, RecordingLogger, testClock } from '../../data/catalogue.test-support.ts';
import { itemTitleOf } from '../../domain/index.ts';
import type { SearchHit } from '../../ports/index.ts';
import { indexOf, SEARCHES } from '../search/account-indexes.test-support.ts';
import { openLibraryChoices } from '../search/search-service.test-support.ts';
import { createTitleIndex } from '../search/title-index.ts';
import { nameOf, setupFinder, type TestFinder } from './finder.test-support.ts';
import type { FindOrigin, SourceFinderDeps } from './types.ts';

const FILM = 'FR: Larkhollow (2021)';
const OTHER_FILM = 'FR: Brumeval (2019)';
const CATEGORY = '5';

interface WaitsSetup {
  readonly accounts: readonly number[];
  /** The accounts that have the film, besides the first one's, which fails. */
  readonly having: readonly number[];
  /** Whose index the home server has, up to date. Default: nobody's. */
  readonly indexed?: readonly number[];
  /** The server of an account. Default: each its own. */
  readonly serverOf?: (n: number) => number;
  /** What plays or starts. Default: nothing does. */
  readonly playback?: SourceFinderDeps['playback'];
}

export interface Waits {
  readonly t: TestFinder;
  /** Account 1's film, its lists read. */
  readonly origin: FindOrigin;
  /** The home server takes this long; `never`: it hangs. */
  readonly home: { pace: number | 'never'; asked: number };
  /** Moves the time on, in small steps, everything answering in between. */
  readonly pass: (ms: number) => Promise<void>;
}

export const STEP_MS = 50;

export async function setupWaits(o: WaitsSetup): Promise<Waits> {
  const { accounts, having, indexed = [], serverOf = (n: number) => n } = o;
  const filmsOf = (n: number): readonly string[] =>
    n === 1 || having.includes(n) ? [OTHER_FILM, FILM] : [OTHER_FILM];
  const library = openLibraryChoices({ clock: testClock(), log: new RecordingLogger() });
  const home: Waits['home'] = { pace: 50, asked: 0 };
  const t = await setupFinder({
    accounts,
    servers: Object.fromEntries(accounts.map((n) => [n, serverOf(n)])),
    choices: (libraryKey) => library.of(libraryKey),
    ...(o.playback === undefined ? {} : { playback: o.playback }),
    answer: (n, action) => {
      if (action === 'get_vod_categories') {
        return [{ category_id: CATEGORY, category_name: 'FR | CINEMA', parent_id: 0 }];
      }
      if (action !== 'get_vod_streams') return [];
      return filmsOf(n).map((name, at) => ({
        ...{ num: at + 1, name, stream_type: 'movie', stream_id: n * 100 + at },
        ...{ category_id: CATEGORY, container_extension: 'mp4' },
      }));
    },
    index: ({ clock, log }) =>
      createTitleIndex({
        index: {
          async search(indexId, { q }, signal) {
            home.asked += 1;
            const { pace } = home;
            await new Promise<void>((resolve) => {
              signal?.addEventListener('abort', () => resolve());
              if (pace !== 'never') clock.after(pace, resolve);
            });
            const n = Number(indexId);
            const hits = filmsOf(n).map((name, at): SearchHit => {
              const item = { kind: 'movie' as const, id: String(n * 100 + at), name };
              const made = { ...item, ...itemTitleOf(name), categoryIds: [CATEGORY] };
              return { ...made, langTags: ['fr'], rank: 0 };
            });
            const movie = hits.filter(({ name }) => name.toLowerCase().includes(q));
            return { scope: 'full', groups: { movie } };
          },
        },
        capabilities: { get: () => SEARCHES },
        account: (id) => {
          const n = Number(nameOf(id));
          return indexed.includes(n) ? { indexRef: { indexId: indexOf(n), builtAt: NOW } } : {};
        },
        forget: () => undefined,
        clock,
        log,
      }),
  });
  const item = await t.item('movie', CATEGORY, '101');
  t.clear();
  return {
    ...{ t, home, origin: { accountId: t.id(1), item } },
    async pass(ms) {
      await flush(150);
      for (let passed = 0; passed < ms; passed += STEP_MS) {
        t.clock.advance(STEP_MS);
        await flush(150);
      }
    },
  };
}
