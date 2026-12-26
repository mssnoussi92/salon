// A device of the household without a screen (CORE-16): Search and the smart categories (US-64) with
// the app's own services, composed as the app's root composes them (US-37), or will, for
// ./search.test.ts in Node and ./search-page.ts in a browser. Nothing here is in a build. What differs between the two comes in: the data worker, the
// library's storage, the transport to the companion and the clock.
import {
  adultCategoryRule,
  createAccountCatalogues,
  createAccountIndexes,
  createAccountServices,
  createAccountsView,
  createAccountTurns,
  createCatalogueService,
  createCompanionClient,
  createContentLanguageService,
  createGroupedLiveSetting,
  createIndexCalls,
  createLibraryLanguages,
  createLibraryRepository,
  createLibrarySecretStore,
  createLogger,
  createSearchService,
  createSmartSetting,
  createSmartTitles,
  openLibraryDb,
  type AccountIndexes,
  type SearchLimits,
  type SearchService,
  type SearchView,
  type SmartPages,
  type SmartTitles,
  type TitleCard,
} from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import {
  writable,
  type Clock,
  type HttpTransport,
  type LogEntry,
  type PlaybackState,
  type StorageFactory,
  type WritableStore,
} from '@salon/core/ports';
import { connectDataWorker, type DataWorkerPort } from '@salon/core/worker';

export interface DeviceParts {
  readonly worker: DataWorkerPort;
  /** Where `salon-library` is kept. */
  readonly storage: StorageFactory;
  /** To the companion. */
  readonly http: Pick<HttpTransport, 'send'>;
  /** `/api/v1` on the page's origin. */
  readonly baseUrl: string;
  readonly clock: Clock;
  /** Saved in this order; the first is in use. */
  readonly logins: readonly {
    readonly baseUrl: string;
    readonly username: string;
    readonly password: string;
  }[];
  readonly limits?: Partial<SearchLimits>;
  readonly pages?: Partial<SmartPages>;
}

export interface SearchDevice {
  readonly ids: readonly AccountId[];
  readonly search: SearchService;
  readonly smart: SmartTitles;
  readonly indexes: AccountIndexes;
  readonly playback: WritableStore<PlaybackState>;
  /** The films of account `n` whose category names hold `words`, as when somebody opens it. */
  openFilms(n: number, words: string): Promise<number>;
  /** What the device has logged, the worker's lines too. */
  log(): readonly LogEntry[];
  stop(): void;
}

export async function startDevice(parts: DeviceParts): Promise<SearchDevice> {
  const { clock, baseUrl, limits = {}, pages = {} } = parts;
  const log = createLogger({ thread: 'main', clock });
  const http: HttpTransport = {
    kind: 'fetch',
    canSetRestrictedHeaders: false,
    send: (request) => parts.http.send(request),
  };
  const data = connectDataWorker(parts.worker, { limits: { maxCategoryBytes: 2_000_000 }, log });
  const db = await openLibraryDb({ storage: parts.storage, clock, log });
  const library = createLibraryRepository({ db, clock, log });
  const secrets = createLibrarySecretStore({ db });
  const playback = writable<PlaybackState>({ s: 'idle' });
  const { session, accounts, pool, account, activeId, keepIndexRef } = createAccountServices({
    data,
    db,
    secrets,
    playback: { state: playback, stop: () => Promise.resolve() },
    clock,
    log,
    randomBytes: () => crypto.getRandomValues(new Uint8Array(16)),
    setSecrets: (values) => {
      log.setSecrets(values);
    },
  });
  const drafts = await Promise.all(
    parts.logins.map(async (login, n) => {
      const draft = accounts.draft('xtream', login);
      if (!draft.ok) throw new Error('not a login');
      const status = await accounts.validate(draft.value);
      return { draft: draft.value, status, nickname: `Example ${String(n + 1)}` };
    }),
  );
  await accounts.keepAll(drafts);
  const saved = session.accounts;

  const catalogue = createCatalogueService({ data, active: session.active, log });
  const view = createAccountsView({ session, account, db, clock, log });
  const shared = { accounts: saved, account, clock, log };
  const catalogues = createAccountCatalogues({
    ...{ catalogue, active: session.active, activeId },
    ...{ pool, data, accounts: saved, log },
  });
  const live = createGroupedLiveSetting({ view, accounts: saved, db, clock, log });
  await Promise.all([view.load(), live.load()]);
  const own = createContentLanguageService({
    ...{ active: session.active, library, catalogue, clock, log },
    isAdult: adultCategoryRule(),
  });
  const languages = createLibraryLanguages({ ...shared, languages: own, library, catalogues });

  const client = createCompanionClient({ http, baseUrl, log });
  await client.start();
  const index = createIndexCalls({ http, baseUrl });
  const indexes = createAccountIndexes({
    ...shared,
    index,
    capabilities: client.capabilities,
    askCapabilities: () => client.start(),
    keep: keepIndexRef,
    secrets,
    playback,
    limits,
  });
  const turns = createAccountTurns(saved, clock);
  const search = createSearchService({
    ...shared,
    ...{ view, live, languages, catalogues, indexes, index, pool, data, turns },
    limits,
  });
  const smart = createSmartTitles({
    ...shared,
    ...{ view, languages, catalogues, indexes, turns, pages },
    setting: createSmartSetting({ db, clock, log }),
    household: writable({ audio: ['fr', 'ar', 'en'], shown: ['fr', 'ar', 'en'] }),
    capabilities: client.capabilities,
    titles: index.titles,
  });
  const ids = saved.get().map(({ id }) => id);

  return {
    ids,
    search,
    smart,
    indexes,
    playback,
    async openFilms(n, words) {
      const films = catalogues.of(ids[n] as AccountId);
      const { data: categories } = await films.categories('movie');
      const one = categories.find(({ name }) => name.includes(words));
      return one === undefined ? 0 : (await films.items('movie', one.id)).data.length;
    },
    log: () => log.entries(),
    stop() {
      smart.dispose();
      search.dispose();
      indexes.dispose();
      languages.dispose();
      own.dispose();
      session.dispose();
      data.close();
      db.close();
    },
  };
}

/** The cards as `Example Info 1 2 3`: a title, then the accounts that have it. */
export const cardsIn = (
  { ids }: Pick<SearchDevice, 'ids'>,
  { cards }: { readonly cards: SearchView['cards'] | readonly TitleCard[] },
): string[] =>
  ('live' in cards ? [...cards.live, ...cards.movie, ...cards.series] : cards).map(({ sources }) =>
    [
      sources[0].item.title,
      ...sources.map(({ accountId }) => String(ids.indexOf(accountId) + 1)),
    ].join(' '),
  );
