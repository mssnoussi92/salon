// Where the category chips stand (UI-17; 05 §2.16): their widths from their words, the open one in the
// middle of the view, and only those near the view drawn, with a household's 1,400 categories. Pure.
import { describe, expect, it } from 'vitest';
import { chipPlaces, chipsIn, LEAD, shiftOf, viewOn } from './chip-places.ts';

/** 10 px a letter. */
const measure = (text: string): number => text.length * 10;
const names = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => `Category ${String(i + 1)}`);

describe('the line', () => {
  it('each chip starts after the one before it, as wide as its words and their room', () => {
    const places = chipPlaces(['News', 'Sports'], measure);
    expect([...places.widths]).toEqual([80, 100]);
    expect([...places.starts]).toEqual([LEAD, LEAD + 84, LEAD + 188]);
    expect(places.length).toBe(LEAD + 84 + 100 + LEAD);
  });

  it('a name of one letter is a finger’s target, a long one leaves the next in view', () => {
    const { widths } = chipPlaces(['A', 'A name that never seems to end at all'], measure);
    expect([...widths]).toEqual([50, 240]);
    expect([...chipPlaces([''], measure).widths]).toEqual([48]);
  });

  it('Favourites has the room of its star', () => {
    const { widths } = chipPlaces(['News', 'News'], measure, (i) => (i === 0 ? 28 : 0));
    expect([...widths]).toEqual([108, 80]);
  });

  it('without a category there is no line', () => {
    expect(chipPlaces([], measure).length).toBe(0);
    expect(chipsIn(chipPlaces([], measure), 0, 400)).toEqual({ start: 0, end: 0 });
  });
});

describe('what is drawn', () => {
  const places = chipPlaces(names(1400), measure);

  it('the chips of the view and as much again on both sides, never the 1,400', () => {
    for (const from of [0, 5_000, 90_000, places.length - 400]) {
      const { start, end } = chipsIn(places, from, 400);
      expect(end - start).toBeLessThan(14);
      const first = places.starts[start] ?? 0;
      const last = (places.starts[end - 1] ?? 0) + (places.widths[end - 1] ?? 0);
      expect(first).toBeLessThanOrEqual(Math.max(LEAD, from - 400 + 240));
      expect(last).toBeGreaterThanOrEqual(Math.min(places.length - LEAD, from + 800));
    }
  });

  it('the open one is in the middle of the view, and at the line’s ends the line stops', () => {
    const middle = viewOn(places, 700, 400);
    const centre = (places.starts[700] ?? 0) + (places.widths[700] ?? 0) / 2;
    expect(Math.abs(centre - middle - 200)).toBeLessThanOrEqual(0.5);
    expect(viewOn(places, 0, 400)).toBe(0);
    expect(viewOn(places, 1399, 400)).toBe(places.length - 400);
    // A line shorter than its view stays where it is.
    expect(viewOn(chipPlaces(names(2), measure), 1, 1000)).toBe(0);
  });
});

describe('chips that come and go', () => {
  const line = (ids: readonly string[]) => ({ ids, places: chipPlaces(ids, measure) });

  it('the first one on the screen keeps its place when others come before it, or leave', () => {
    const before = line(['Arabic', 'French', 'English', 'Others']);
    const now = line(['Arabic', 'Arabic sport', 'French', 'English', 'Others']);
    const at = (of: ReturnType<typeof line>, id: string): number =>
      of.places.starts[of.ids.indexOf(id)] ?? 0;
    const from = at(before, 'French');
    expect(at(now, 'French') - (from + shiftOf(before, now, from))).toBe(0);
    expect(shiftOf(now, before, at(now, 'French'))).toBe(-shiftOf(before, now, from));
  });

  it('nothing moves when they come after it, nor when none of the screen is left', () => {
    const before = line(['Arabic', 'French']);
    expect(shiftOf(before, line(['Arabic', 'French', 'English']), 0)).toBe(0);
    expect(shiftOf(before, line(['English']), 0)).toBe(0);
    expect(shiftOf(line([]), before, 0)).toBe(0);
  });
});
