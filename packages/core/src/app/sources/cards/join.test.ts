// What is one card and what isn't (CORE-20; DESIGN.md §2; OD-24 item 2). A wrong join is worse than a
// missed one: a film nobody can find because another one is on its card.
import { describe, expect, it, vi } from 'vitest';
import { classifyCategory, CONTENT_LANGUAGE_RULES, type LangTag } from '../../../domain/index.ts';
import type { AccountItem } from '../types.ts';
import { A, B, C, cardsOf, copy, namesOf } from './cards.test-support.ts';
import { createCardJoin, keyCopies } from './join.ts';
import type { TitleCard } from './types.ts';

describe('the title and the year agree: one card', () => {
  it('whatever the account writes around them', () => {
    const cards = cardsOf(
      [copy(1, 'Larkhollow (2021)')],
      [copy(2, 'FR - LARKHOLLOW 2021 FHD')],
      [copy(3, 'Larkhollow', { year: 2021 })],
    );
    expect(namesOf(cards)).toEqual([
      ['Larkhollow (2021)', 'FR - LARKHOLLOW 2021 FHD', 'Larkhollow'],
    ]);
  });

  it('whatever the language: French, subtitled and English are versions of one film', () => {
    const cards = cardsOf(
      [copy(1, 'Larkhollow (2021)', { tags: ['fr'] })],
      [copy(2, 'Larkhollow VOSTFR 2021'), copy(2, 'EN: Larkhollow 2021')],
    );
    expect(cards).toHaveLength(1);
  });

  it('the copies of one account too: HD, 4K, VF', () => {
    const cards = cardsOf([
      copy(1, 'Larkhollow 2021 HD'),
      copy(1, 'Harrowmere 2019'),
      copy(1, 'Larkhollow 2021 4K'),
      copy(1, 'Larkhollow VF (2021)'),
    ]);
    expect(namesOf(cards)).toEqual([
      ['Larkhollow 2021 HD', 'Larkhollow 2021 4K', 'Larkhollow VF (2021)'],
      ['Harrowmere 2019'],
    ]);
  });

  it('in Arabic, with its spellings folded', () => {
    const cards = cardsOf([copy(1, 'أحلام المدينة (2020)')], [copy(2, 'احلام المدينه 2020')]);
    expect(cards).toHaveLength(1);
  });
});

/** Every way of the review of the design: each is shown as "Larkhollow", 2021. */
const SHOWN_ALIKE = [
  'Larkhollow (2021)',
  'FR - Larkhollow (2021)',
  'Larkhollow [FR] (2021)',
  'Larkhollow (2021) [FR]',
  'Larkhollow (French) (2021)',
  'Larkhollow - FR (2021)',
  'Larkhollow (2021) | FR',
  'Larkhollow (Dubbed) (2021)',
  'Larkhollow Full HD (2021)',
  'Larkhollow (2021) HDR10',
  'Larkhollow H.265 (2021)',
  'Larkhollow Ultra HD (2021)',
  'Larkhollow (2021) Ultra-HD',
  'Larkhollow (2021) UltraHD',
  'Larkhollow [مترجم] (2021)',
];

describe('shown alike: the same title and the same year', () => {
  it('is one card, wherever the provider put its marks', () => {
    const lists = SHOWN_ALIKE.map((name, at) => [copy(at + 1, name)]);
    for (const [{ item }] of lists as [AccountItem][]) {
      expect([item.title, item.year]).toEqual(['Larkhollow', 2021]);
    }
    expect(namesOf(cardsOf(...lists))).toEqual([SHOWN_ALIKE]);
    expect(cardsOf(lists.flat())).toHaveLength(1);
  });

  it('also when the title is a quality word', () => {
    expect(cardsOf([copy(1, 'Backup (2021)')], [copy(2, 'FR - Backup (2021) 4K')])).toHaveLength(1);
  });

  it('and reads what a title keeps in doubt: a small code, a year in no brackets', () => {
    const cards = cardsOf(
      [copy(1, 'Larkhollow (2021)')],
      [
        copy(2, 'Fr - Larkhollow (2021)'),
        copy(2, 'Larkhollow VOSTFR 2021'),
        copy(2, 'Larkhollow UltraHD 2021'),
      ],
    );
    expect(cards).toHaveLength(1);
  });
});

