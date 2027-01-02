// The accounts' pages as one list (US-64; DESIGN.md §5). Placeholders only: invented titles.
import { describe, expect, it } from 'vitest';
import { A, B, C, copy, namesOf } from '../sources/cards/cards.test-support.ts';
import { createCardJoin, keyCopies, type KeyedCopy } from '../sources/cards/join.ts';
import type { AccountItem } from '../sources/types.ts';
import {
  mergePages,
  mergeSteps,
  type AccountPages,
  type MergedCards,
  type MergeOptions,
} from './merge.ts';

const pages = (
  accountId: AccountPages['accountId'],
  copies: readonly AccountItem[],
  hasMore = false,
): AccountPages => ({
  accountId,
  copies: keyCopies(copies),
  hasMore,
});
const merge = (
  accounts: readonly AccountPages[],
  options: Partial<MergeOptions> = {},
): MergedCards => mergePages(accounts, { together: true, wanted: 50, maxCards: 500, ...options });
/** A film of account `n`, added on day `day`. */
const film = (n: number, name: string, day?: number): AccountItem =>
  copy(n, name, day === undefined ? {} : { addedAt: day * 86_400_000 });

describe('mergePages', () => {
  it('puts the newest first, whichever account has it, and one without a date last', () => {
    const { cards, awaited } = merge([
      pages(A, [
        film(1, 'Larkhollow (2025)', 9),
        film(1, 'Harrowmere (2024)', 3),
        film(1, 'Undated (2020)'),
      ]),
      pages(B, [film(2, 'Tern Island (2026)', 11), film(2, 'Saltmarsh (2023)', 5)]),
    ]);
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
    const { cards } = merge([
      pages(A, [film(1, 'One', 4), film(1, 'Two', 4)]),
      pages(B, [film(2, 'Three', 4)]),
    ]);
    expect(namesOf(cards)).toEqual([['One'], ['Two'], ['Three']]);
  });

  it('is one card for one film, where its newest copy stands, and shows that copy', () => {
    const { cards } = merge([
      pages(A, [film(1, 'Saltmarsh (2023)', 8), film(1, 'Larkhollow (2025)', 2)]),
      pages(B, [film(2, 'FR - Larkhollow (2025) 4K', 9)]),
    ]);
    expect(namesOf(cards)).toEqual([
      ['FR - Larkhollow (2025) 4K', 'Larkhollow (2025)'],
      ['Saltmarsh (2023)'],
    ]);
  });

  it('stops where an account has more to give: the next card could be its own', () => {
    const { cards, awaited } = merge([
      pages(A, [film(1, 'One', 9), film(1, 'Two', 7)], true),
      pages(B, [film(2, 'Three', 8), film(2, 'Four', 6), film(2, 'Five', 5)]),
    ]);
    expect(namesOf(cards)).toEqual([['One'], ['Three'], ['Two']]);
    expect(awaited).toEqual([A]);
  });

  it('waits for an account that hasn’t answered, and not for one left out', () => {
    const answered = pages(B, [film(2, 'One', 9)]);
    expect(merge([pages(A, [], true), answered, pages(C, [], true)])).toEqual({
      cards: [],
      above: [],
      waiting: 0,
      awaited: [A, C],
    });
    expect(merge([answered]).cards).toHaveLength(1);
  });

  it('asks for nothing when there are enough', () => {
    const { cards, awaited } = merge(
      [pages(A, [film(1, 'One', 9), film(1, 'Two', 7), film(1, 'Three', 6)], true)],
      { wanted: 2 },
    );
    expect(namesOf(cards)).toEqual([['One'], ['Two']]);
    expect(awaited).toEqual([]);
  });

  it('takes a title that comes a second time once: the index was built again between two pages', () => {
    const twice = film(1, 'One', 9);
    const { cards } = merge([pages(A, [twice, film(1, 'Two', 7), twice, film(1, 'Three', 6)])]);
    expect(namesOf(cards)).toEqual([['One'], ['Two'], ['Three']]);
  });

  it('never joins two without a year: nobody has seen the whole lists', () => {
    const { cards } = merge([
      pages(A, [film(1, 'Larkhollow', 9)]),
      pages(B, [film(2, 'Larkhollow', 8)]),
    ]);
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
      merge(
        lists.map((list, at) => {
          const end = loaded[at] as number;
          return pages(ids[at] as AccountPages['accountId'], list.slice(0, end), end < list.length);
        }),
        { wanted: 500 },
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

describe('one account alone (US-71 AC12)', () => {
  const list = [
    film(1, 'Larkhollow (2025) HD', 9),
    film(1, 'Saltmarsh (2023)', 8),
    film(1, 'Larkhollow (2025) 4K', 7),
  ];

  it('joins nothing: HD and 4K are two cards, where two accounts together have one', () => {
    expect(namesOf(merge([pages(A, list)], { together: false }).cards)).toEqual([
      ['Larkhollow (2025) HD'],
      ['Saltmarsh (2023)'],
      ['Larkhollow (2025) 4K'],
    ]);
    expect(namesOf(merge([pages(A, list), pages(B, [])]).cards)).toEqual([
      ['Larkhollow (2025) HD', 'Larkhollow (2025) 4K'],
      ['Saltmarsh (2023)'],
    ]);
  });

  it('has each title once and a key of its own for each, what is held too', () => {
    const [first] = list;
    const again = pages(A, [...list, first as AccountItem, film(1, 'Older (2020)', 1)]);
    const before = merge([pages(A, list)], { together: false }).cards;
    for (const held of [[], before.slice(0, 2)]) {
      const { cards } = merge([again], { together: false, held });
      expect(namesOf(cards)).toEqual([...namesOf(before), ['Older (2020)']]);
      expect(new Set(cards.map(({ key }) => key)).size).toBe(4);
    }
  });
});

describe('an account that comes late (DESIGN.md §6; AC5, US-71 AC3)', () => {
  /** `count` films of account `n`, one a day, the newest on day `newest`. */
  const films = (n: number, count: number, newest: number): AccountItem[] =>
    Array.from({ length: count }, (_, at) =>
      film(n, `Film ${String(n)}-${String(at)} (2020)`, newest - at),
    );

  it('changes no held card: its key and its picture stay, the newer copy goes behind', () => {
    const own = pages(A, [film(1, 'One (2020)', 9), film(1, 'Two (2020)', 7), film(1, 'Three', 5)]);
    const late = pages(B, [film(2, 'FR - Two (2020) 4K', 20), film(2, 'Four', 6)]);
    const held = merge([own]).cards.slice(0, 2);
    const { cards, waiting } = merge([own, late], { held });
    expect(namesOf(cards)).toEqual([
      ['One (2020)'],
      ['Two (2020)', 'FR - Two (2020) 4K'],
      ['Four'],
      ['Three'],
    ]);
    expect(cards.slice(0, 2).map(({ key }) => key)).toEqual(held.map(({ key }) => key));
    expect(waiting).toBe(0);
    // Nobody is among them any more: everything is in order, by the newest copies.
    expect(namesOf(merge([own, late]).cards)[0]).toEqual(['FR - Two (2020) 4K', 'Two (2020)']);
  });

  it('counts what belongs above, and gives it its place once nothing is held', () => {
    const own = pages(A, [film(1, 'One', 9), film(1, 'Two', 7), film(1, 'Three', 2)]);
    const late = pages(B, [film(2, 'Newer', 10), film(2, 'Eight', 8), film(2, 'Four', 5)]);
    const held = merge([own]).cards.slice(0, 2);
    const { cards, waiting } = merge([own, late], { held });
    expect(namesOf(cards)).toEqual([['One'], ['Two'], ['Four'], ['Three']]);
    expect(waiting).toBe(2);
    expect(namesOf(merge([own, late]).cards).slice(0, 3)).toEqual([['Newer'], ['One'], ['Eight']]);
  });

  it('takes no card away when it has more newer films than the grid holds', () => {
    const own = pages(A, films(1, 60, 100));
    const shown = merge([own], { wanted: 500 }).cards;
    // The whole of its list, then the first 500 of it: the most that is read.
    for (const late of [pages(B, films(2, 600, 1_000)), pages(B, films(2, 500, 1_000), true)]) {
      const { cards, waiting, awaited } = merge([own, late], {
        wanted: 500,
        held: shown.slice(0, 12),
      });
      expect(cards).toEqual(shown);
      expect(waiting).toBe(500);
      expect(awaited).toEqual([]);
      const settled = merge([own, late], { wanted: 500 }).cards;
      expect(settled).toHaveLength(500);
      expect(settled.every(({ sources: [{ accountId }] }) => accountId === B)).toBe(true);
    }
  });

  /** The films numbered `from` to `from + count - 1`, the same in each account, one a day. */
  const shared = (n: number, from: number, count: number, newest: number): AccountItem[] =>
    Array.from({ length: count }, (_, at) =>
      film(n, `Film ${String(from + at)} (2020)`, newest - at),
    );

  it.each([
    ['the same 60 films, dated by one later import', 0, 60],
    ['20 of them, on screen and below it', 5, 20],
    ['20 of them, all below the screen', 30, 20],
  ])('takes no card away from below the screen when it has %s', (_, from, count) => {
    const own = pages(A, shared(1, 0, 60, 100));
    const shown = merge([own], { wanted: 500 }).cards;
    const late = shared(2, from, count, 1_000);
    const both = [own, pages(B, [film(2, 'Its own (2021)', 2_000), ...late])];
    const { cards, waiting, awaited } = merge(both, { wanted: 500, held: shown.slice(0, 12) });
    // Each where it was, with the picture it had; the newer copy is behind it.
    expect(cards.map(({ key }) => key)).toEqual(shown.map(({ key }) => key));
    expect(cards.map(({ sources }) => sources)).toEqual(
      shown.map(({ sources }, at) => {
        const newer = late[at - from];
        return newer === undefined ? sources : [...sources, newer];
      }),
    );
    // Only the film that the grid didn't have waits.
    expect(waiting).toBe(1);
    expect(awaited).toEqual([]);

    const settled = merge(both, { wanted: 500 }).cards;
    expect(settled).toHaveLength(61);
    expect(settled.slice(0, count + 1).every((card) => card.sources[0].accountId === B)).toBe(true);
  });

  it('leaves the next card the next one when both have the same 2,000 films, and reads no more', () => {
    const lists = [shared(1, 0, 2_000, 3_000), shared(2, 0, 2_000, 9_000)] as const;
    const read = [100, 0];
    const now = (held: MergedCards['cards']) =>
      merge(
        [A, B].map((id, at) => pages(id, (lists[at] ?? []).slice(0, read[at]), true)),
        { wanted: 52, held },
      );
    const held = merge([pages(A, lists[0].slice(0, 100), true)]).cards.slice(0, 12);
    let merged = now(held);
    while (merged.awaited.length > 0) {
      for (const id of merged.awaited) (read[id === A ? 0 : 1] as number) += 100;
      expect(read[1]).toBeLessThanOrEqual(500);
      merged = now(held);
    }
    expect(read).toEqual([100, 500]);
    expect(merged.cards.map(({ sources }) => sources[0])).toEqual(lists[0].slice(0, 52));
    // The 400 that A hasn't given yet. Its next page places a hundred of them.
    expect(merged.waiting).toBe(400);
    read[0] = 200;
    expect(now(held).waiting).toBe(300);
  });

  /** Reads B, a page at a time, as long as it is asked for; how much was read. */
  function readLate(list: readonly AccountItem[], options: Partial<MergeOptions>) {
    const own = pages(A, films(1, 60, 100));
    const held = merge([own]).cards.slice(0, 12);
    let read = 0;
    for (;;) {
      const late = pages(B, list.slice(0, read), read < list.length);
      const merged = merge([own, late], { held, ...options });
      expect(merged.cards.slice(0, 12)).toEqual(held);
      if (!merged.awaited.includes(B)) return { read, merged };
      read += 100;
      expect(read).toBeLessThan(10_000);
    }
  }

  it('is read until it reaches the last held card, and no further than the grid needs', () => {
    // 250 films newer than the held ones, then one a day beside A's.
    const list = [
      ...films(2, 250, 1_000),
      ...films(2, 200, 88).map((one, at) => ({
        ...one,
        item: { ...one.item, name: `Beside ${String(at)}`, title: `Beside ${String(at)}` },
      })),
    ];
    const { read, merged } = readLate(list, { wanted: 52 });
    expect(read).toBe(300);
    expect(merged.waiting).toBe(250);
    expect(namesOf(merged.cards).slice(12, 16)).toEqual([
      ['Film 1-12 (2020)'],
      ['Beside 0'],
      ['Film 1-13 (2020)'],
      ['Beside 1'],
    ]);
  });

  it('is read to 500 titles at most, however many are newer; the others’ cards don’t wait', () => {
    const { read, merged } = readLate(films(2, 5_000, 9_000), { wanted: 60 });
    expect(read).toBe(500);
    expect(merged.cards).toHaveLength(60);
    expect(merged.waiting).toBe(500);
  });

  it('is asked for its next page although the others gave enough: its own may belong among them', () => {
    const own = pages(A, films(1, 60, 100), true);
    const held = merge([own]).cards.slice(0, 12);
    expect(merge([own, pages(B, [], true)], { held, wanted: 52 }).awaited).toEqual([B]);
    expect(merge([own, pages(B, films(2, 60, 100), true)], { held, wanted: 52 }).awaited).toEqual(
      [],
    );
  });

  it('keeps a held card that no page has any more: the index was built again', () => {
    const [one, two, three, four] = films(1, 4, 9) as [
      AccountItem,
      AccountItem,
      AccountItem,
      AccountItem,
    ];
    const held = merge([pages(A, [one, two, three, four])]).cards.slice(0, 2);
    const other = film(2, 'Film 1-1 (2020) HD', 8);
    const { cards } = merge([pages(A, [one, four]), pages(B, [other])], { held });
    // The copy that B has of it goes behind it, not on a second card.
    expect(cards.map(({ sources }) => sources)).toEqual([[one], [two, other], [four]]);
    expect(new Set(cards.map(({ key }) => key)).size).toBe(3);
  });
});

/** The same list the plain way, as US-64 wrote it: every head looked at for each title. */
function plainMerge(
  accounts: readonly AccountPages[],
  { together, wanted, maxCards, held = [], serverOf }: MergeOptions,
): MergedCards {
  const at = ({ addedAt = 0 }: AccountItem['item']): number => addedAt;
  const last = held[held.length - 1]?.sources[0].item;
  const isAbove = (item: AccountItem['item']): boolean => last !== undefined && at(item) > at(last);
  const isLate = ({ copies, hasMore }: AccountPages): boolean => {
    const end = copies[copies.length - 1];
    return hasMore && last !== undefined && (end === undefined || isAbove(end.copy.item));
  };
  const given = accounts.map((one) => ({ ...one, hasMore: one.hasMore && !isLate(one) }));
  const taken = given.map(() => 0);
  const copies: KeyedCopy[] = [];
  let awaited: AccountPages['accountId'][] = [];
  for (;;) {
    const heads = given.map((one, i) => one.copies[taken[i] ?? 0]);
    awaited = given
      .filter((one, i) => heads[i] === undefined && one.hasMore)
      .map((o) => o.accountId);
    if (awaited.length > 0) break;
    const newest = heads.reduce(
      (best, head, i) =>
        head && (best < 0 || at(head.copy.item) > at((heads[best] as KeyedCopy).copy.item))
          ? i
          : best,
      -1,
    );
    const head = heads[newest];
    if (head === undefined) break;
    copies.push(head);
    taken[newest] = (taken[newest] ?? 0) + 1;
  }
  const known = new Map(accounts.flatMap((one) => one.copies.map((c) => [c.copy, c] as const)));
  const join = createCardJoin();
  for (const one of [
    ...held.flatMap(({ sources }) => sources.flatMap((c) => known.get(c) ?? keyCopies([c]))),
    ...copies.filter(({ copy: { item } }) => !isAbove(item)),
    ...copies.filter(({ copy: { item } }) => isAbove(item)),
  ]) {
    join.add([together ? one : { copy: one.copy, match: null }], serverOf?.(one.copy));
  }
  const others = join.cards().slice(held.length);
  const after = others.filter(({ sources: [first] }) => !isAbove(first.item));
  const above = others.filter(({ sources: [first] }) => isAbove(first.item));
  const late = accounts.filter((one) => isLate(one) && one.copies.length < maxCards);
  const cards = join.cards().slice(0, held.length);
  return {
    cards: [...cards, ...after.slice(0, Math.max(0, wanted - held.length))],
    waiting: Math.min(above.length, maxCards),
    above: above.slice(0, maxCards),
    awaited: [
      ...late.map(({ accountId }) => accountId),
      ...(held.length + after.length >= wanted ? [] : awaited),
    ],
  };
}

describe('an actor’s page (US-75): what isn’t there yet goes last', () => {
  const first = pages(A, [film(1, 'One (2024)', 9), film(1, 'Two (2020)', 5)]);
  const held = merge([first]).cards;

  it('after every card, newest first, also what is newer than all of them', () => {
    const { cards, above, waiting, awaited } = merge(
      [first, pages(B, [film(2, 'Newer', 12), film(2, 'Two 4K (2020)', 7), film(2, 'Between', 6)])],
      { held, lateLast: true },
    );
    expect(namesOf(cards)).toEqual([
      ['One (2024)'],
      ['Two (2020)', 'Two 4K (2020)'],
      ['Newer'],
      ['Between'],
    ]);
    expect([above, waiting, awaited]).toEqual([[], 0, []]);
  });

  it('and a late account is read no further than the grid needs', () => {
    const late = pages(B, [film(2, 'Newer', 12), film(2, 'Newest but one', 11)], true);
    const all = [first, late];
    expect(merge(all, { held, lateLast: true, wanted: 2 }).awaited).toEqual([]);
    expect(merge(all, { held, lateLast: true, wanted: 5 }).awaited).toEqual([B]);
    // Elsewhere it is read until it reaches the last held card.
    expect(merge(all, { held, wanted: 2 }).awaited).toEqual([B]);
  });
});

describe('mergeSteps', () => {
  /** The same numbers at each run. */
  let seed = 72;
  const upTo = (n: number): number => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % n;
  };
  const accountsNow = (): AccountPages[] =>
    [A, B, C].slice(0, 1 + upTo(3)).map((id, n) => {
      const titles = Array.from({ length: upTo(70) }, () => {
        const year = upTo(4) === 0 ? '' : ` (${String(2020 + upTo(2))})`;
        return film(n + 1, `Tern ${String(upTo(40))}${year}`, upTo(9) === 0 ? undefined : upTo(30));
      });
      titles.sort((a, b) => (b.item.addedAt ?? 0) - (a.item.addedAt ?? 0));
      return pages(id, titles, upTo(2) === 0);
    });

  // Three hundred in all, in six tests: a busy machine takes seconds for them.
  it.each([1, 2, 3, 4, 5, 6])(
    'gives what the plain way gives: 50 random lists, part %i',
    (part) => {
      seed = 72 * part;
      for (let run = 0; run < 50; run += 1) {
        const accounts = accountsNow();
        const options: MergeOptions = {
          together: upTo(4) > 0,
          wanted: 1 + upTo(80),
          maxCards: 60,
          ...(upTo(2) === 0
            ? {}
            : { serverOf: ({ accountId }) => (accountId === C ? 'two' : 'one') }),
        };
        const first = mergePages(accounts, options);
        expect(first, String(run)).toEqual(plainMerge(accounts, options));
        // The person is among them, and other pages have come: some of the cards' copies are in none.
        const held = first.cards.slice(0, upTo(first.cards.length + 1));
        const next = upTo(3) === 0 ? accountsNow() : [...accounts].reverse();
        expect(mergePages(next, { ...options, held }), String(run)).toEqual(
          plainMerge(next, { ...options, held }),
        );
      }
    },
  );

  it('stops often on the way: a step never has more than a few titles', () => {
    const day = (n: number): AccountItem[] =>
      Array.from({ length: 400 }, (_, at) => film(n, `Tern ${String(at)} (2024)`, 400 - at));
    const steps = mergeSteps([pages(A, day(1)), pages(B, day(2))], {
      together: true,
      wanted: 400,
      maxCards: 500,
    });
    let count = 1;
    while (steps.next().done !== true) count += 1;
    expect(count).toBeGreaterThan(800 / 50);
  });
});
