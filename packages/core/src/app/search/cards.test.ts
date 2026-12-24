// The answers of several accounts as one list (CORE-16; DESIGN.md §5, §6; US-38 AC4; ADR-0020 §4.6,
// §13), films and series by the grids' own rule (CORE-20's S1 to S5).
import { describe, expect, it } from 'vitest';
import { cardsOf, placed, type CardsOptions } from './cards.ts';
import { A, answerOf, B, C, hit } from './search.test-support.ts';
import type { SearchCard } from './types.ts';

const TOGETHER: CardsOptions = { together: true, limit: 50 };
const ALONE: CardsOptions = { together: false, limit: 50 };

/** Each card as its accounts and their item's name: `1:Name + 2:Name`. */
const read = (cards: readonly SearchCard[]): string[] =>
  cards.map(({ sources }) =>
    sources
      .map(({ accountId, item }) => `${String([A, B, C].indexOf(accountId) + 1)}:${item.name}`)
      .join(' + '),
  );

describe('the order of several answers (US-38 AC4)', () => {
  it('is the rank, whichever account answered', () => {
    const first = answerOf(1, [hit('movie', 'Larkhollow Nights', { rank: 1 })]);
    const second = answerOf(2, [
      hit('movie', 'Larkhollow', { rank: 0 }),
      hit('movie', 'The Larkhollow Case', { rank: 2 }),
    ]);
    expect(read(cardsOf('movie', [first, second], TOGETHER))).toEqual([
      '2:Larkhollow',
      '1:Larkhollow Nights',
      '2:The Larkhollow Case',
    ]);
  });

  it('is the most recently added in a rank, then the accounts’ own order', () => {
    const cards = cardsOf(
      'movie',
      [
        answerOf(1, [hit('movie', 'Brivo Old', { addedAt: 10 }), hit('movie', 'Brivo None')]),
        answerOf(2, [hit('movie', 'Brivo New', { addedAt: 20 }), hit('movie', 'Brivo Nothing')]),
      ],
      TOGETHER,
    );
    expect(read(cards)).toEqual(['2:Brivo New', '1:Brivo Old', '1:Brivo None', '2:Brivo Nothing']);
  });
});

describe('the same title in several accounts', () => {
  it('is one card, which stands where its best copy does, the account in use’s first', () => {
    const cards = cardsOf(
      'movie',
      [
        answerOf(1, [hit('movie', 'Larkhollow (2019)', { addedAt: 5 })]),
        answerOf(2, [
          hit('movie', 'Larkhollow (2021)', { addedAt: 9 }),
          hit('movie', 'Larkhollow (2019) FHD', { addedAt: 30 }),
        ]),
      ],
      TOGETHER,
    );
    expect(read(cards)).toEqual([
      '1:Larkhollow (2019) + 2:Larkhollow (2019) FHD',
      '2:Larkhollow (2021)',
    ]);
  });

  it('shows the better match first when a tag was typed: "larkhollow 4k"', () => {
    const cards = cardsOf(
      'movie',
      [
        answerOf(1, [hit('movie', 'Larkhollow', { rank: 1 })]),
        answerOf(2, [hit('movie', 'Larkhollow 4K', { rank: 0 })]),
      ],
      TOGETHER,
    );
    expect(read(cards)).toEqual(['2:Larkhollow 4K + 1:Larkhollow']);
  });

  it('is never grouped when one account is searched', () => {
    const answer = answerOf(1, [hit('live', 'Channel A HD'), hit('live', 'Channel A FHD')]);
    expect(read(cardsOf('live', [answer], ALONE))).toEqual(['1:Channel A HD', '1:Channel A FHD']);
  });
});