describe('stay two cards', () => {
  it.each([
    ['a remake: another year', 'Larkhollow (1984)', 'Larkhollow (2021)'],
    ['a year on one side only: nobody can say which it is', 'Larkhollow', 'Larkhollow (2021)'],
    ['another title, a number included', 'Larkhollow 2 (2021)', 'Larkhollow (2021)'],
    ['two seasons listed as two series', 'Example S01 (2021)', 'Example S02 (2021)'],
    ['a word that isn’t known to be a tag', 'Larkhollow HDCAM (2021)', 'Larkhollow (2021)'],
    ['a code that tells two series apart', 'Larkhollow (US) (2021)', 'Larkhollow - UK (2021)'],
  ])('%s', (_, one, other) => {
    expect(cardsOf([copy(1, one)], [copy(2, other)])).toHaveLength(2);
  });

  it('a film and a series, whatever they are called', () => {
    const cards = cardsOf(
      [copy(1, 'Larkhollow (2021)')],
      [copy(2, 'Larkhollow (2021)', { kind: 'series' })],
    );
    expect(cards).toHaveLength(2);
  });

  it('names of tags only: no title to agree on', () => {
    expect(cardsOf([copy(1, 'FHD')], [copy(2, 'FHD')])).toHaveLength(2);
  });
});

describe('no year on either side', () => {
  it('joins across accounts when each has a single one, in the same language', () => {
    const cards = cardsOf(
      [copy(1, 'Larkhollow', { tags: ['fr'] })],
      [copy(2, 'Larkhollow HD', { tags: ['fr'] })],
      [copy(3, 'Larkhollow', { tags: ['en'] })],
    );
    expect(namesOf(cards)).toEqual([['Larkhollow', 'Larkhollow HD'], ['Larkhollow']]);
  });

  it('never joins two of one account: they may be two films', () => {
    expect(cardsOf([copy(1, 'Larkhollow'), copy(1, 'Larkhollow 4K')])).toHaveLength(2);
  });

  it('reads the language wherever the name says it', () => {
    const cards = cardsOf(
      [copy(1, 'FR - Larkhollow')],
      [copy(2, 'Larkhollow [FR]')],
      [copy(3, 'Larkhollow', { tags: ['fr'] }), copy(3, 'Larkhollow (English)')],
    );
    expect(namesOf(cards)).toEqual([
      ['FR - Larkhollow', 'Larkhollow [FR]', 'Larkhollow'],
      ['Larkhollow (English)'],
    ]);
  });

  it('takes nothing from an account that has two, nor gives them anything', () => {
    const two = [copy(1, 'Larkhollow'), copy(1, 'Larkhollow 4K')];
    const cards = cardsOf(two, [copy(2, 'Larkhollow')], [copy(3, 'Larkhollow HD')]);
    expect(namesOf(cards)).toEqual([
      ['Larkhollow'],
      ['Larkhollow 4K'],
      ['Larkhollow', 'Larkhollow HD'],
    ]);
  });
});

