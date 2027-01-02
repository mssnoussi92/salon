// The entries of Salon's rails that only an index knows (US-72 PR 6b; PRD US-72 AC9, AC11, US-64 AC2;
// ADR-0024 §6, §7), over ./indexes.test-support.ts. Invented names and placeholders only.
import { afterEach, describe, expect, it } from 'vitest';
import { setupIndexed, type IndexedOptions } from './indexes.test-support.ts';
import { SALON_READING } from './limits.ts';
import { idsOn } from './salon.test-support.ts';
import { cardsNow, closeTitles, passing, type Panel } from './titles.test-support.ts';
import type { SalonRail, SalonRailVisit } from './types.ts';

afterEach(closeTitles);

const YEARS: readonly string[] = ['movie/all/2026', 'movie/all/2025', 'movie/all/2024'];

async function setup(panels: Readonly<Record<number, Panel>>, o: IndexedOptions = {}) {
  const s = await setupIndexed(panels, { ...o, railAsks: true });
  /** The section is opened, stays open for `ms`, and is left. */
  async function visit(ms = 15_000): Promise<readonly string[]> {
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
    await passing(t, 15_000);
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

describe('what one account has new', () => {
  const panels: Readonly<Record<number, Panel>> = {
    1: { 'FR | ACTION': [{ id: '1', name: 'Larkhollow (2025)', genre: 'comedy' }] },
    2: { 'FR | ACTION': [{ id: '2', name: 'Mossgate (2019)', genre: 'horror' }], 'EN | KIDS': [] },
    3: { 'FR | ACTION': [{ id: '3', name: 'Wickerdale (2018)', genre: 'drama' }] },
  };

  it('an index that is built again, or a first one, takes nothing off the next opening', async () => {
    const { visit, built, have, askedIndexes } = await setup(panels, { indexed: [1, 2] });
    await visit(20_000);
    const before = await visit(20_000);
    expect(before).toEqual(expect.arrayContaining(['movie/fr/comedy', 'movie/fr/horror']));
    askedIndexes();
    for (const n of [1, 2]) {
      built.set(n, 2);
      expect(await visit(20_000)).toEqual(before);
      // That one alone is asked again.
      expect(new Set(askedIndexes())).toEqual(new Set([`${String(n)} 0`]));
      expect(await visit(20_000)).toEqual(before);
    }
    have.add(3);
    expect(await visit(20_000)).toEqual(before);
    expect(new Set(askedIndexes())).toEqual(new Set(['3 0']));
    // The three have an index now: what none of them has leaves, and the drama comes.
    const after = await visit(20_000);
    expect(after).toContain('movie/fr/drama');
    expect(after).not.toContain('movie/all/top');
    expect(after).not.toContain('movie/all/2026');
  });

  it('a list that one of them hides takes nothing of the others', async () => {
    const { t, visit, rails } = await setup(panels);
    await visit(20_000);
    const before = await visit(20_000);
    expect(before).not.toContain('movie/all/2024');
    const kids = rails.movie.categories(t.id(2))[1];
    if (kids === undefined) throw new Error('no list');
    await t.choices.of(t.key(2)).setOverride('movie', kids, 'hide');
    const now = await visit(20_000);
    expect(now).toEqual(before.filter((id) => id !== 'movie/en/kids'));
    expect(await visit(20_000)).toEqual(now);
  });
});

describe('an account whose choices are being read, as at a switch', () => {
  it('a language that only it shows keeps its rows; adult titles go, and are back once it is read', async () => {
    const { t, rails, visit } = await setup({
      1: { 'FR | ACTION': ['Larkhollow (2021)'] },
      2: {
        'EXAMPLE+': [
          { id: '1', name: 'Mossgate (2021)', langTags: ['en'], genre: 'comedy' },
          { id: '2', name: 'Fernmoor (2021)', langTags: ['en'], adult: true },
        ],
      },
    });
    await t.choices.of(t.key(1)).setSelection({ ar: true, fr: true, en: false, sub: false });
    await t.choices.of(t.key(2)).setSelection({ ar: false, fr: false, en: true, sub: false });
    await showAdult(t, 2, true);
    await visit();
    const rail = rails.movie.open();
    await passing(t, 5_000);
    const before = idsOn(railOf(rail));
    expect(before).toEqual(expect.arrayContaining(['movie/en/general', 'movie/all/adult']));

    const seen: (readonly string[])[] = [];
    rail.state.subscribe((state) => {
      if (state.s === 'ready') seen.push(idsOn(state.rail));
    });
    t.use(2);
    // Something has the rail drawn while nobody knows what the second account shows.
    expect(t.choices.of(t.key(2)).state.get().loaded).toBe(false);
    rail.retry();
    expect(seen).toHaveLength(1);
    await passing(t, 5_000);
    const english = before.filter((id) => id.startsWith('movie/en/'));
    for (const ids of seen) expect(ids).toEqual(expect.arrayContaining(english));
    expect(seen.some((ids) => !ids.includes('movie/all/adult'))).toBe(true);
    expect([...idsOn(railOf(rail))].sort()).toEqual([...before].sort());

    // Read, and it doesn't show English any more: the rows go.
    await t.choices.of(t.key(2)).setSelection({ ar: false, fr: true, en: false, sub: false });
    await passing(t, 1_000);
    expect(idsOn(railOf(rail)).filter((id) => id.startsWith('movie/en/'))).toEqual([]);
  });
});

describe('a year that nobody has', () => {
  it('opens empty, and says so: never `loading` for ever', async () => {
    const { t, entry, cards, answer } = await setup({ 1: { 'FR | ACTION': ['Mossgate (2019)'] } });
    const year = await entry('movie/all/2026');
    const visit = cards.open(year);
    await passing(t, 1_000);
    expect(visit.state.get()).toMatchObject({ s: 'ready', rows: [], reading: { rest: 'none' } });
    visit.close();
    cards.forget();
    answer.ms = () => 1_000_000;
    const silent = cards.open(year);
    await passing(t, 5_000);
    expect(silent.state.get().s).toBe('failed');
  });
});

describe('few questions', () => {
  const many = (nameOf: (n: number) => string): Record<number, Panel> =>
    Object.fromEntries(
      Array.from({ length: 22 }, (_, at) => [
        at + 1,
        { 'FR | ACTION': [{ id: String(at + 1), name: nameOf(at + 1), genre: 'action' }] },
      ]),
    );

  it.each([
    ['films of the three years', (n: number) => `Example ${String(n)} (${String(2024 + (n % 3))})`],
    ['old films only', (n: number) => `Example ${String(n)} (2010)`],
  ])(
    '22 accounts with %s: 120 in an opening, 240 a minute, and all is known in the end',
    async (_, nameOf) => {
      const { t, visit, questions } = await setup(many(nameOf));
      const at: number[] = [];
      const first = questions.push.bind(questions);
      questions.push = (...those) => {
        at.push(t.clock.monotonic());
        return first(...those);
      };
      const counts: number[] = [];
      for (let opening = 0; opening < 4; opening += 1) {
        const before = at.length;
        await visit(60_000);
        counts.push(at.length - before);
      }
      expect(Math.max(...counts)).toBeLessThanOrEqual(SALON_READING.railQuestions);
      expect(counts[3]).toBe(0);
      for (const start of at) {
        expect(at.filter((one) => one >= start && one < start + 60_000).length).toBeLessThan(241);
      }
      // Eight for each account.
      expect(at.length).toBeLessThanOrEqual(22 * 8);
    },
  );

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
    await visit(20_000);
    const those = askedIndexes().map((one) => one.split(' ')[0]);
    expect(those.filter((n) => n === '1')).toHaveLength(1);
    expect(those.filter((n) => n === '2').length).toBeGreaterThan(3);
    expect(await visit()).toContain('movie/all/2025');

    function panelOfYear(n: number): Panel {
      return { 'FR | ACTION': [{ id: String(n), name: `Example ${String(n)} (2025)` }] };
    }
  });

  it('a home server that has been asked too often is asked nothing more in that visit', async () => {
    const panel = (n: number): Panel => ({
      'FR | ACTION': [{ id: String(n), name: `Example ${String(n)} (2025)` }],
    });
    const { visit, answer, askedIndexes } = await setup({ 1: panel(1), 2: panel(2), 3: panel(3) });
    answer.perMinute = 2;
    await visit(50_000);
    expect(askedIndexes()).toHaveLength(3);
    answer.perMinute = Infinity;
    await visit();
    expect(askedIndexes().length).toBeGreaterThan(3);
  });

  it('left, the rail asks nothing more', async () => {
    const { t, visit, askedIndexes } = await setup({ 1: { 'FR | ACTION': ['Larkhollow (2025)'] } });
    await visit(500);
    expect(askedIndexes().length).toBeGreaterThan(0);
    await passing(t, 5_000);
    expect(askedIndexes()).toEqual([]);
  });
});
