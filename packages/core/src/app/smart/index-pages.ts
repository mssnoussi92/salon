// The pages of one index for an entry of the rail by language and by year (US-74; ADR-0024 §1.3, §6.1),
// and for an actor's page (US-75; §9.2): each title once, and a number that puts it in order beside other
// accounts' titles, also when the home server has written the index again between two pages
// (`TitlesPage.builtAt`, `filledAt`).
//
// - **Another writing:** it is asked again from the start, as far as it had come. What it gave already is
//   passed over by its ID, and what is new there goes to the very end: no card that is drawn moves.
// - In an order of its own (`TitlesRequest.order`): by the scores, which stay in the list that puts the
//   pages in order. None is larger than the one before it, whatever two writings say.
import { fail } from '../../domain/index.ts';
import type { TitlesPage } from '../../ports/index.ts';
import { addedAt } from './merge.ts';

type IndexItem = TitlesPage['items'][number];

export interface PageInOrder {
  readonly items: readonly { readonly item: IndexItem; readonly value: number }[];
  /** How many the index gave: the next page starts after them. */
  readonly given: number;
  readonly total: number;
}

export type AsksPage = (offset: number, limit: number) => Promise<TitlesPage>;

/** After every title of every account. */
const LAST = -1;
/** An index that is written again and again is asked another time. */
const MOST_WRITINGS = 3;

const writingOf = ({ builtAt, filledAt = 0 }: TitlesPage): string =>
  `${String(builtAt)} ${String(filledAt)}`;

/** `byScore`: the question has an `order`. Else by the day each title was added. */
export function createIndexPages(byScore: boolean) {
  let writing: string | undefined;
  const seen = new Set<string>();
  /** What another writing has among the titles that were passed already. */
  let strays: readonly IndexItem[] = [];
  let lowest = Infinity;

  const newIn = (items: readonly IndexItem[]): readonly IndexItem[] =>
    items.filter(({ id }) => !seen.has(id));

  /** The first `end` titles of the writing `now`; null: it was written again meanwhile. */
  async function readAgain(
    end: number,
    limit: number,
    now: string,
    ask: AsksPage,
  ): Promise<readonly IndexItem[] | null> {
    const found: IndexItem[] = [];
    while (found.length < end) {
      const page = await ask(found.length, Math.min(limit, end - found.length));
      if (writingOf(page) !== now) return null;
      if (page.items.length === 0) break;
      found.push(...page.items);
    }
    return found;
  }

  return {
    /** Rejects as `ask` does; what was given before stays. */
    async next(offset: number, limit: number, ask: AsksPage): Promise<PageInOrder> {
      let page = await ask(offset, limit);
      if (offset === 0) {
        writing = undefined;
        seen.clear();
        strays = [];
        lowest = Infinity;
      }
      for (let tries = 1; writing !== undefined && writingOf(page) !== writing; tries += 1) {
        if (tries > MOST_WRITINGS) throw fail('COMPANION_UNAVAILABLE', 'search');
        const now = writingOf(page);
        const found = await readAgain(offset, limit, now, ask);
        if (found === null) page = await ask(offset, limit);
        else {
          const others = newIn(found);
          strays = [...strays, ...others];
          for (const { id } of others) seen.add(id);
          writing = now;
        }
      }
      writing = writingOf(page);
      const { scores, total } = page;
      const items = page.items.flatMap((item, at) => {
        if (seen.has(item.id)) return [];
        seen.add(item.id);
        lowest = Math.min(lowest, byScore ? (scores?.[at] ?? 0) : addedAt(item));
        return [{ item, value: lowest }];
      });
      const given = page.items.length;
      if (given > 0 && offset + given < total) return { items, given, total };
      const last = strays.map((item) => ({ item, value: LAST }));
      strays = [];
      return { items: [...items, ...last], given, total };
    },
  };
}
