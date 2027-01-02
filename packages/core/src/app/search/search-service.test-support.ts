// The search's service over accounts the test drives (CORE-16), imported by tests only: each has its
// category lists, its opened categories and its index, and each answers after its own time on a fake
// clock. The matcher and the visibility rules are the real ones. Placeholders and invented titles only
// (AGENTS.md rule 2).
import { NOW, RecordingLogger } from '../../data/catalogue.test-support.ts';
import type { CatalogueRepository } from '../../data/index.ts';
import {
  fail,
  parseIndexId,
  type AccountId,
  type AppFailure,
  type AccountStatus,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type LangTag,
  type LibraryKey,
} from '../../domain/index.ts';
import {
  derived,
  writable,
  type Clock,
  type Logger,
  type SearchHit,
  type SearchRequest,
  type SearchResults,
} from '../../ports/index.ts';
import { createSearchEngine, searchRowOf } from '../../search/index.ts';
import { createContentLanguageService } from '../languages/content-language-service.ts';
import type { ContentLanguageService } from '../languages/types.ts';
import { adultCategoryRule } from '../library/snapshot.ts';
import { createFakeClock } from '../playback/testing/fake-clock.ts';
import { fakeSession, nameOf, type Saved } from '../sources/accounts-view.test-support.ts';
import { areTogether, takingPartOf } from '../sources/taking-part.ts';
import { createAccountTurns } from '../sources/turns.ts';
import { createSearchService } from './search-service.ts';
import type { BuildPhase, BuildPlan, IndexRef, SearchCard, SearchLimits } from './types.ts';

export const SECOND = 1_000;

/** An item of a category, `7` unless it says another. */
export const title = (
  kind: CatalogueKind,
  id: string,
  name: string,
  more: Partial<ItemSummary> = {},
): ItemSummary => ({ kind, id, name, title: name, categoryIds: ['7'], ...more });

export const categoryOf = (
  kind: CatalogueKind,
  id: string,
  name = `Category ${id}`,
  langTags: readonly LangTag[] = [],
): Category => ({ kind, id, name, order: 0, adult: false, langTags });

/** One account, as its provider, its cache and the companion know it. */
class FakeAccount {
  titles: ItemSummary[] = [];
  categories: Category[] = (['live', 'movie', 'series'] as const).map((kind) =>
    categoryOf(kind, '7'),
  );
  /** The categories opened on this device. */
  opened: string[] = ['7'];
  /** How long each takes. */
  readonly ms = { lists: 5, device: 30, index: 20 };
  /** What each rejects with. */
  readonly failures: Partial<Record<'lists' | CatalogueKind | 'device' | 'index', AppFailure>> = {};
}

type Way = 'index' | 'device';

interface Question {
  readonly at: number;
  /** `index 1 quill`: which way, which account, what text. */
  readonly what: string;
  readonly request: SearchRequest;
  isAborted: boolean;
}

export const id = (n: number): AccountId => fakeSession().id(n);
const indexOf = (n: number): IndexRef['indexId'] =>
  parseIndexId(String(n).padStart(32, '0')) as IndexRef['indexId'];

/** Each library's choices, read by the real rule: nothing is stored. */
export function openLibraryChoices({
  clock,
  log,
}: {
  readonly clock: Clock;
  readonly log: Logger;
}) {
  const choices = new Map<LibraryKey, ContentLanguageService>();
  const changed = new Set<() => void>();
  return {
    of(libraryKey: LibraryKey): ContentLanguageService {
      const made = choices.get(libraryKey);
      if (made !== undefined) return made;
      const service = createContentLanguageService({
        active: writable({ libraryKey }),
        catalogue: { categories: () => Promise.reject(fail('UNKNOWN', 'load-categories')) },
        clock,
        log,
        isAdult: adultCategoryRule(),
      });
      service.state.subscribe(() => {
        for (const run of changed) run();
      });
      choices.set(libraryKey, service);
      return service;
    },
    onChanged(listener: () => void) {
      changed.add(listener);
      return () => void changed.delete(listener);
    },
  };
}