describe('two accounts on one server: the same streams', () => {
  /** What account `n` gives of the server that account 1 is on. */
  const onFirst = (n: number, id: string, name: string): AccountItem =>
    copy(n, name, { id, server: 1 });
  const ids = (cards: readonly TitleCard[]): string[][] =>
    cards.map(({ sources }) => sources.map(({ accountId, item }) => `${accountId} ${item.id}`));

  it('joins them by the stream first: a film without a year that the server has twice', () => {
    const [mine, theirs] = [1, 2].map((n) => [
      onFirst(n, '1', 'Larkhollow'),
      onFirst(n, '2', 'Larkhollow 4K'),
    ]) as [AccountItem[], AccountItem[]];
    expect(ids(cardsOf(mine, theirs))).toEqual([
      [`${A} 1`, `${B} 1`],
      [`${A} 2`, `${B} 2`],
    ]);
  });

  it('and a name with no title word', () => {
    expect(cardsOf([onFirst(1, '1', 'FHD')], [onFirst(2, '1', 'FHD')])).toHaveLength(1);
  });

  it('and one that was given another name since the other account’s list was read', () => {
    const cards = cardsOf([onFirst(1, '1', 'Larkhollow')], [onFirst(2, '1', 'Harrowmere (2019)')]);
    expect(ids(cards)).toEqual([[`${A} 1`, `${B} 1`]]);
  });

  it('tells two servers behind one kept library, when it is given the server', () => {
    const lists = [[onFirst(1, '1', 'Larkhollow')], [onFirst(2, '1', 'Harrowmere (2019)')]];
    expect(cardsOf(...lists)).toHaveLength(1);
    const joinOf = (servers: readonly string[]): number => {
      const join = createCardJoin();
      for (const [at, list] of lists.entries()) {
        join.add(keyCopies(list), servers[at]);
        join.endAccount();
      }
      return join.cards().length;
    };
    expect(joinOf(['one', 'one'])).toBe(1);
    expect(joinOf(['one', 'other'])).toBe(2);
  });

  it('never joins two streams of the server by a title alone, whichever accounts give them', () => {
    const cards = cardsOf(
      [onFirst(1, '1', 'Larkhollow')],
      [onFirst(2, '2', 'Larkhollow HD')],
      [copy(3, 'Larkhollow', { id: '7' })],
    );
    expect(ids(cards)).toEqual([[`${A} 1`, `${C} 7`], [`${B} 2`]]);
  });

  it('puts a stream on one card, and never takes away a card that was shown', () => {
    const lists = [
      [copy(3, 'Larkhollow', { id: '7' })],
      [onFirst(2, '1', 'Larkhollow'), onFirst(2, '2', 'Larkhollow HD')],
      [onFirst(1, '1', 'Larkhollow')],
    ];
    const join = createCardJoin();
    let before: readonly TitleCard[] = [];
    for (const list of lists) {
      join.add(keyCopies(list));
      join.endAccount();
      const cards = join.cards();
      expect(cards.slice(0, before.length).map(({ key }) => key)).toEqual(
        before.map(({ key }) => key),
      );
      before = cards;
    }
    expect(ids(before)).toEqual([[`${C} 7`], [`${B} 1`, `${A} 1`], [`${B} 2`]]);
    const streams = before.map(({ sources }) => new Set(sources.map(({ itemKey }) => itemKey)));
    expect(streams.map(({ size }) => size)).toEqual([1, 1, 1]);
  });
});

describe('the order the accounts come in', () => {
  const lists = [
    [copy(1, 'Larkhollow (2021)'), copy(1, 'Harrowmere'), copy(1, 'Wendelgrove 1999')],
    [copy(2, 'Harrowmere HD'), copy(2, 'Larkhollow 2021 4K'), copy(2, 'Larkhollow 2021 VF')],
    [copy(3, 'Harrowmere'), copy(3, 'Harrowmere FHD'), copy(3, 'Wendelgrove (1999)')],
  ];
  const partition = (order: readonly number[]): string[] =>
    cardsOf(...order.map((at) => lists[at] ?? []))
      .map(({ sources }) =>
        sources
          .map(({ itemKey }) => itemKey)
          .sort()
          .join(' '),
      )
      .sort();

  it('never changes which copies are together', () => {
    const first = partition([0, 1, 2]);
    expect(first).toHaveLength(5);
    for (const order of [
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ]) {
      expect(partition(order)).toEqual(first);
    }
  });

  it('decides the copy shown: the account in use’s, first in its own order', () => {
    const [card] = cardsOf(lists[1] ?? [], lists[0] ?? []).filter(({ key }) =>
      key.includes('lark'),
    );
    expect(card?.sources[0].item.name).toBe('Larkhollow 2021 4K');
  });
});

