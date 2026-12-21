// Helpers for grouped Live TV's specs (CORE-19d1), imported by tests only. Placeholders only
// (AGENTS.md rule 2): provider.example, USER, PASS, "Example" nicknames.
//
// GroupedLive reads what the app would: the finder's setup (finder.test-support.ts: one panel per
// account behind the real data runtime and the in-process RPC, under CORE-19a's pool, account 1 in
// use), AccountsView (CORE-19e) over its accounts, and each library's choices from a real
// `salon-library` through CORE-18b's service.
import { RecordingLogger } from '../../data/catalogue.test-support.ts';
import type { Account, AccountId, LibraryKey } from '../../domain/index.ts';
import { writable, type Db } from '../../ports/index.ts';
import { createContentLanguageService } from '../languages/content-language-service.ts';
import type { ContentLanguageService } from '../languages/types.ts';
import { openTestLibrary, type TestLibrary } from '../library/library.test-support.ts';
import { adultCategoryRule } from '../library/snapshot.ts';
import { createAccountsView } from './accounts-view.ts';
import { setupFinder, type FinderSetup, type TestFinder } from './finder.test-support.ts';
import { createGroupedLive } from './grouped-live.ts';
import { createLibraryLanguages } from './library-languages.ts';
import type {
  AccountsView,
  GroupedChannels,
  GroupedLiveHandle,
  GroupedRail,
  LibraryLanguages,
} from './types.ts';

export interface GroupedSetup extends FinderSetup {
  /** Account numbers to the account whose server, so whose library, they share. */
  readonly sharing?: Readonly<Record<number, number>>;
  /** Records written before the app starts. */
  readonly seed?: (t: { library: TestLibrary; key: (n: number) => LibraryKey }) => Promise<void>;
  /** The database GroupedLive keeps its setting in, made from the test's. */
  readonly db?: (db: Db) => Db;
}

/** `log` and `holds` are GroupedLive's, `clear` forgets its holds too. */
export interface TestGrouped extends Omit<TestFinder, 'finder'> {
  readonly grouped: GroupedLiveHandle;
  readonly view: AccountsView;
  readonly library: TestLibrary;
  /** The app's own service: the choices of the account in use's library. */
  readonly languages: ContentLanguageService;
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
  const active = writable<{ readonly libraryKey: LibraryKey } | null>({ libraryKey: key(1) });
  const languages = createContentLanguageService({
    active,
    library: library.repo,
    catalogue: t.client.catalogue(t.id(1)),
    clock: t.clock,
    log: library.log,
    isAdult: adultCategoryRule(),
  });
  await languages.ready();
  const choices = createLibraryLanguages({
    languages,
    library: library.repo,
    clock: t.clock,
    log: library.log,
  });
  const view = createAccountsView({
    session: { accounts: t.views, activate: () => Promise.resolve() },
    account,
    db: library.db,
    clock: t.clock,
    log: library.log,
  });
  const holds: string[] = [];
  const log = new RecordingLogger();
  const grouped = createGroupedLive({
    pool: {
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
    },
    data: t.client,
    accounts: t.views,
    view,
    languages: choices,
    db: setup.db?.(library.db) ?? library.db,
    account,
    clock: t.clock,
    log,
  });

  return {
    ...t,
    grouped,
    view,
    library,
    languages,
    choices,
    log,
    holds,
    key,
    number,
    use(n) {
      t.views.update((views) => views.map((one) => ({ ...one, isActive: one.id === t.id(n) })));
      active.set({ libraryKey: key(n) });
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
      choices.dispose();
      languages.dispose();
      t.close();
    },
  };
}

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