describe('one rule with Movies and Series (CORE-20; its DESIGN.md §2; OD-25 item 1)', () => {
  it('S1 a film found in French and in English is one card when both say the same year', () => {
    const cards = cardsOf(
      'movie',
      [
        answerOf(1, [hit('movie', 'FR - Frostgate (2021)', { langTags: ['fr'] })]),
        answerOf(2, [
          hit('movie', 'Frostgate', { langTags: ['en'], year: 2021 }),
          hit('movie', 'Frostgate (1984)', { langTags: ['en'] }),
        ]),
      ],
      TOGETHER,
    );
    expect(read(cards)).toEqual(['1:FR - Frostgate (2021) + 2:Frostgate', '2:Frostgate (1984)']);
  });

  it('S2 the copies of one account are one card too, the one that matches best first', () => {
    const cards = cardsOf(
      'series',
      [
        answerOf(1, [
          hit('series', 'Frostgate 2021 4K', { rank: 0 }),
          hit('series', 'Frostgate 2021 HD', { rank: 1 }),
        ]),
        answerOf(2, [hit('series', 'Frostgate (2021)', { rank: 0 })]),
      ],
      TOGETHER,
    );
    expect(read(cards)).toEqual(['1:Frostgate 2021 4K + 2:Frostgate (2021) + 1:Frostgate 2021 HD']);
  });

  it.each([
    ['4k', 'Frostgate 2021 4K'],
    ['vostfr', 'Frostgate VOSTFR (2021)'],
  ])('S3 "%s" opens the copy that has it', (_, wanted) => {
    const mine = ['Frostgate 2021 HD', 'Frostgate 2021 4K', 'Frostgate VOSTFR (2021)'];
    const cards = cardsOf(
      'movie',
      [
        answerOf(1, [hit('movie', 'Frostgate (2021)', { rank: 1 })]),
        answerOf(
          2,
          mine.map((name) => hit('movie', name, { rank: name === wanted ? 0 : 1 })),
        ),
      ],
      TOGETHER,
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]?.sources[0]).toMatchObject({ accountId: B, item: { name: wanted } });
  });

  it('S4 a film without a year is grouped as in the grids: across accounts, one of each', () => {
    const single = cardsOf(
      'movie',
      [
        answerOf(1, [hit('movie', 'Frostgate')]),
        answerOf(2, [hit('movie', 'Frostgate HD')]),
        answerOf(3, [hit('movie', 'Frostgate (2021)')]),
      ],
      TOGETHER,
    );
    expect(read(single)).toEqual(['1:Frostgate + 2:Frostgate HD', '3:Frostgate (2021)']);

    // Nobody can say which of the two the other account has.
    const two = cardsOf(
      'movie',
      [
        answerOf(1, [hit('movie', 'Frostgate'), hit('movie', 'Frostgate 4K')]),
        answerOf(2, [hit('movie', 'Frostgate HD')]),
      ],
      TOGETHER,
    );
    expect(read(two)).toEqual(['1:Frostgate', '1:Frostgate 4K', '2:Frostgate HD']);
  });

  it('S4 and in one language: another one, or one that isn’t known, is another card', () => {
    const cards = cardsOf(
      'movie',
      [
        answerOf(1, [hit('movie', 'Frostgate', { langTags: ['fr'] })]),
        answerOf(2, [hit('movie', 'Frostgate', { langTags: ['ar'] }), hit('movie', 'Frostgate')]),
      ],
      TOGETHER,
    );
    expect(cards).toHaveLength(3);
  });

  it('S5 a channel is grouped as Live TV groups it, unchanged', () => {
    const cards = cardsOf(
      'live',
      [
        answerOf(1, [
          hit('live', 'Channel A HD', { langTags: ['fr'] }),
          hit('live', 'Channel A FHD', { langTags: ['fr'] }),
        ]),
        answerOf(2, [
          hit('live', 'Channel A', { langTags: ['fr'] }),
          hit('live', 'Channel A', { langTags: ['ar'] }),
        ]),
      ],
      TOGETHER,
    );
    expect(read(cards)).toEqual(['1:Channel A HD + 1:Channel A FHD + 2:Channel A', '2:Channel A']);
  });
});

