// The smart categories over accounts the test drives (US-64), imported by tests only: each has its
// titles and its category lists, and answers after its own time on a fake clock. The accounts' indexes
// are the search's own service, over the companion of its tests, and the libraries' rule is the real
// one. Placeholders and invented titles only (AGENTS.md rule 2).
import { NOW } from '../../data/catalogue.test-support.ts';
import type { CatalogueRepository } from '../../data/index.ts';
import {
  fail,
  itemTitleOf,
  type AccountId,
  type AppFailure,
  type CatalogueKind,
  type Category,
  type IndexId,
  type ItemSummary,
  type LangTag,
  type LibraryKey,
  type PresetHousehold,
  type SmartCategories,
} from '../../domain/index.ts';
import {
  derived,
  writable,
  type ServerCapabilities,
  type TitlesPage,
  type TitlesRequest,
} from '../../ports/index.ts';
import {
  HOUR,
  id,
  indexOf,
  SEARCHES,
  setupIndexes,
} from '../search/account-indexes.test-support.ts';
import { categoryOf, openLibraryChoices, shown } from '../search/search-service.test-support.ts';
import { nameOf } from '../sources/accounts-view.test-support.ts';
import { areTogether, takingPartOf } from '../sources/taking-part.ts';
import { createAccountTurns } from '../sources/turns.ts';
import { createSmartTitles } from './smart-titles.ts';
import type { SmartEntry, SmartPages, SmartVisit } from './types.ts';

/** What it says since it has the route (US-64 PR 2). */
export const TITLES: ServerCapabilities = {
  ...SEARCHES,
  features: { ...SEARCHES.features, titles: true },
};

export const DAY = 24 * HOUR;
/** The IDs count up, so two titles are never one stream by accident. */
let lastId = 0;

/** A film of category 7 with its clean title, added `day` days after the first. */
export const film = (name: string, day: number, more: Partial<ItemSummary> = {}): ItemSummary => ({
  ...{ kind: 'movie', id: String(++lastId), name, categoryIds: ['7'], addedAt: day * DAY },
  ...itemTitleOf(name),
  ...more,
});
/** `count` films, the newest first: `Tern 1`, on day `from`, to `Tern <count>`, one every `step` days. */
export const films = (name: string, count: number, from: number, step = 1): ItemSummary[] =>
  Array.from({ length: count }, (_, at) =>
    film(`${name} ${String(at + 1)} (2024)`, from - at * step),
  );

/** One account, as its provider and the companion know it. */
class FakeAccount {
  titles: ItemSummary[] = [];
  categories: Category[] = [categoryOf('movie', '7'), categoryOf('series', '7')];
  /** How long each takes. */
  readonly ms = { lists: 5, titles: 20 };
  /** Its index gives what it was asked to leave out. */
  isDeaf = false;
  /** What each rejects with. */
  readonly failures: { lists?: AppFailure; titles?: AppFailure } = {};
}

interface Question {
  readonly at: number;
  readonly n: number;
  readonly request: TitlesRequest;
  /** Taken back before its answer was there. */
  isAborted: boolean;
}

export const TOP: SmartEntry = {
  id: 'movies-top',
  name: null,
  filter: { v: 1, kind: 'movie', ratingMin: 8 },
};

interface Options {
  /** The first one is in use. Default: 1, 2 and 3. */
  readonly accounts?: readonly number[];
  /** Whose index is there, an hour old. Default: every one's. */
  readonly indexed?: readonly number[];
  readonly capabilities?: ServerCapabilities | null;
  readonly pages?: Partial<SmartPages>;
  /** Each look at the clock is 30 ms after the one before: every join of the pages is in slices, 5 ms apart. */
  readonly isSlow?: boolean;
}

