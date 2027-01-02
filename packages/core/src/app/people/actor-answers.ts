// What each account's index answers about one person (US-75; ADR-0024 §9.2, §9.3): its films and its
// series with them, the newest first, without what the household hides and without adult titles; and, when
// it has given none, why. ../smart/smart-list.ts asks and joins. Main thread.
//
// - **503 is the film database's**, so it is about the person: what is on its way is taken back, and nobody
//   else is asked. So is a 400: the home server never gave that ID.
// - **Who can't tell** isn't asked again in this opening: its index isn't sorted yet, or it is gone.
// - Logs carry a code: whom it is about never, nor whose index it was.
import { toAppError, type Account, type AccountId, type PersonId } from '../../domain/index.ts';
import { accountItemOf } from '../search/found.ts';
import type { IndexRef } from '../search/types.ts';
import { createAccountLibrary } from '../smart/account-library.ts';
import { isSameIndex, type AskedAccount } from '../smart/account-titles.ts';
import { createIndexPages } from '../smart/index-pages.ts';
import type { TitleKind } from '../sources/types.ts';
import { refusalOf, type Asking } from './asking.ts';
import type { PeopleDeps } from './types.ts';

/** What an account says of one of the rows. */
export type Standing =
  | 'asking'
  /** It has given what it has, or the first part of it. */
  | 'told'
  /** It can't tell yet, and will. */
  | 'sorting'
  /** It can't tell. */
  | 'untold'
  | 'home-server-silent'
  /** What it hides couldn't be read. */
  | 'accounts'
  | 'film-database-silent';

export type EndsAll = 'film-database-silent' | 'unknown';

export interface ActorAnswers {
  /** An opening: who couldn't tell, or was asked no more, may be asked again. */
  begin(): void;
  of(kind: TitleKind, account: Account): AskedAccount;
  /** The index that can be asked; null: none that can tell in this opening. */
  refOf(id: AccountId): IndexRef | null;
  standingOf(kind: TitleKind, id: AccountId): Standing;
}

/** `work` under a signal that either of the two aborts. */
async function underBoth<T>(
  [one, other]: readonly [AbortSignal, AbortSignal],
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const stop = new AbortController();
  const abort = (): void => {
    stop.abort();
  };
  if (one.aborted || other.aborted) abort();
  for (const signal of [one, other]) signal.addEventListener('abort', abort);
  try {
    return await work(stop.signal);
  } finally {
    for (const signal of [one, other]) signal.removeEventListener('abort', abort);
  }
}

