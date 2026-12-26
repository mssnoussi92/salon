// The entries of Salon's rails that only an index knows (US-72 PR 6b; PRD US-72 AC9, AC11, US-64 AC2;
// ADR-0024 §6, §7), over ./indexes.test-support.ts. Invented names and placeholders only.
import { afterEach, describe, expect, it } from 'vitest';
import { setupIndexed, type IndexedOptions } from './indexes.test-support.ts';
import { idsOn } from './salon.test-support.ts';
import { cardsNow, closeTitles, passing, type Panel } from './titles.test-support.ts';
import type { SalonRail, SalonRailVisit } from './types.ts';

afterEach(closeTitles);

const YEARS: readonly string[] = ['movie/all/2026', 'movie/all/2025', 'movie/all/2024'];

async function setup(panels: Readonly<Record<number, Panel>>, o: IndexedOptions = {}) {
  const s = await setupIndexed(panels, { ...o, railAsks: true });
  /** The section is opened, stays open for `ms`, and is left. */
  async function visit(ms = 6_000): Promise<readonly string[]> {
    const rail = s.rails.movie.open();
    await passing(s.t, ms);
    const ids = idsOn(railOf(rail));
    rail.close();
    return ids;
  }
  return { ...s, visit };
}

function railOf(visit: SalonRailVisit): SalonRail {
  const state = visit.state.get();
  if (state.s !== 'ready') throw new Error(`the rail is ${state.s}`);
  return state.rail;
}
const showAdult = (t: Awaited<ReturnType<typeof setup>>['t'], n: number, shows: boolean) =>
  t.choices.of(t.key(n)).setShowAdult(shows);

describe('the presets', () => {
  it('X6 the presets of US-64 are entries of this list, and nowhere else', async () => {
    const { t, cards, visit, rails } = await setup({
      1: {
        'FR | ACTION': [{ id: '1', name: 'Larkhollow ★9 (2021)', genre: 'action' }],
        'EXAMPLE+': [{ id: '2', name: 'Mossgate (2021)', langTags: ['dub-ar'] }],
      },
    });
    const first = await visit();
    // After the years, before the languages; the dubbed ones with the Arabic entries.
    expect(first.slice(0, 5)).toEqual([...YEARS, 'movie/all/top', 'movie/ar/dubbed']);
    expect(first.filter((id) => id.endsWith('/top'))).toHaveLength(1);

    const rail = rails.movie.open();
    await passing(t, 1_000);
    const { blocks } = railOf(rail);
    const all = blocks.flatMap(({ entries }) => entries);
    const of = (id: string) => all.find(({ category }) => category.id === id);
    const top = of('movie/all/top');
    const dubbed = of('movie/ar/dubbed');
    if (top === undefined || dubbed === undefined) throw new Error('no preset');
    expect(top).toMatchObject({ lists: null, where: { ratingMin: 8 } });
    const best = cards.open(top);
    await passing(t, 1_000);
    expect(cardsNow(t, best)).toEqual(['1:1']);
    const arabic = cards.open(dubbed);
    await passing(t, 1_000);
    expect(cardsNow(t, arabic)).toEqual(['1:2']);
  });

  it('the three years are there at the first opening, and those that nobody has leave at the next', async () => {
    const { t, rails, visit, cards, entry } = await setup({
      1: { 'FR | ACTION': ['Larkhollow (2025)'] },
      2: { 'FR | ACTION': ['Mossgate (2019)'] },
    });
    const rail = rails.movie.open();
    await passing(t, 200);
    expect(idsOn(railOf(rail)).slice(0, 3)).toEqual(YEARS);
    // None leaves while the rail is there, whatever the indexes say.
    await passing(t, 6_000);
    expect(idsOn(railOf(rail)).slice(0, 3)).toEqual(YEARS);
    rail.close();
    expect((await visit()).filter((id) => YEARS.includes(id))).toEqual(['movie/all/2025']);
    const year = cards.open(await entry('movie/all/2025'));
    await passing(t, 1_000);
    expect(cardsNow(t, year)).toHaveLength(1);
  });

  it('leave at the next opening once every account has said that it has none', async () => {
    const { visit, have, t } = await setup(
      { 1: { 'FR | ACTION': ['Larkhollow (2021)'] }, 2: { 'FR | ACTION': ['Mossgate (2021)'] } },
      { indexed: [1] },
    );
    // The second account can't say.
    expect(await visit()).toContain('movie/all/top');
    expect(await visit()).toContain('movie/all/top');
    have.add(2);
    expect(await visit()).toContain('movie/all/top');
    expect(await visit()).not.toContain('movie/all/top');
    expect(JSON.stringify(t.log)).not.toMatch(/movie\/|account-/);
  });

  it('aren’t there without a home server, nor before an account has an index', async () => {
    const panels = { 1: { 'FR | ACTION': ['Larkhollow ★9 (2021)'] } };
    const absent = await setup(panels, { capabilities: null });
    expect(await absent.visit()).toEqual(['movie/fr/action']);
    expect(await absent.visit()).toEqual(['movie/fr/action']);
    expect(absent.questions).toEqual([]);
    closeTitles();
    const none = await setup(panels, { indexed: [] });
    expect(await none.visit()).toEqual(['movie/fr/action']);
    expect(none.questions).toEqual([]);
  });
});

