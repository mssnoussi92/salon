// Helpers for the specs of grouped Live TV (CORE-19d) and of the grouped film and series rails
// (CORE-19f), imported by tests only. Placeholders only (AGENTS.md rule 2): provider.example, USER,
// PASS, "Example" nicknames.
//
// They read what the app would: the finder's setup (finder.test-support.ts: one panel per
// account behind the real data runtime and the in-process RPC, under CORE-19a's pool, account 1 in
// use), AccountsView and AccountCatalogues (CORE-19e) over its accounts, and each library's choices
// and favourites from a real `salon-library` through CORE-18b's and CORE-11b's services.
import { RecordingLogger } from '../../data/catalogue.test-support.ts';
import {
  splitItemKey,
  type Account,
  type AccountId,
  type ItemSummary,
  type LibraryKey,
} from '../../domain/index.ts';
import { writable, type Db } from '../../ports/index.ts';
import { createCatalogueService } from '../catalogue-service.ts';
import { createContentLanguageService } from '../languages/content-language-service.ts';
import type { ContentLanguageService } from '../languages/types.ts';
import { createLibraryService } from '../library/library-service.ts';
import { openTestLibrary, type TestLibrary } from '../library/library.test-support.ts';
import type { LibraryService, LibraryServiceDeps } from '../library/service-types.ts';
import { adultCategoryRule, librarySnapshotOf, type SnapshotExtras } from '../library/snapshot.ts';
import { createAccountCatalogues } from './account-catalogues.ts';
import { createAccountsView } from './accounts-view.ts';
import { setupFinder, type FinderSetup, type TestFinder } from './finder.test-support.ts';
import { createGroupedLiveSetting } from './grouped-live-setting.ts';
import { createGroupedLive } from './grouped-live.ts';
import { createGroupedTitles } from './grouped-titles.ts';
import { createLibraryLanguages } from './library-languages.ts';
import { createAccountTurns } from './turns.ts';
import type {
  AccountCatalogues,
  AccountsView,
  GroupedChannel,
  GroupedChannels,
  GroupedLive,
  GroupedLiveSetting,
  GroupedRail,
  GroupedTitles,
  GroupedTitlesDeps,
  LibraryLanguages,
  TitleKind,
} from './types.ts';

export interface GroupedSetup extends FinderSetup {
  /** Account numbers to the account whose server, so whose library, they share. */
  readonly sharing?: Readonly<Record<number, number>>;
  /** Records written before the app starts. */
  readonly seed?: (t: { library: TestLibrary; key: (n: number) => LibraryKey }) => Promise<void>;
  /** The database the setting is kept in, made from the test's. */
  readonly db?: (db: Db) => Db;
  /** The channel watched last on the device, as the app's own service is given it (CORE-11e). */
  readonly lastChannel?: NonNullable<LibraryServiceDeps['lastChannel']>;
}

/** `log` and `holds` are those of the grouped lists and the setting, `clear` forgets the holds too. */
export interface TestGrouped extends Omit<TestFinder, 'finder'> {
  /** What the grouped lists are made with, for another service over the same accounts. */
  readonly deps: GroupedTitlesDeps;
  readonly grouped: GroupedLive;
  readonly titles: Readonly<Record<TitleKind, GroupedTitles>>;
  readonly setting: GroupedLiveSetting;
  readonly view: AccountsView;
  /** Any saved account's reader (CORE-19e). */
  readonly catalogues: AccountCatalogues;
  readonly library: TestLibrary;
  /** The app's own services: the choices and the favourites of the account in use's library. */
  readonly languages: ContentLanguageService;
  readonly app: LibraryService;
  readonly choices: LibraryLanguages;
  /** Account `n`'s library. */
  key(n: number): LibraryKey;
  /** The account's number. */
  number(id: AccountId): number;
  /** Account `n` becomes the account in use, as SessionService publishes a switch. */
  use(n: number): void;
  /** Changes account `n`'s record, as a replace does. */
  change(n: number, patch: Partial<Account>): void;
}

