// Two neighbours never draw the same ornament (UI-14; 05 §2.11): the second takes the arrangement
// after its own. Placeholders only.
import { describe, expect, it } from 'vitest';
import { ornamentOf } from '../../components/ornament.tsx';
import { nextDrawings } from './ornaments.ts';

const card = (key: number, title: string, pictured = false) => ({ key, title, pictured });
const drawn = (title: string): string => JSON.stringify(ornamentOf(title));

/** Two titles with the same ornament, and one with another. */
const TITLES = Array.from({ length: 400 }, (_, i) => `Film ${String(i)}`);
const [SAME = ''] = TITLES;
const TWIN = TITLES.slice(1).find((title) => drawn(title) === drawn(SAME)) ?? '';
const OTHER = TITLES.find((title) => drawn(title) !== drawn(SAME)) ?? '';

describe('nextDrawings', () => {
  it('the second of two with the same drawing takes the next one', () => {
    expect(TWIN).not.toBe('');
    expect([...nextDrawings([card(1, SAME), card(2, TWIN)])]).toEqual([2]);
    expect([...nextDrawings([card(1, SAME), card(2, OTHER)])]).toEqual([]);
  });

  it('three in a row: the third is itself again', () => {
    expect([...nextDrawings([card(1, SAME), card(2, TWIN), card(3, SAME)])]).toEqual([2]);
  });

  it('a card with a picture stands between two ornaments', () => {
    const cards = [card(1, SAME), card(2, 'Film', true), card(3, TWIN)];
    expect([...nextDrawings(cards)]).toEqual([]);
    expect(nextDrawings([]).size).toBe(0);
  });
});
