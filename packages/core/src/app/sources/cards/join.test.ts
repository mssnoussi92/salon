// What is one card and what isn't (CORE-20; DESIGN.md §2; OD-24 item 2). A wrong join is worse than a
// missed one: a film nobody can find because another one is on its card.
import { describe, expect, it, vi } from 'vitest';
import { classifyCategory, CONTENT_LANGUAGE_RULES, type LangTag } from '../../../domain/index.ts';
import { cardsOf, copy, namesOf } from './cards.test-support.ts';
import { createCardJoin, keyCopies } from './join.ts';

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

describe('stay two cards', () => {
  it.each([
    ['a remake: another year', 'Larkhollow (1984)', 'Larkhollow (2021)'],
    ['a year on one side only: nobody can say which it is', 'Larkhollow', 'Larkhollow (2021)'],
    ['another title, a number included', 'Larkhollow 2 (2021)', 'Larkhollow (2021)'],
    ['two seasons listed as two series', 'Example S01 (2021)', 'Example S02 (2021)'],
    ['a word that isn’t known to be a tag', 'Larkhollow HDCAM (2021)', 'Larkhollow (2021)'],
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