describe('at most 50 (US-37 AC1)', () => {
  it('counts the cards, not the copies', () => {
    const names = Array.from({ length: 50 }, (_, at) => `Quill ${String(at)}`);
    const answers = [1, 2, 3].map((n) =>
      answerOf(
        n,
        names.map((name) => hit('movie', name)),
      ),
    );
    const cards = cardsOf('movie', answers, TOGETHER);
    expect(cards).toHaveLength(50);
    expect(cards.every(({ sources }) => sources.length === 3)).toBe(true);
  });

  it('gives each card a key of its own', () => {
    const twice = hit('movie', 'Quill', { id: '9' });
    const cards = cardsOf(
      'movie',
      [answerOf(1, [twice, hit('movie', 'Quill II')]), answerOf(2, [hit('movie', 'Tam')])],
      TOGETHER,
    );
    expect(new Set(cards.map(({ key }) => key)).size).toBe(cards.length);
  });
});

describe('a list that keeps still under the focus', () => {
  const early = answerOf(1, [
    hit('movie', 'Brivo Two', { rank: 1 }),
    hit('movie', 'Brivo Three', { rank: 2 }),
  ]);
  const late = answerOf(2, [
    hit('movie', 'Brivo', { rank: 0 }),
    hit('movie', 'Brivo Two', { rank: 1 }),
  ]);
  const shown = cardsOf('movie', [early], TOGETHER);
  const best = cardsOf('movie', [early, late], TOGETHER);

  it('takes the best order while the focus is in the field', () => {
    expect(read(placed(shown, best, 0, 50))).toEqual([
      '2:Brivo',
      '1:Brivo Two + 2:Brivo Two',
      '1:Brivo Three',
    ]);
  });

  it('moves no held card: it gains its accounts where it stands, and the rest follows', () => {
    const now = placed(shown, best, 1, 50);
    expect(read(now)).toEqual(['1:Brivo Two + 2:Brivo Two', '2:Brivo', '1:Brivo Three']);
    expect(now[0]?.key).toBe(shown[0]?.key);
  });

  it('keeps the poster of a held card when a better copy came for it', () => {
    const better = cardsOf(
      'movie',
      [early, answerOf(2, [hit('movie', 'Brivo Three 4K', { rank: 0 })])],
      TOGETHER,
    );
    const now = placed(shown, better, 2, 50);
    expect(read(now)).toEqual(['1:Brivo Two', '1:Brivo Three + 2:Brivo Three 4K']);
    // The better copy's own card has another key: the focus would jump.
    expect(now.map(({ key }) => key)).toEqual(shown.map(({ key }) => key));
  });

  it('keeps a held card that the new list no longer has, within the 50', () => {
    const other = cardsOf('movie', [late], TOGETHER);
    expect(read(placed(shown, other, 2, 3))).toEqual(['1:Brivo Two', '1:Brivo Three', '2:Brivo']);
  });

  it('lets go of a copy when its account turns out to have two, and nobody can say which', () => {
    const mine = answerOf(1, [hit('movie', 'Tam')]);
    const cached = hit('movie', 'Tam HD');
    const before = cardsOf('movie', [mine, answerOf(2, [cached])], TOGETHER);
    expect(read(before)).toEqual(['1:Tam + 2:Tam HD']);
    // Its index came, and has one more than the categories opened.
    const indexed = answerOf(2, [cached, hit('movie', 'Tam 4K')]);
    const now = placed(before, cardsOf('movie', [mine, indexed], TOGETHER), 1, 50);
    expect(read(now)).toEqual(['1:Tam', '2:Tam HD', '2:Tam 4K']);
    expect(now[0]?.key).toBe(before[0]?.key);
  });

  it('never shows a title twice when two held cards turn out to be one', () => {
    const both = [shown[0], ...cardsOf('movie', [late], TOGETHER).slice(1)] as SearchCard[];
    const now = placed(both, best, 2, 50);
    expect(read(now)).toEqual(['1:Brivo Two', '2:Brivo Two', '2:Brivo', '1:Brivo Three']);
  });
});
