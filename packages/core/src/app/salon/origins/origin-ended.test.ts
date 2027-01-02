// The rail of films and series by language and by year when the account in use has ended (US-69 AC5, AC8;
// US-74; 05 §4.7.1): the account in use is only the one that was last played or chosen, so its end takes
// nothing from the others. Under All accounts it is as if it weren't there. Invented accounts only.
import { afterEach, describe, expect, it } from 'vitest';
import type { TestGrouped } from '../../sources/grouped-live.test-support.ts';
import { cardsNow, closeTitles, passing, type Panel } from '../titles.test-support.ts';
import {
  closeOrigins,
  filmOf,
  openIn,
  railIn,
  rowsIn,
  setupOrigins,
  showCards,
} from './origins.test-support.ts';
import { NO_FILTERS } from './places.ts';
import type { OriginRailVisit } from './types.ts';

afterEach(() => {
  closeOrigins();
  closeTitles();
});

const LEFT: Panel = {
  'AR | FILMS': [filmOf(1, 2026, 'egypt', { genre: 'comedy' }), filmOf(2, 2024, 'egypt')],
};
const ENDS: Panel = { 'AR | CINEMA': [filmOf(61, 2023, 'egypt', { genre: 'comedy' })] };
const THIRD: Panel = { 'AR | MOVIES': [filmOf(91, 2021, 'egypt')] };

/** Its provider says that it has ended, or that it is valid again. */
function end(t: TestGrouped, n: number, isOver = true): void {
  t.views.update((views) =>
    views.map((one) =>
      one.id === t.id(n)
        ? { ...one, status: { ...one.status, state: isOver ? 'expired' : 'active' } }
        : one,
    ),
  );
}

/** What a screen went through: each state's name, or the open row and the filters. */
function watch(visit: OriginRailVisit): string[] {
  const seen: string[] = [];
  const see = (): void => {
    const now = visit.state.get();
    seen.push(
      now.s === 'ready' ? `${openIn(visit)} ${now.rail.filters.genres.join()}`.trim() : now.s,
    );
  };
  see();
  visit.state.subscribe(see);
  return seen;
}

describe('the account in use has ended, under All accounts', () => {
  it('while the section is open: its rows go, and the place, the filters and the rail stay', async () => {
    const s = await setupOrigins({ 1: LEFT, 2: ENDS });
    const { t, open, askedShelves } = s;
    t.use(2);
    const visit = await open('movie/from/ar/2026');
    visit.filter({ ...NO_FILTERS, genres: ['comedy'] });
    await passing(t, 1_000);
    expect(rowsIn(visit)).toEqual(['all', '2026', '2023']);
    askedShelves();
    const seen = watch(visit);
    end(t, 2);
    await passing(t, 2_000);
    expect(new Set(seen)).toEqual(new Set(['ar/2026 comedy']));
    expect(rowsIn(visit)).toEqual(['all', '2026']);
    expect(railIn(visit).notes).toEqual([]);
    expect(railIn(visit).byNames).toEqual([]);
    expect(askedShelves()).toEqual([]);
  });

  it('when the section opens: the years are those of the one that is left, and so are the cards', async () => {
    const s = await setupOrigins({ 1: LEFT, 2: ENDS });
    const { t, open, askedShelves } = s;
    t.use(2);
    end(t, 2);
    const visit = await open('movie/from/ar/all');
    const cards = showCards(s, visit);
    await passing(t, 1_000);
    expect(rowsIn(visit)).toEqual(['all', '2026', '2024']);
    expect(askedShelves()).toEqual([1]);
    expect(railIn(visit)).toMatchObject({ isAsking: false, notes: [], byNames: [] });
    expect(cardsNow(t, cards())).toHaveLength(2);
  });

  it('valid again: its rows come back around the open one, which stays', async () => {
    const { t, open } = await setupOrigins({ 1: LEFT, 2: ENDS });
    t.use(2);
    end(t, 2);
    const visit = await open('movie/from/ar/2024');
    const seen = watch(visit);
    end(t, 2, false);
    await passing(t, 2_000);
    expect(rowsIn(visit)).toEqual(['all', '2026', '2024', '2023']);
    expect(new Set(seen)).toEqual(new Set(['ar/2024']));
  });

  it('with two valid ones left: theirs, whichever is in use', async () => {
    const { t, open } = await setupOrigins({ 1: LEFT, 2: ENDS, 3: THIRD });
    t.use(2);
    const visit = await open('movie/from/ar/2024');
    const seen = watch(visit);
    end(t, 2);
    await passing(t, 2_000);
    expect(rowsIn(visit)).toEqual(['all', '2026', '2024', '2021']);
    expect(new Set(seen)).toEqual(new Set(['ar/2024']));
  });

  it('the one left keeps a card for each of its copies, as when it is in use (US-71 AC12)', async () => {
    const film = filmOf(1, 2026, 'egypt');
    if (typeof film === 'string') throw new Error('no film');
    const twice: Panel = { 'AR | FILMS': [film], 'AR | 4K': [{ ...film, id: '7' }] };
    const shown = async (inUse: number): Promise<number> => {
      const s = await setupOrigins({ 1: twice, 2: ENDS });
      s.t.use(inUse);
      end(s.t, 2);
      const visit = await s.open('movie/from/ar/all');
      const cards = showCards(s, visit);
      await passing(s.t, 1_000);
      return cardsNow(s.t, cards()).length;
    };
    expect([await shown(1), await shown(2)]).toEqual([2, 2]);
  });
});

it('one account chosen, and ended: its own, as before', async () => {
  const { t, open, askedShelves } = await setupOrigins({ 1: LEFT, 2: ENDS });
  t.use(2);
  await t.view.setView('one');
  end(t, 2);
  const visit = await open();
  expect(rowsIn(visit)).toEqual(['all', '2023']);
  expect(askedShelves()).toEqual([2]);
});