describe('what no list names', () => {
  const panel: Panel = {
    'FR | ACTION': [
      { id: '1', name: 'Larkhollow (2025)', genre: 'comedy' },
      { id: '2', name: 'Mossgate (2019)', genre: 'action' },
    ],
  };

  it('a genre that an index knows is there at the next opening, and no row comes before', async () => {
    const { t, rails, visit, cards, entry } = await setup({ 1: panel });
    const rail = rails.movie.open();
    await passing(t, 200);
    const seen = [railOf(rail)];
    expect(seen[0]?.settled).toBe(true);
    rail.state.subscribe((state) => {
      if (state.s === 'ready') seen.push(state.rail);
    });
    await passing(t, 5_000);
    const before = idsOn(railOf(rail));
    expect(new Set(seen.map((one) => idsOn(one).join())).size).toBe(1);
    expect(before).not.toContain('movie/fr/comedy');
    rail.close();

    expect(await visit()).toEqual([
      'movie/all/2025',
      'movie/fr/new',
      'movie/fr/general',
      'movie/fr/action',
      'movie/fr/comedy',
    ]);
    // Nobody had a film of 2026 or 2024, a rated one, nor one in Arabic or English.
    const comedy = cards.open(await entry('movie/fr/comedy'));
    await passing(t, 1_000);
    expect(cardsNow(t, comedy)).toEqual(['1:1']);
    // A year in one language, which is no row of the rail.
    expect((await entry('movie/fr/2025')).lists).toBeNull();
  });

  it('X6d an index knows of titles marked adult and no list is adult: the adult entry is there', async () => {
    const { t, visit, cards, entry, questions, rails } = await setup({
      1: {
        'FR | ACTION': [{ id: '1', name: 'Larkhollow (2021)', adult: true }, 'Mossgate (2021)'],
      },
    });
    await visit();
    // Hidden: nobody asks.
    expect(questions.some(({ request }) => request.includeAdultItems)).toBe(false);
    expect(await visit()).not.toContain('movie/all/adult');

    await showAdult(t, 1, true);
    expect(await visit()).not.toContain('movie/all/adult');
    const now = await visit();
    expect(now[now.length - 1]).toBe('movie/all/adult');
    const adult = cards.open(await entry('movie/all/adult'));
    await passing(t, 1_000);
    expect(cardsNow(t, adult)).toEqual(['1:1']);

    // Hidden again, while the rail is there: at once.
    const rail = rails.movie.open();
    await passing(t, 500);
    expect(idsOn(railOf(rail))).toContain('movie/all/adult');
    await showAdult(t, 1, false);
    expect(idsOn(railOf(rail))).not.toContain('movie/all/adult');
    await passing(t, 1_000);
    expect(idsOn(railOf(rail))).not.toContain('movie/all/adult');
  });
});

describe('few questions', () => {
  it('an account is asked what nobody has found, one question at a time, and nothing twice', async () => {
    const film = {
      id: '1',
      name: 'Larkhollow ★9 (2025)',
      genre: 'comedy',
      langTags: ['fr'],
    } as const;
    const { t, visit, questions, askedIndexes, answer, rails } = await setup({
      1: { 'FR | ACTION': [film] },
      2: { 'EN | ACTION': [{ id: '2', name: 'Mossgate (2025)' }] },
    });
    let most = 0;
    let open = 0;
    answer.ms = () => {
      open += 1;
      most = Math.max(most, open);
      t.clock.after(20, () => {
        open -= 1;
      });
      return 20;
    };
    await visit();
    expect(most).toBe(1);
    const wheres = (n: number) =>
      questions.filter((one) => one.n === n).map(({ request }) => JSON.stringify(request.where));
    expect(new Set(wheres(1)).size).toBe(wheres(1).length);
    // The first one has a film of 2025 and one that is rated.
    expect(wheres(2)).not.toContain(JSON.stringify({ yearFrom: 2025, yearTo: 2025 }));
    expect(wheres(2)).not.toContain(JSON.stringify({ ratingMin: 8 }));
    expect(wheres(2)).toContain(JSON.stringify({ yearFrom: 2024, yearTo: 2024 }));
    expect(questions.every(({ request }) => request.limit === 1)).toBe(true);
    askedIndexes();
    await visit();
    expect(askedIndexes()).toEqual([]);
    expect(rails.movie.categories(t.id(1))).toHaveLength(1);
  });

  it('accounts with the same lists are asked as one, once an answer was the same', async () => {
    const same: Panel = { 'FR | ACTION': [{ id: '1', name: 'Larkhollow (2025)' }] };
    const { visit, questions } = await setup({ 1: same, 2: same }, { servers: { 2: 1 } });
    await visit();
    const count = (n: number) => questions.filter((one) => one.n === n).length;
    expect(count(1)).toBeGreaterThan(5);
    expect(count(2)).toBeLessThan(count(1) / 2);
  });

  it('one that is silent is asked once in a visit, and the next one after 3 s', async () => {
    const { visit, answer, askedIndexes } = await setup({
      1: panelOfYear(1),
      2: panelOfYear(2),
    });
    answer.ms = (n) => (n === 1 ? 1_000_000 : 20);
    await visit(8_000);
    const those = askedIndexes().map((one) => one.split(' ')[0]);
    expect(those.filter((n) => n === '1')).toHaveLength(1);
    expect(those.filter((n) => n === '2').length).toBeGreaterThan(3);
    expect(await visit()).toContain('movie/all/2025');

    function panelOfYear(n: number): Panel {
      return { 'FR | ACTION': [{ id: String(n), name: `Example ${String(n)} (2025)` }] };
    }
  });

  it('left, the rail asks nothing more', async () => {
    const { t, visit, askedIndexes } = await setup({ 1: { 'FR | ACTION': ['Larkhollow (2025)'] } });
    await visit(100);
    askedIndexes();
    await passing(t, 5_000);
    expect(askedIndexes().length).toBeLessThan(2);
  });
});
