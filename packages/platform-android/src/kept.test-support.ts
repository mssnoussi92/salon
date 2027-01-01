// What the tests of the logins and of the library's copy share (AND-03b): one device, whose app and whose
// WebView storage each live or are lost on their own, started as often as the test wants. Placeholders
// only (AGENTS.md rule 2).
import { createLibraryRepository, openLibraryDb, type LibraryStore } from '@salon/core/app';
import {
  itemKeyOf,
  libraryKeyOf,
  parseAccountId,
  parseSourceKey,
  type AccountId,
} from '@salon/core/domain';
import type { Db, PageMessageType } from '@salon/core/ports';
import {
  createMemoryStorage,
  type MemoryStorage,
} from '../../core/src/data/memory-storage.test-support.ts';
import { NativeRefused, type NativeBridge } from './bridge/index.ts';
import { createKeptStorage, type KeptStorage } from './library/index.ts';
import { greeted, type HandClock, type Joined, type KeptLog } from './page.test-support.ts';
import { createNativeSecretStore } from './secrets/index.ts';

function made<T>(value: T | null): T {
  if (value === null) throw new Error('bad placeholder');
  return value;
}

export const ONE: AccountId = made(parseAccountId('00112233445566778899aabbccddeeff'));
export const TWO: AccountId = made(parseAccountId('ffeeddccbbaa99887766554433221100'));
/** One that is typed again: a new id. */
export const NEW: AccountId = made(parseAccountId('0123456789abcdef0123456789abcdef'));
export const LOGIN = { username: 'USER', password: 'PASS' } as const;
export const SERVER = made(parseSourceKey('xtream:http://provider.example:8080'));
export const LIBRARY = libraryKeyOf(SERVER);

/** An account's record as CORE-11a stores it: no login in it. */
export const accountOf = (id: AccountId, order: number, more: object = {}) => ({
  id,
  sourceType: 'xtream',
  nickname: `Account ${String(order)}`,
  config: { baseUrl: 'http://provider.example:8080' },
  sourceKey: SERVER,
  libraryKey: LIBRARY,
  order,
  isActive: order === 0,
  status: { state: 'active', checkedAt: 1, message: 'Hello' },
  createdAt: 1,
  updatedAt: 1,
  ...more,
});

/** Lets promises that wait for other promises settle, however many there are. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve));
}

/** The app, which the storage's loss doesn't touch: any fake of it. */
type FakeApp = Parameters<typeof greeted>[0];

export interface Start {
  readonly storage: KeptStorage;
  readonly db: Db;
  readonly repo: LibraryStore;
  readonly secrets: ReturnType<typeof createNativeSecretStore>;
  readonly clock: HandClock;
  readonly log: KeptLog;
  readonly bridge: NativeBridge;
  star(id: string, snapshot?: object): Promise<void>;
  favourites(): Promise<readonly string[]>;
  /** So much time without a change, and what comes of it. */
  quiet(ms: number): Promise<void>;
}

export interface TestDevice {
  /** IndexedDB. Another one in its place: the WebView's storage is lost. */
  memory: MemoryStorage;
  /** The messages the app refuses, until the test takes them out. */
  readonly refused: Set<PageMessageType>;
  /** The questions the app was asked, in order. */
  readonly asked: PageMessageType[];
  rows(store: string): unknown[];
  /** A page that starts: `salon-library` opened as the root opens it. */
  start(): Promise<Start>;
  /** The page's database alone, as a build from before AND-03b opens it. */
  olderBuild(): Promise<Db>;
}

export function device(app: FakeApp): TestDevice {
  const refused = new Set<PageMessageType>();
  const asked: PageMessageType[] = [];
  const refusing = ({ bridge }: Joined<FakeApp>): NativeBridge => ({
    ...bridge,
    ask(message, o) {
      const { type } = message as { readonly type: PageMessageType };
      asked.push(type);
      return refused.has(type)
        ? Promise.reject(new NativeRefused('failed'))
        : bridge.ask(message, o);
    },
  });
  const on: TestDevice = {
    memory: createMemoryStorage(),
    refused,
    asked,
    rows: (store) => on.memory.rows('salon-library', store),
    async olderBuild() {
      const { clock, log } = await greeted(app);
      return openLibraryDb({ storage: on.memory, clock, log });
    },
    async start() {
      const joined = await greeted(app);
      const { clock, log } = joined;
      const bridge = refusing(joined);
      const storage = createKeptStorage({ storage: on.memory, bridge, clock, buildId: 'test' });
      const opening = openLibraryDb({ storage, clock, log });
      if (refused.has('library.load')) {
        // The page waits a moment before it asks again.
        await settle();
        await clock.advance(1000);
      }
      const db = await opening;
      storage.logTo(log);
      const repo = createLibraryRepository({ db, clock, log });
      return {
        storage,
        db,
        repo,
        secrets: createNativeSecretStore({ bridge, db }),
        clock,
        log,
        bridge,
        async star(id, snapshot = {}) {
          const itemKey = itemKeyOf(LIBRARY, 'movie', id);
          const item = { title: `Example ${id}`, ...snapshot };
          await repo.setFavourite(
            { itemKey, libraryKey: LIBRARY, kind: 'movie', snapshot: item },
            true,
          );
        },
        favourites: async () =>
          (await repo.favourites(LIBRARY)).map(({ snapshot }) => snapshot.title),
        async quiet(ms) {
          await clock.advance(ms);
          await settle();
        },
      };
    },
  };
  return on;
}