describe('what comes later', () => {
  it('adds at the end, and leaves the cards it doesn’t touch as they are', () => {
    const join = createCardJoin();
    join.add(keyCopies([copy(1, 'Larkhollow (2021)'), copy(1, 'Harrowmere (2019)')]));
    join.endAccount();
    const before = join.cards();
    join.add(keyCopies([copy(2, 'Wendelgrove (1999)'), copy(2, 'Harrowmere 2019 HD')]));
    join.endAccount();
    const after = join.cards();
    expect(after.map(({ key }) => key)).toEqual([
      ...before.map(({ key }) => key),
      'movie|wendelgrove|1999',
    ]);
    expect(after[0]).toBe(before[0]);
    expect(after[1]?.sources[0]).toBe(before[1]?.sources[0]);
    expect(after[1]?.sources).toHaveLength(2);
    // What a grid drew before isn't changed under it.
    expect(before[1]?.sources).toHaveLength(1);
  });

  it('gives the same cards slice by slice as in one piece', () => {
    const list = [
      copy(1, 'Larkhollow (2021)'),
      copy(1, 'Harrowmere'),
      copy(1, 'Larkhollow 2021 4K'),
      copy(1, 'Harrowmere HD'),
      copy(1, 'Wendelgrove'),
    ];
    const other = [copy(2, 'Harrowmere'), copy(2, 'Wendelgrove')];
    const join = createCardJoin();
    for (const one of list) join.add(keyCopies([one]));
    join.endAccount();
    join.add(keyCopies(other));
    join.endAccount();
    expect(join.cards()).toEqual(cardsOf(list, other));
  });

  it('counts a stream once when two categories of one account have it', () => {
    const twice = copy(1, 'Larkhollow (2021)', { id: '9' });
    expect(cardsOf([twice, { ...twice }])[0]?.sources).toHaveLength(1);
  });

  it('and when the second category comes after other accounts: two accounts of a server keep one each', () => {
    const stream = (n: number, name: string): AccountItem => copy(n, name, { id: '9', server: 1 });
    for (const name of ['Larkhollow (2021)', 'Larkhollow', 'FHD']) {
      const [mine, theirs] = [stream(1, name), stream(2, name)];
      const cards = cardsOf([mine], [theirs], [{ ...mine }], [{ ...theirs }]);
      expect(cards.map(({ sources }) => sources)).toEqual([[mine, theirs]]);
    }
  });
});

/** What this test reads of QA-02b's catalogues (packages/test-fixtures/accounts/catalogues.ts). */
interface Fixtures {
  readonly MOCK_CATALOGUES: readonly string[];
  readonly MOCK_ACCOUNT_CATALOGUES: Readonly<
    Record<string, Readonly<Record<'vod' | 'series', readonly FixtureCategory[]>>>
  >;
}
interface FixtureCategory {
  readonly name: string;
  readonly items: readonly {
    readonly id: number;
    readonly name: string;
    readonly year?: number;
    readonly work?: string;
  }[];
}

describe('on the three overlapping catalogues (QA-02b)', () => {
  it('never puts two works on one card, and joins the ones whose year is known', async () => {
    const { MOCK_CATALOGUES, MOCK_ACCOUNT_CATALOGUES } = await vi.importActual<Fixtures>(
      '../../../../../test-fixtures/accounts/catalogues.ts',
    );
    const works = new Map<string, string>();
    const listsOf = (kind: 'movie' | 'series') =>
      MOCK_CATALOGUES.map((account, at) =>
        (MOCK_ACCOUNT_CATALOGUES[account]?.[kind === 'movie' ? 'vod' : 'series'] ?? []).flatMap(
          ({ name, items }) => {
            const tags: readonly LangTag[] = classifyCategory(
              name,
              kind,
              CONTENT_LANGUAGE_RULES,
            ).tags;
            return items.map((item) => {
              const { id, year, work } = item;
              const made = copy(at + 1, item.name, {
                kind,
                tags,
                id: String(id),
                ...(year === undefined ? {} : { year }),
              });
              works.set(made.itemKey, work ?? made.itemKey);
              return made;
            });
          },
        ),
      );
    for (const kind of ['movie', 'series'] as const) {
      const cards = cardsOf(...listsOf(kind));
      const joined = cards.filter(({ sources }) => sources.length > 1);
      expect(joined.length).toBeGreaterThan(0);
      for (const { sources } of cards) {
        expect(new Set(sources.map(({ itemKey }) => works.get(itemKey))).size).toBe(1);
      }
      const dated = cards.filter(({ key }) => !key.startsWith('|'));
      expect(new Set(dated.map(({ sources: [first] }) => works.get(first.itemKey))).size).toBe(
        dated.length,
      );
    }
  });
});
