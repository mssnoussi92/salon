// The accounts' pages as one list (US-64; DESIGN.md §5). Placeholders only: invented titles.
import { describe, expect, it } from 'vitest';
import { A, B, C, copy, namesOf } from '../sources/cards/cards.test-support.ts';
import { keyCopies } from '../sources/cards/join.ts';
import { placeCards } from '../sources/cards/place.ts';
import type { AccountItem } from '../sources/types.ts';
import { mergePages, NEWEST_FIRST, type AccountPages } from './merge.ts';

const pages = (
  accountId: AccountPages['accountId'],
  copies: readonly AccountItem[],
  hasMore = false,
): AccountPages => ({
  accountId,
  copies: keyCopies(copies),
  hasMore,
});
/** A film of account `n`, added on day `day`. */
const film = (n: number, name: string, day?: number): AccountItem =>
  copy(n, name, day === undefined ? {} : { addedAt: day * 86_400_000 });

describe('mergePages', () => {
  it('puts the newest first, whichever account has it, and one without a date last', () => {
    const { cards, awaited } = mergePages(
      [
        pages(A, [
          film(1, 'Larkhollow (2025)', 9),
          film(1, 'Harrowmere (2024)', 3),
          film(1, 'Undated (2020)'),
        ]),
        pages(B, [film(2, 'Tern Island (2026)', 11), film(2, 'Saltmarsh (2023)', 5)]),
      ],
      50,
    );
    expect(namesOf(cards)).toEqual([
      ['Tern Island (2026)'],
      ['Larkhollow (2025)'],
      ['Saltmarsh (2023)'],
      ['Harrowmere (2024)'],
      ['Undated (2020)'],
    ]);
    expect(awaited).toEqual([]);
  });

  it('gives two added at the same time in the order of the accounts, then as each has them', () => {
    const { cards } = mergePages(
      [pages(A, [film(1, 'One', 4), film(1, 'Two', 4)]), pages(B, [film(2, 'Three', 4)])],
      50,
    );
    expect(namesOf(cards)).toEqual([['One'], ['Two'], ['Three']]);
  });

  it('is one card for one film, where its newest copy stands, and shows that copy', () => {
    const { cards } = mergePages(
      [
        pages(A, [film(1, 'Saltmarsh (2023)', 8), film(1, 'Larkhollow (2025)', 2)]),
        pages(B, [film(2, 'FR - Larkhollow (2025) 4K', 9)]),
      ],
      50,
    );
    expect(namesOf(cards)).toEqual([
      ['FR - Larkhollow (2025) 4K', 'Larkhollow (2025)'],
      ['Saltmarsh (2023)'],
    ]);
  });

  it('stops where an account has more to give: the next card could be its own', () => {
    const { cards, awaited } = mergePages(
      [
        pages(A, [film(1, 'One', 9), film(1, 'Two', 7)], true),
        pages(B, [film(2, 'Three', 8), film(2, 'Four', 6), film(2, 'Five', 5)]),
      ],
      50,
    );
    expect(namesOf(cards)).toEqual([['One'], ['Three'], ['Two']]);
    expect(awaited).toEqual([A]);
  });

  it('waits for an account that hasn’t answered, and not for one left out', () => {
    const answered = pages(B, [film(2, 'One', 9)]);
    expect(mergePages([pages(A, [], true), answered, pages(C, [], true)], 50)).toEqual({
      cards: [],
      awaited: [A, C],
    });
    expect(mergePages([answered], 50).cards).toHaveLength(1);
  });

  it('asks for nothing when there are enough', () => {
    const { cards, awaited } = mergePages(
      [pages(A, [film(1, 'One', 9), film(1, 'Two', 7), film(1, 'Three', 6)], true)],
      2,
    );
    expect(namesOf(cards)).toEqual([['One'], ['Two']]);
    expect(awaited).toEqual([]);
  });

  it('takes a title that comes a second time once: the index was built again between two pages', () => {
    const twice = film(1, 'One', 9);
    const { cards } = mergePages(
      [pages(A, [twice, film(1, 'Two', 7), twice, film(1, 'Three', 6)])],
      50,
    );
    expect(namesOf(cards)).toEqual([['One'], ['Two'], ['Three']]);
  });

  it('never joins two without a year: nobody has seen the whole lists', () => {
    const { cards } = mergePages(
      [pages(A, [film(1, 'Larkhollow', 9)]), pages(B, [film(2, 'Larkhollow', 8)])],
      50,
    );
    expect(cards).toHaveLength(2);
  });

  it('never changes what is there: with each page, cards come after and copies are added', () => {
    // 3 accounts of 60 films out of 80, a third of them in each two; pages of 7, one after another.
    const listOf = (n: number): AccountItem[] =>
      Array.from({ length: 60 }, (_, at) => (at * 7 + n * 13) % 80)
        .map((title) => film(n, `Film ${String(title)} (2020)`, ((title * 31 + n * 5) % 90) + 1))
        .sort((a, b) => (b.item.addedAt ?? 0) - (a.item.addedAt ?? 0));
    const lists = [listOf(1), listOf(2), listOf(3)] as const;
    const loaded = [0, 0, 0];
    const ids = [A, B, C];
    const now = () =>
      mergePages(
        lists.map((list, at) => {
          const end = loaded[at] as number;
          return pages(ids[at] as AccountPages['accountId'], list.slice(0, end), end < list.length);
        }),
        500,
      );
    let before = now();
    for (let turns = 0; before.awaited.length > 0; turns += 1) {
      expect(turns).toBeLessThan(100);
      for (const id of before.awaited) (loaded[ids.indexOf(id)] as number) += 7;
      const after = now();
      expect(after.cards.slice(0, before.cards.length).map(({ key }) => key)).toEqual(
        before.cards.map(({ key }) => key),
      );
      before.cards.forEach(({ sources }, at) => {
        expect(after.cards[at]?.sources.slice(0, sources.length)).toEqual(sources);
      });
      before = after;
    }
    const titles = new Set(lists.flat().map(({ item }) => item.title));
    expect(before.cards).toHaveLength(titles.size);
  });
});

describe('an account that comes late, with placeCards', () => {
  const shown = mergePages(
    [pages(A, [film(1, 'One', 9), film(1, 'Two', 7), film(1, 'Three', 2)])],
    50,
  );
  const late = pages(B, [film(2, 'Newer', 10), film(2, 'Four', 5)]);

  it('moves no card held: what belongs above waits', () => {
    const found = mergePages(
      [
        pages(
          A,
          shown.cards.map(({ sources }) => sources[0]),
        ),
        late,
      ],
      50,
    );
    const { cards, waiting } = placeCards(shown.cards, found.cards, 2, NEWEST_FIRST);
    expect(namesOf(cards)).toEqual([['One'], ['Two'], ['Four'], ['Three']]);
    expect(waiting).toBe(1);
    expect(namesOf(placeCards(cards, found.cards, 0, NEWEST_FIRST).cards)[0]).toEqual(['Newer']);
  });

  it('has every card shown only once its pages reach the last one', () => {
    const own = pages(
      A,
      shown.cards.map(({ sources }) => sources[0]),
    );
    const first = pages(B, [film(2, 'Newer', 10), film(2, 'Eight', 8)], true);
    expect(mergePages([own, first], 50).cards).toHaveLength(3);
    const both = { ...first, copies: [...first.copies, ...keyCopies([film(2, 'Last', 1)])] };
    const keys = new Set(mergePages([own, both], 50).cards.map(({ key }) => key));
    expect(shown.cards.every(({ key }) => keys.has(key))).toBe(true);
  });
});
