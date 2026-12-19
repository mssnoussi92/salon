// The Audio and subtitles page's scroll (US-44a; 05 §5.3 rule 4): from the measured places only,
// the shift that keeps the focus in view with the page margin around it, none near the top, the
// whole way near the end (so the closing line shows), never past either end.
import { describe, expect, it } from 'vitest';
import { shiftFor, type PagePlaces } from './page-scroll.ts';

/** A 1,300 px page in a 1,000 px screen with a 100 px margin; rows every 100 px from 200. */
const PAGE: PagePlaces = {
  items: new Map([
    ['top', { top: 200, bottom: 260 }],
    ['middle', { top: 600, bottom: 660 }],
    ['low', { top: 900, bottom: 960 }],
    ['last', { top: 1100, bottom: 1160 }],
  ]),
  end: 1300,
  view: 1000,
  margin: 100,
};

describe('shiftFor', () => {
  it('stays at the top while everything from the top to the focus shows', () => {
    expect(shiftFor(PAGE, 'top', 0)).toBe(0);
    expect(shiftFor(PAGE, 'middle', 0)).toBe(0);
    // Back up from a scrolled page: the top comes back whole.
    expect(shiftFor(PAGE, 'top', 300)).toBe(0);
  });

  it('goes the whole way while everything from the focus to the end shows', () => {
    expect(shiftFor(PAGE, 'last', 0)).toBe(300);
    expect(shiftFor(PAGE, 'low', 0)).toBe(300);
  });

  it('else moves just enough to keep the margin around the focus', () => {
    const items = new Map(PAGE.items).set('deep', { top: 2000, bottom: 2060 });
    const tall: PagePlaces = { ...PAGE, items, end: 3000 };
    // 1,160 + 100 below → 260 scrolled.
    expect(shiftFor(tall, 'last', 0)).toBe(260);
    // Already in view with its margin: no move.
    expect(shiftFor(tall, 'low', 260)).toBe(260);
    // Above the view: its top with the margin above it.
    expect(shiftFor(tall, 'deep', 2500)).toBe(1900);
  });

  it('never scrolls a page that fits, nor past either end', () => {
    expect(shiftFor({ ...PAGE, end: 900 }, 'last', 0)).toBe(0);
    expect(shiftFor(PAGE, 'last', 5000)).toBe(300);
  });

  it('keeps the shift for an unknown focus, within the page', () => {
    expect(shiftFor(PAGE, 'nowhere', 120)).toBe(120);
    expect(shiftFor(PAGE, 'nowhere', 900)).toBe(300);
  });
});
