// The answers of several accounts as one list (CORE-16; DESIGN.md §5, §6; US-38 AC4, ADR-0020 §2.3).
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

  it('keeps two copies of a film in one account apart, and pairs them with the other’s', () => {
    const cards = cardsOf(
      'series',
      [
        answerOf(1, [hit('series', 'Frostgate'), hit('series', 'Frostgate 4K')]),
        answerOf(2, [hit('series', 'Frostgate HD')]),
      ],
      TOGETHER,
    );
    expect(read(cards)).toEqual(['1:Frostgate + 2:Frostgate HD', '1:Frostgate 4K']);
  });

  it('groups channels as Live TV does: the copies of one account too', () => {
    const cards = cardsOf(
      'live',
      [
        answerOf(1, [hit('live', 'Channel A HD'), hit('live', 'Channel A FHD')]),
        answerOf(2, [hit('live', 'Channel A')]),
      ],
      TOGETHER,
    );
    expect(read(cards)).toEqual(['1:Channel A HD + 1:Channel A FHD + 2:Channel A']);
  });

  it('are two cards when the languages differ, or when one of them isn’t known', () => {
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

  it('is never grouped when one account is searched', () => {
    const answer = answerOf(1, [hit('live', 'Channel A HD'), hit('live', 'Channel A FHD')]);
    expect(read(cardsOf('live', [answer], ALONE))).toEqual(['1:Channel A HD', '1:Channel A FHD']);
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

  it('never shows a title twice when two held cards turn out to be one', () => {
    const both = [shown[0], ...cardsOf('movie', [late], TOGETHER).slice(1)] as SearchCard[];
    const now = placed(both, best, 2, 50);
    expect(read(now)).toEqual(['1:Brivo Two', '2:Brivo Two', '2:Brivo', '1:Brivo Three']);
  });
});