/** `onEnd`: nobody can say anything more about them in this opening. */
export function createActorAnswers(
  person: PersonId,
  deps: Pick<PeopleDeps, 'languages' | 'catalogues' | 'turns' | 'indexes' | 'index' | 'log'> & {
    readonly asking: Asking;
  },
  onEnd: (why: EndsAll) => void,
): ActorAnswers {
  const { languages, indexes, asking, log } = deps;
  const said: Readonly<Record<TitleKind, Map<AccountId, Standing>>> = {
    movie: new Map(),
    series: new Map(),
  };
  /** The index of each account that couldn't tell. */
  const lacking = new Map<
    AccountId,
    { readonly ref: IndexRef; readonly why: 'unsorted' | 'gone' }
  >();
  let round = new AbortController();
  let hasEnded = false;

  function lackOf(id: AccountId, ref: IndexRef | null): 'unsorted' | 'gone' | null {
    if (ref === null) return 'gone';
    const lack = lacking.get(id);
    return lack !== undefined && isSameIndex(lack.ref, ref) ? lack.why : null;
  }
  function refOf(id: AccountId): IndexRef | null {
    const ref = indexes.refOf(id);
    return hasEnded || lackOf(id, ref) !== null ? null : ref;
  }

  /** Passes a refusal on, once the others are taken back when it is about the person. */
  function refused(caught: unknown): never {
    const why = refusalOf(caught);
    if (!hasEnded && (why === 'film-database-silent' || why === 'unknown')) {
      hasEnded = true;
      log.info('people: nobody can say who plays', { code: toAppError(caught, 'search').code });
      round.abort();
      onEnd(why);
    }
    throw caught;
  }

  return {
    begin() {
      round = new AbortController();
      hasEnded = false;
      lacking.clear();
      for (const one of [said.movie, said.series]) {
        for (const [id, standing] of one) if (standing !== 'told') one.delete(id);
      }
    },

    refOf,

    standingOf(kind, id) {
      const known = said[kind].get(id);
      if (known !== undefined) return known;
      const lack = lackOf(id, indexes.refOf(id));
      if (lack === 'unsorted' || (lack === 'gone' && indexes.canBeMade(id))) return 'sorting';
      if (lack === 'gone') return 'untold';
      return hasEnded ? 'film-database-silent' : 'asking';
    },

    of(kind, account) {
      const { id, libraryKey } = account;
      // It is read from the start: what it told at the last opening may have been a part of it.
      said[kind].delete(id);
      const library = createAccountLibrary(deps, account, kind);
      const pages = createIndexPages(true);

      const stillShown: AskedAccount['stillShown'] = (copies) =>
        // While its choices are being read nobody knows.
        languages.of(libraryKey).state.get().loaded
          ? library.stillShown(copies).filter(({ item }) => item.adult !== true)
          : [];

      async function pageOf(
        ref: IndexRef,
        offset: number,
        limit: number,
        signal: AbortSignal,
      ): ReturnType<AskedAccount['page']> {
        const { categories, from } = await library.read(signal).catch((caught: unknown) => {
          if (!signal.aborted) said[kind].set(id, 'accounts');
          throw caught;
        });
        const visible = new Set(library.choices().visibleCategories(kind, categories));
        const isOut = (categoryId: string): boolean => from.adultCategoryIds.has(categoryId);
        const request = {
          ...{ kind, where: { person }, order: 'year' as const },
          excludeCategoryIds: categories
            .filter((one) => !visible.has(one) || isOut(one.id))
            .map((one) => one.id),
          includeAdultItems: false,
        };
        let canTell = true;
        const { items, given, total } = await pages.next(offset, limit, async (at, count) => {
          const asks = { ...request, offset: at, limit: count };
          // A refusal that ends it all does so before the next question's turn.
          const page = await asking.inTurn(
            () => deps.index.titles(ref.indexId, asks, signal).catch(refused),
            signal,
          );
          canTell &&= page.isSorted !== false;
          return page;
        });
        if (!canTell) {
          lacking.set(id, { ref, why: 'unsorted' });
          return null;
        }
        const values = new Map(items.map(({ item, value }) => [accountItemOf(from, item), value]));
        const copies = stillShown([...values.keys()]);
        return { copies, values: copies.map((copy) => values.get(copy) ?? 0), given, total };
      }

      return {
        stillShown,
        async page(offset, limit, signal) {
          const ref = refOf(id);
          // "Told" of its first part is over, when it can't tell the rest.
          if (ref === null || offset === 0) said[kind].delete(id);
          if (ref === null) return null;
          try {
            const page = await underBoth([signal, round.signal], (either) =>
              pageOf(ref, offset, limit, either),
            );
            // "Told" of the first part only, of one that can't tell any more.
            if (page === null) said[kind].delete(id);
            else said[kind].set(id, 'told');
            return page;
          } catch (caught) {
            if (signal.aborted || said[kind].get(id) === 'accounts') throw caught;
            said[kind].delete(id);
            if (hasEnded) return null;
            const { code } = toAppError(caught, 'search');
            log.info('people: an account couldn’t say', { code });
            if (refusalOf(caught) !== 'gone') {
              said[kind].set(id, 'home-server-silent');
              throw caught;
            }
            lacking.set(id, { ref, why: 'gone' });
            return null;
          }
        },
      };
    },
  };
}