interface Options {
  /** In the saved order; the first is in use. Default: 1, 2 and 3. */
  readonly accounts?: readonly Saved[];
  /** Whose index is there. Default: every one's. */
  readonly indexed?: readonly number[];
  readonly isAvailable?: boolean;
  readonly limits?: Partial<SearchLimits>;
}

export function setupSearch(o: Options = {}) {
  const time = createFakeClock(NOW);
  const { clock } = time;
  const log = new RecordingLogger();
  const session = fakeSession();
  const saved = o.accounts ?? [{ n: 1 }, { n: 2 }, { n: 3 }];
  session.save(saved);
  const accounts = new Map(saved.map(({ n }) => [id(n), new FakeAccount()]));
  const at = (n: number): FakeAccount => accounts.get(id(n)) as FakeAccount;
  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      clock.after(ms, resolve);
    });

  // --- The accounts together ---
  const isAll = writable(true);
  const isGrouped = writable(true);
  const takingPart = derived([session.accounts], ([views]) => takingPartOf(views));
  const together = derived(
    [isAll, takingPart, session.accounts],
    ([all, ids, views]) => all && areTogether(views, ids),
  );
  const live = {
    enabled: derived(
      [together, takingPart, isGrouped],
      ([are, ids, on]) => are && (on || ids.length === 1),
    ),
  };

  const languages = openLibraryChoices({ clock, log });

  // --- The companion's indexes, as `AccountIndexes` tells them ---
  const available = writable(o.isAvailable ?? true);
  const plan = writable<BuildPlan>([]);
  const refs = new Map<AccountId, IndexRef>();
  /** What the service asked of them: `follow 1 2 3`, `leave`, `gone 1`. */
  const told: string[] = [];
  const refOf = (n: number): IndexRef => ({ indexId: indexOf(n), builtAt: NOW });
  for (const n of o.indexed ?? saved.map((one) => one.n)) refs.set(id(n), refOf(n));
  const setPhase = (n: number, phase: BuildPhase): void => {
    plan.update((all) => all.map((one) => (one.accountId === id(n) ? { ...one, phase } : one)));
  };
  const indexes = {
    available,
    plan,
    refOf: (one: AccountId) => refs.get(one) ?? null,
    canBeMade: () => true,
    follow(ids: readonly AccountId[]) {
      told.push(['follow', ...ids.map(nameOf)].join(' '));
      plan.set(
        ids.map((accountId) => ({
          accountId,
          phase: refs.has(accountId)
            ? ({ at: 'rest' } as const)
            : ({ at: 'waiting', from: clock.now() } as const),
          askedAgain: false,
        })),
      );
    },
    leave() {
      told.push('leave');
      plan.set([]);
    },
    gone(one: AccountId) {
      told.push(`gone ${nameOf(one)}`);
      refs.delete(one);
      setPhase(Number(nameOf(one)), { at: 'waiting', from: clock.now() });
    },
    look: () => Promise.resolve(new Set<AccountId>()),
    dispose: () => undefined,
  };

  // --- The two that answer ---
  const questions: Question[] = [];
  /** Those that only have an index opened. */
  const ahead: Question[] = [];
  let atOnce = 0;
  const most = { atOnce: 0 };
  async function answer(
    way: Way,
    n: number,
    request: SearchRequest,
    signal: AbortSignal | undefined,
  ): Promise<SearchResults> {
    const account = at(n);
    const question = { at: time.time(), what: `${way} ${String(n)} ${request.q}`.trim() };
    const kept: Question = { ...question, request, isAborted: false };
    (way === 'index' && request.q === '' ? ahead : questions).push(kept);
    // As the real ones: an aborted question rejects at once, and the companion's says no more.
    const aborted = new Promise<never>((_, reject) => {
      signal?.addEventListener('abort', () => {
        kept.isAborted = true;
        reject(fail(way === 'index' ? 'COMPANION_UNAVAILABLE' : 'UNKNOWN', 'search'));
      });
    });
    if (way === 'index') most.atOnce = Math.max(most.atOnce, (atOnce += 1));
    try {
      const failure = account.failures[way];
      await Promise.race([wait(account.ms[way]), aborted]);
      if (failure !== undefined) throw failure;
    } finally {
      if (way === 'index') atOnce -= 1;
    }
    const items = account.titles.filter(
      ({ categoryIds }) =>
        way === 'index' || categoryIds.some((one) => account.opened.includes(one)),
    );
    const search = createSearchEngine(
      items.map((item) => searchRowOf(item.kind as CatalogueKind, item)),
    );
    const groups: Partial<Record<CatalogueKind, readonly SearchHit[]>> = {};
    for (const [kind, matches] of Object.entries(search(request))) {
      groups[kind as CatalogueKind] = matches.map(({ at: place, rank }) => ({
        ...(items[place] as ItemSummary),
        langTags: account.categories
          .filter((one) => one.kind === kind && items[place]?.categoryIds.includes(one.id))
          .flatMap((one) => one.langTags),
        rank,
      }));
    }
    return { scope: way === 'index' ? 'full' : 'cached-only', groups };
  }

  /** Whose category lists were read, a kind at a time: `movie 2`. */
  const read: string[] = [];
  const holds = { now: 0 };
  const service = createSearchService({
    accounts: session.accounts,
    account: (one) => session.records.get(one),
    view: { together, takingPart },
    live,
    languages,
    catalogues: {
      of: (one) =>
        ({
          async categories(kind: CatalogueKind) {
            const account = accounts.get(one) as FakeAccount;
            read.push(`${kind} ${nameOf(one)}`);
            const failure = account.failures[kind] ?? account.failures.lists;
            const data = account.categories.filter((category) => category.kind === kind);
            await wait(account.ms.lists);
            if (failure !== undefined) throw failure;
            return { data, fetchedAt: NOW, stale: false, origin: 'cache' };
          },
        }) as unknown as CatalogueRepository,
    },
    indexes,
    index: { search: (index, request, signal) => answer('index', Number(index), request, signal) },
    pool: {
      hold: (accountId, purpose) => {
        holds.now += 1;
        return Promise.resolve({
          ...{ accountId, purpose, ended: new AbortController().signal },
          capabilities: {} as never,
          release: () => {
            holds.now -= 1;
          },
        });
      },
    },
    data: {
      catalogue: (one) =>
        ({
          searchCached: (request: SearchRequest, more?: { readonly signal?: AbortSignal }) =>
            answer('device', Number(nameOf(one)), request, more?.signal),
        }) as unknown as CatalogueRepository,
    },
    turns: createAccountTurns(session.accounts, clock),
    clock,
    log,
    ...(o.limits === undefined ? {} : { limits: o.limits }),
  });

  return {
    service,
    time,
    run: (ms: number) => time.run(ms),
    log,
    at,
    session,
    isAll,
    isGrouped,
    languages,
    available,
    plan,
    told,
    questions,
    ahead,
    read,
    holds,
    most,
    setPhase,
    choices: (n: number) => languages.of(session.records.get(id(n))?.libraryKey as LibraryKey),
    status: (n: number, status: AccountStatus) => {
      session.answer(n, status);
    },
    /** Its build has ended well. */
    built(n: number) {
      refs.set(id(n), refOf(n));
      setPhase(n, { at: 'rest' });
    },
    /** The question how its build goes was answered 404: its index is gone, and asked for again. */
    lost(n: number) {
      refs.delete(id(n));
      setPhase(n, { at: 'waiting', from: clock.now() });
    },
    /** What was asked since the last time, without what only prepares. */
    asked(): string[] {
      const some = questions.splice(0).map(({ what }) => what);
      return some.filter((what) => what.split(' ').length > 2);
    },
  };
}

/** Cards as `Quill 1 2`: the title, then the accounts of its sources. */
export const shown = (cards: readonly SearchCard[]): string[] =>
  cards.map(({ sources }) =>
    [sources[0].item.title, ...sources.map(({ accountId }) => nameOf(accountId))].join(' '),
  );