export function setupTitles(o: Options = {}) {
  const numbers = o.accounts ?? [1, 2, 3];
  const capabilities = o.capabilities === undefined ? TITLES : o.capabilities;
  const t = setupIndexes({ accounts: numbers, capabilities });
  for (const n of o.indexed ?? numbers) t.built(n, HOUR);
  const { time, log, companion } = t;
  const { clock } = time;
  const accounts = new Map<AccountId, FakeAccount>();
  const at = (n: number): FakeAccount => {
    const account = accounts.get(id(n)) ?? new FakeAccount();
    accounts.set(id(n), account);
    return account;
  };
  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      clock.after(ms, resolve);
    });

  const isAll = writable(true);
  const takingPart = derived([t.accounts], ([views]) => takingPartOf(views));
  const together = derived(
    [isAll, takingPart, t.accounts],
    ([all, ids, views]) => all && areTogether(views, ids),
  );
  const languages = openLibraryChoices({ clock, log });
  let late = 0;
  const slow = {
    ...clock,
    monotonic: () => clock.monotonic() + (late += 30),
    after: (ms: number, fn: () => void) => clock.after(ms === 0 ? 5 : ms, fn),
  };

  /** Whose category lists were read. */
  const read: string[] = [];
  const questions: Question[] = [];
  const asking = { now: new Map<number, number>(), most: 0 };
  async function titles(
    indexId: IndexId,
    request: TitlesRequest,
    signal?: AbortSignal,
  ): Promise<TitlesPage> {
    const n = Number(indexId);
    const account = at(n);
    const question: Question = { at: time.time(), n, request, isAborted: false };
    questions.push(question);
    const atOnce = (asking.now.get(n) ?? 0) + 1;
    asking.now.set(n, atOnce);
    asking.most = Math.max(asking.most, atOnce);
    let isOver = false;
    const aborted = new Promise<never>((_, reject) => {
      signal?.addEventListener('abort', () => {
        question.isAborted = !isOver;
        reject(fail('COMPANION_UNAVAILABLE', 'search'));
      });
    });
    const { titles: failure } = account.failures;
    try {
      await Promise.race([wait(account.ms.titles), aborted]);
    } finally {
      isOver = true;
      asking.now.set(n, (asking.now.get(n) ?? 1) - 1);
    }
    if (failure !== undefined) throw failure;
    const builtAt = companion.files.get(indexId);
    if (builtAt === undefined || companion.withoutFilters.has(indexId)) {
      throw fail('COMPANION_UNAVAILABLE', 'search', { httpStatus: 404 });
    }
    const found = account.titles
      .filter(({ kind, categoryIds, adult }) => {
        const isLeftOut = categoryIds.every((one) => request.excludeCategoryIds.includes(one));
        const isWanted = !isLeftOut && (adult !== true || request.includeAdultItems);
        return kind === request.kind && (isWanted || account.isDeaf);
      })
      .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
    const items = found.slice(request.offset, request.offset + request.limit).map((item) => ({
      ...item,
      langTags: account.categories
        .filter((one) => one.kind === item.kind && item.categoryIds.includes(one.id))
        .flatMap((one): readonly LangTag[] => one.langTags),
    }));
    return { items, total: found.length, builtAt };
  }

  const setting = { value: writable<SmartCategories>({ own: [], hidden: [] }) };
  const service = createSmartTitles({
    setting,
    household: writable<PresetHousehold>({ audio: ['fr', 'ar', 'en'], shown: ['fr', 'ar', 'en'] }),
    accounts: t.accounts,
    account: t.account,
    view: { together, takingPart },
    languages,
    catalogues: {
      of: (one) =>
        ({
          async categories(kind: CatalogueKind) {
            const account = accounts.get(one) ?? new FakeAccount();
            read.push(nameOf(one));
            await wait(account.ms.lists);
            if (account.failures.lists !== undefined) throw account.failures.lists;
            const data = account.categories.filter((category) => category.kind === kind);
            return { data, fetchedAt: NOW, stale: false, origin: 'cache' };
          },
        }) as unknown as CatalogueRepository,
    },
    turns: createAccountTurns(t.accounts, clock),
    indexes: t.indexes,
    capabilities: t.capabilities,
    titles,
    clock: o.isSlow === true ? slow : clock,
    log,
    ...(o.pages === undefined ? {} : { pages: o.pages }),
  });

  return {
    ...t,
    service,
    setting,
    run: (ms: number) => time.run(ms),
    at,
    isAll,
    questions,
    read,
    asking,
    choices: (n: number) => languages.of(t.account(id(n))?.libraryKey as LibraryKey),
    /** The index of account `n` is a file of format 1. */
    lacksFilters(n: number): void {
      companion.withoutFilters.add(indexOf(n));
    },
    /** What was asked since the last time: `1 0`, the account and where its page starts. */
    asked: (): string[] =>
      questions.splice(0).map(({ n, request }) => `${String(n)} ${String(request.offset)}`),
  };
}

/** The cards as `Tern 1 2`: a title, then the accounts of its copies. `loading` and the others alone. */
export function drawn({ state }: SmartVisit): string[] {
  const now = state.get();
  return now.s === 'ready' ? shown(now.cards) : [now.s];
}
/** Without the cards: how many, how many wait, and what comes after them. */
export function countOf({ state }: SmartVisit): string {
  const now = state.get();
  if (now.s !== 'ready') return now.s;
  return `${String(now.cards.length)} ${String(now.waiting)} ${now.end}`;
}
