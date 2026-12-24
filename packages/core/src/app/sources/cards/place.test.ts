// The grid keeps still while the other accounts join (CORE-20; DESIGN.md §4).
import { describe, expect, it } from 'vitest';
import { cardsOf, copy } from './cards.test-support.ts';
import { placeCards } from './place.ts';
import type { ItemOrder, TitleCard } from './types.ts';

const aToZ: ItemOrder = (a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0);
const newest: ItemOrder = (a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0);

const mine = ['Brook', 'Delta', 'Fen', 'Heath'].map((title) => copy(1, `${title} (2020)`));
const theirs = ['Arbor', 'Delta', 'Ember', 'Grove', 'Isle'].map((title) =>
  copy(2, `${title} (2020)`),
);
const first = cardsOf(mine);
const both = cardsOf(mine, theirs);

const letters = (cards: readonly TitleCard[]): string =>
  cards.map(({ sources: [shown] }) => shown.item.name.charAt(0)).join('');

describe('Provider order', () => {
  it('only ever adds at the end, whatever is held', () => {
    for (const held of [0, 2, 4]) {
      const { cards, waiting } = placeCards(first, both, held, null);
      expect([letters(cards), waiting]).toEqual(['BDFHAEGI', 0]);
    }
  });
});

describe('a sorted grid', () => {
  it('puts everything in its place while nobody is in it', () => {
    const { cards, waiting } = placeCards(first, both, 0, aToZ);
    expect([letters(cards), waiting]).toEqual(['ABDEFGHI', 0]);
  });

  it('moves none of the held cards: what belongs above them waits', () => {
    // The person is on Delta: Brook and Delta are on screen.
    const { cards, waiting } = placeCards(first, both, 2, aToZ);
    expect([letters(cards), waiting]).toEqual(['BDEFGHI', 1]);
  });

  it('gives a held card the copies found since', () => {
    const { cards } = placeCards(first, both, 2, aToZ);
    expect(cards[0]).toBe(both[0]);
    expect(cards[1]?.sources.map(({ accountId }) => accountId)).toHaveLength(2);
  });

  it('counts what waits once, however many accounts join', () => {
    const third = [copy(3, 'Acre (2020)'), copy(3, 'Cove (2020)'), copy(3, 'Jetty (2020)')];
    const now = placeCards(first, both, 2, aToZ).cards;
    const { cards, waiting } = placeCards(now, cardsOf(mine, theirs, third), 2, aToZ);
    expect([letters(cards), waiting]).toEqual(['BDEFGHIJ', 3]);
  });

  it('places what waited as soon as nothing is held', () => {
    const now = placeCards(first, both, 2, aToZ).cards;
    const { cards, waiting } = placeCards(now, both, 0, aToZ);
    expect([letters(cards), waiting]).toEqual(['ABDEFGHI', 0]);
  });

  it('sorts the cards shown with the ones that came, nobody being in it: the same as all of them', () => {
    const third = cardsOf(mine, theirs, [copy(3, 'Cove (2020)'), copy(3, 'Brook 4K (2020)')]);
    const now = placeCards(first, both, 0, aToZ).cards;
    const { cards, waiting } = placeCards(now, third, 0, aToZ);
    expect([letters(cards), waiting]).toEqual(['ABCDEFGHI', 0]);
    expect(cards).toEqual(placeCards([], third, 0, aToZ).cards);
  });

  it('puts a film with the same value after the held one', () => {
    const at = (n: number, name: string, addedAt: number) => copy(n, name, { addedAt });
    const own = [at(1, 'Brook (2020)', 9), at(1, 'Delta (2020)', 5)];
    const other = [at(2, 'Ember (2020)', 5), at(2, 'Fen (2020)', 7)];
    const { cards, waiting } = placeCards(cardsOf(own), cardsOf(own, other), 2, newest);
    expect([letters(cards), waiting]).toEqual(['BDE', 1]);
  });

  it('drops a card that is gone, and holds what is left', () => {
    const without = cardsOf(mine.slice(1), theirs);
    const { cards, waiting } = placeCards(first, without, 2, aToZ);
    // Arbor belongs above Delta, the only one still held.
    expect([letters(cards), waiting]).toEqual(['DEFGHI', 1]);
  });
});

it('shows what it is given when nothing was shown', () => {
  expect(placeCards([], both, 24, aToZ)).toEqual(placeCards([], both, 0, aToZ));
});