export async function setupGrouped(setup: GroupedSetup): Promise<TestGrouped> {
  const t = await setupFinder(setup);
  const saved = setup.accounts ?? [1, 2, 3];
  const records = new Map<AccountId, Account>(
    saved.map((n) => {
      const { libraryKey } = t.record(setup.sharing?.[n] ?? n);
      return [t.id(n), { ...t.record(n), libraryKey }];
    }),
  );
  const account = (id: AccountId): Account | undefined => records.get(id);
  const key = (n: number): LibraryKey => {
    const found = account(t.id(n));
    if (found === undefined) throw new Error(`account ${String(n)} is not saved`);
    return found.libraryKey;
  };
  const number = (id: AccountId): number => saved.find((n) => t.id(n) === id) ?? 0;

  const library = await openTestLibrary();
  await setup.seed?.({ library, key });
  const active = writable<{ readonly id: AccountId; readonly libraryKey: LibraryKey } | null>({
    id: t.id(1),
    libraryKey: key(1),
  });
  const languages = createContentLanguageService({
    active,
    library: library.repo,
    catalogue: t.client.catalogue(t.id(1)),
    clock: t.clock,
    log: library.log,
    isAdult: adultCategoryRule(),
  });
  await languages.ready();
  const app = createLibraryService({
    active,
    library: library.repo,
    languages,
    clock: t.clock,
    log: library.log,
    ...(setup.lastChannel === undefined ? {} : { lastChannel: setup.lastChannel }),
    // Of imports only, as apps/web/src/app.ts passes them.
    onStored: (listener) =>
      library.repo.onStored((stored) => {
        if (stored.imported === true) listener(stored);
      }),
  });
  await app.ready();
  const view = createAccountsView({
    session: { accounts: t.views, activate: () => Promise.resolve() },
    account,
    db: library.db,
    clock: t.clock,
    log: library.log,
  });
  const holds: string[] = [];
  const log = new RecordingLogger();
  const pool: Pick<TestFinder['pool'], 'hold'> = {
    async hold(accountId, purpose, op) {
      holds.push(`hold:${purpose}:${String(number(accountId))}`);
      const held = await t.pool.hold(accountId, purpose, op);
      return {
        ...held,
        release: () => {
          holds.push(`release:${String(number(accountId))}`);
          held.release();
        },
      };
    },
  };
  const activeId = writable<AccountId | null>(t.id(1));
  const catalogues = createAccountCatalogues({
    catalogue: createCatalogueService({ data: t.client, active, log: library.log }),
    active,
    activeId,
    pool,
    data: t.client,
    accounts: t.views,
    log: library.log,
  });
  const choices = createLibraryLanguages({
    languages,
    library: library.repo,
    accounts: t.views,
    account,
    catalogues,
    clock: t.clock,
    log: library.log,
  });
  const setting = createGroupedLiveSetting({
    view,
    accounts: t.views,
    db: setup.db?.(library.db) ?? library.db,
    clock: t.clock,
    log,
  });
  const lists: GroupedTitlesDeps = {
    pool,
    data: t.client,
    accounts: t.views,
    view,
    languages: choices,
    library: app,
    records: library.repo,
    turns: createAccountTurns(t.views, t.clock),
    account,
    clock: t.clock,
    log,
  };
  const grouped = createGroupedLive({ ...lists, catalogues });
  const titles = {
    movie: createGroupedTitles('movie', lists),
    series: createGroupedTitles('series', lists),
  };

  return {
    ...t,
    deps: lists,
    grouped,
    titles,
    setting,
    view,
    catalogues,
    library,
    languages,
    app,
    choices,
    log,
    holds,
    key,
    number,
    use(n) {
      t.views.update((views) => views.map((one) => ({ ...one, isActive: one.id === t.id(n) })));
      activeId.set(t.id(n));
      active.set({ id: t.id(n), libraryKey: key(n) });
    },
    change(n, patch) {
      const before = records.get(t.id(n));
      if (before === undefined) throw new Error(`account ${String(n)} is not saved`);
      records.set(before.id, { ...before, ...patch });
      t.views.update((views) => [...views]);
    },
    clear() {
      t.clear();
      holds.length = 0;
    },
    close() {
      grouped.dispose();
      titles.movie.dispose();
      titles.series.dispose();
      catalogues.dispose();
      choices.dispose();
      app.dispose();
      languages.dispose();
      t.close();
    },
  };
}

/** A live channel as a list gives it. */
export const channel = (
  id: string,
  name: string,
  more: Partial<ItemSummary> = {},
): ItemSummary => ({
  kind: 'live',
  id,
  name,
  title: name,
  categoryIds: [],
  ...more,
});

/** The channels account 1, 2, … starred before the app starts, in the order they were added. */
export const starredBy =
  (by: Readonly<Record<number, readonly (readonly [ItemSummary, SnapshotExtras?])[]>>) =>
  async ({ library, key }: Parameters<NonNullable<GroupedSetup['seed']>>[0]): Promise<void> => {
    for (const [n, items] of Object.entries(by)) {
      for (const [item, extras] of items) {
        await library.repo.setFavourite(librarySnapshotOf(key(Number(n)), item, extras), true);
        library.clock.advance(1);
      }
    }
  };

/** Account `n`'s library as stored: its favourites' item IDs. */
export const storedBy = async (t: TestGrouped, n: number): Promise<string[]> =>
  (await t.library.repo.favourites(t.key(n))).map(
    ({ itemKey }) => splitItemKey(itemKey)?.providerId ?? '',
  );

/** The rows that have a star, as `rowsIn` writes them. */
export const starsIn = (t: TestGrouped, rows: readonly GroupedChannel[]): string[] =>
  rowsIn(t, { rows: rows.filter(t.grouped.starred.get()) });

/** A rail as `<name>: <n>:<categoryId> …`, a hidden member in brackets. */
export const railOf = (t: TestGrouped, { groups }: GroupedRail): string[] =>
  groups.map(({ name, members }) => {
    const each = members.map(({ accountId, category, visible }) => {
      const member = `${String(t.number(accountId))}:${category.id}`;
      return visible ? member : `(${member})`;
    });
    return `${name}: ${each.join(' ')}`;
  });

/** Rows as `<n>:<itemId> …`, a row's sources in order. */
export const rowsIn = (t: TestGrouped, { rows }: Pick<GroupedChannels, 'rows'>): string[] =>
  rows.map(({ sources }) =>
    sources.map((source) => `${String(t.number(source.accountId))}:${source.item.id}`).join(' '),
  );

/** Notes as `<n>:<code>`. */
export const notesIn = (t: TestGrouped, { notes }: Pick<GroupedRail, 'notes'>): string[] =>
  notes.map(({ accountId, error }) => `${String(t.number(accountId))}:${error.code}`);
