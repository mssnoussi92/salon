// The cards of an entry by language or by year when somebody answers late, joins, or is asked again
// (US-74; ADR-0024 §6, §6.1; US-71 AC3): the best are in order once all have answered, an index that
// joins is asked, and nothing leaves the screen meanwhile. Invented accounts and indexes only.
import { afterEach, describe, expect, it } from 'vitest';
import {
  cardsNow,
  closeTitles,
  films,
  moved,
  passing,
  randomOf,
  readyIn,
  watch,
  type Panel,
  type Title,
} from '../titles.test-support.ts';
import { cardsOf } from './cards-of.ts';
import { closeOrigins, filmOf, railIn, setupOrigins, showCards } from './origins.test-support.ts';

afterEach(() => {
  closeOrigins();
  closeTitles();
});

const YEAR = 'movie/from/ar/2026';
const TOP = 'movie/from/all/best';

/** `count` Egyptian films of 2026 from the number `from`, each a little less good than the one before. */
const scored = (from: number, count: number, best: number): Title[] =>
  Array.from({ length: count }, (_, at) => filmOf(from + at, 2026, 'egypt', { score: best - at }));
const egyptian = (from: number, count: number, added = 1_000): Title[] =>
  Array.from({ length: count }, (_, at) => filmOf(from + at, 2026, 'egypt', { added: added - at }));
const idsOf = (from: number, count: number): number[] =>
  Array.from({ length: count }, (_, at) => from + at);

/** The entry with the accounts from the second on answering after `ms`. */
async function openLate(panels: Readonly<Record<number, Panel>>, id: string, ms: number) {
  const s = await setupOrigins(panels);
  const rail = await s.open(id);
  s.answer.ms = (n) => (n === 1 ? 20 : ms);
  const visit = s.cards.open(railIn(rail).open.opens);
  const ids = (): number[] => cardsNow(s.t, visit).map((one) => Number(one.split(':')[1]));
  return { ...s, rail, visit, ids, number: () => cardsOf(visit.state.get(), railIn(rail)) };
}

describe('the best, when an index answers late', () => {
  it('take their places at once while nobody is among the cards', async () => {
    const { t, ids, number } = await openLate(
      { 1: { 'AR | FILMS': scored(1, 5, 800) }, 2: { 'AR | CINEMA': scored(50, 2, 900) } },
      TOP,
      600,
    );
    await passing(t, 500);
    expect(ids()).toEqual([1, 2, 3, 4, 5]);
    expect(number()).toEqual({ count: 5, isWhole: false });
    await passing(t, 500);
    expect(ids()).toEqual([50, 51, 1, 2, 3, 4, 5]);
    expect(number()).toEqual({ count: 7, isWhole: true });
  });

  it('wait while the person is among the cards, and the list isn’t whole before', async () => {
    const { t, visit, ids, number } = await openLate(
      {
        1: { 'AR | FILMS': scored(1, 5, 800) },
        2: { 'AR | CINEMA': [...scored(50, 2, 900), ...scored(60, 1, 797.5)] },
      },
      TOP,
      600,
    );
    await passing(t, 500);
    visit.hold(3);
    await passing(t, 1_000);
    expect(ids()).toEqual([1, 2, 3, 60, 4, 5]);
    expect(readyIn(visit).waiting).toBe(2);
    expect(number()).toEqual({ count: 6, isWhole: false });
    visit.settle();
    expect(ids()).toEqual([50, 51, 1, 2, 3, 60, 4, 5]);
    expect(number()).toEqual({ count: 8, isWhole: true });
  });

  it('are among the 500, however far down the person was', async () => {
    const { t, visit, ids, number } = await openLate(
      {
        1: { 'AR | FILMS': scored(1, 600, 5_000) },
        2: { 'AR | CINEMA': scored(1_001, 100, 9_000) },
      },
      TOP,
      2_500,
    );
    await passing(t, 500);
    const seen = watch(visit);
    for (let count = 40; count <= 520; count += 40) {
      visit.hold(Math.min(count, ids().length));
      await passing(t, 300);
    }
    expect(moved(seen)).toBeUndefined();
    expect(ids()).toEqual(idsOf(1, 500));
    expect(number()).toEqual({ count: 500, isWhole: false });
    visit.settle();
    await passing(t, 500);
    expect(ids()).toEqual([...idsOf(1_001, 100), ...idsOf(1, 400)]);
    expect(number()).toEqual({ count: 500, isWhole: true });
  });

  it.each(Array.from({ length: 12 }, (_, seed) => seed))(
    'whatever the person does meanwhile, they are in order at the end (run %i)',
    async (seed) => {
      const random = randomOf(seed + 1);
      const upTo = (most: number): number => Math.floor(random() * most);
      const score = new Map<number, number>();
      const panelOf = (from: number): Panel => ({
        'AR | FILMS': Array.from({ length: 1 + upTo(160) }, (_, at): Title => {
          const own = 1 + upTo(900) + (from + at) / 10_000;
          score.set(from + at, own);
          return filmOf(from + at, 2026, 'egypt', { score: own });
        }),
      });
      const s = await setupOrigins({ 1: panelOf(1), 2: panelOf(1_001), 3: panelOf(2_001) });
      const rail = await s.open(TOP);
      s.answer.ms = () => upTo(2_500);
      const visit = s.cards.open(railIn(rail).open.opens);
      const seen = watch(visit);
      let held = 0;
      const wrong: string[] = [];
      for (let step = 0; step < 14; step += 1) {
        const from = seen.length - 1;
        await passing(s.t, upTo(600));
        const drawn = seen.slice(from).flatMap((one) => (one.s === 'ready' ? [one.rows] : []));
        for (const rows of drawn.slice(1)) {
          const isStill = rows.slice(0, held).every(({ key }, at) => key === drawn[0]?.[at]?.key);
          if (!isStill) wrong.push(`moved at ${String(step)}`);
        }
        const now = visit.state.get();
        if (now.s !== 'ready' || random() < 0.25) {
          held = 0;
          visit.settle();
        } else {
          held = Math.min(now.rows.length, held + upTo(60));
          visit.hold(held);
        }
        if (cardsOf(visit.state.get(), railIn(rail)).isWhole && visit.state.get().s === 'ready') {
          const ids = cardsNow(s.t, visit).map((one) => Number(one.split(':')[1]));
          const best = [...score.keys()].sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0));
          if (ids.join() !== best.slice(0, 500).join()) wrong.push(`whole at ${String(step)}`);
        }
      }
      await passing(s.t, 3_000);
      s.answer.ms = () => 20;
      visit.settle();
      for (let count = 0; count <= 520; count += 40) {
        visit.hold(Math.min(count, readyIn(visit).rows.length));
        await passing(s.t, 400);
      }
      visit.settle();
      await passing(s.t, 3_000);
      const best = [...score.keys()].sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0));
      expect(cardsNow(s.t, visit).map((one) => Number(one.split(':')[1]))).toEqual(
        best.slice(0, 500),
      );
      expect(cardsOf(visit.state.get(), railIn(rail)).isWhole).toBe(true);
      expect(wrong).toEqual([]);
    },
  );
});

describe('with one account', () => {
  const PANEL: Panel = {
    'AR | FILMS': [filmOf(1, 2026, 'egypt', { score: 800, added: 3 })],
    'AR | FILMS 4K': [
      { ...(filmOf(1, 2026, 'egypt', { score: 800, added: 4 }) as object), id: '91' } as Title,
      filmOf(2, 2026, 'egypt', { score: 900, added: 1 }),
    ],
  };
  it.each(['saved', 'chosen of two'])(
    '%s, a title is among the best once; elsewhere each copy is a card',
    async (which) => {
      const isChosen = which === 'chosen of two';
      const { t, openEntry } = await setupOrigins({
        1: PANEL,
        ...(isChosen ? { 2: { 'AR | CINEMA': scored(50, 2, 950) } } : {}),
      });
      if (isChosen) await t.view.chooseAccount(t.id(1));
      const best = await openEntry(TOP);
      expect(cardsNow(t, best.visit)).toEqual(['1:2', '1:1 1:91']);
      expect(best.number()).toEqual({ count: 2, isWhole: true });
      best.visit.close();
      best.rail.close();
      const year = await openEntry(YEAR);
      expect(cardsNow(t, year.visit)).toEqual(['1:91', '1:1', '1:2']);
    },
  );
});

describe('an index that joins', () => {
  const DECADE = 'movie/from/ar/2010-2019';
  const BY_NAME: Panel = { 'AR | EGYPT 2019': films(600, 2) };
  const LATER: Panel = {
    'AR | CINEMA': [filmOf(50, 2019, 'egypt', { added: 9 }), filmOf(51, 2019, 'egypt')],
  };

  it('an entry that the lists opened is asked, and its titles are there', async () => {
    const s = await setupOrigins(
      { 1: { 'AR | FILMS': egyptian(1, 2) }, 2: BY_NAME, 3: LATER },
      { indexed: [1, 3] },
    );
    s.t.transport.pace = (n) => (n === 3 ? 3_000 : 0);
    const rail = await s.open(DECADE, 2_000);
    const visit = showCards(s, rail);
    await passing(s.t, 500);
    expect(cardsNow(s.t, visit())).toEqual(['2:600', '2:601']);
    visit().hold(2);
    const seen = watch(visit());
    await passing(s.t, 4_000);
    expect(moved(seen)).toBeUndefined();
    expect(cardsNow(s.t, visit())).toEqual(['2:600', '2:601', '3:50', '3:51']);
    visit().settle();
    expect(cardsNow(s.t, visit())).toEqual(['3:50', '3:51', '2:600', '2:601']);
  });

  it('an entry that has failed is asked, and its titles are there', async () => {
    const s = await setupOrigins({ 1: { 'AR | FILMS': egyptian(1, 2) }, 2: LATER });
    await s.t.view.chooseAccount(s.t.id(1));
    const rail = await s.open('movie/from/ar/all');
    s.answer.ms = (n) => (n === 1 ? 60_000 : 20);
    const visit = showCards(s, rail);
    await passing(s.t, 3_500);
    expect(visit().state.get().s).toBe('failed');
    await s.t.view.chooseAll();
    await passing(s.t, 1_500);
    expect(cardsNow(s.t, visit())).toEqual(['2:50', '2:51']);
    expect(cardsOf(visit().state.get(), railIn(rail)).isWhole).toBe(false);
  });
});

describe('what is there stays while somebody is asked again', () => {
  const PANELS: Readonly<Record<number, Panel>> = {
    1: { 'AR | FILMS': egyptian(1, 3) },
    2: { 'AR | EGYPT 2026': films(500, 60) },
    3: { 'AR | CINEMA': egyptian(50, 2, 2_000) },
  };
  const lengths = (seen: ReturnType<typeof watch>): number[] =>
    seen.map((one) => (one.s === 'ready' ? one.rows.length : 0));

  it.each([63, 0])('by Try again at the foot, with %i cards held', async (held) => {
    const { t, open, cards, answer } = await setupOrigins(PANELS, { indexed: [1, 3] });
    const rail = await open(YEAR);
    answer.ms = (n) => (n === 3 ? 60_000 : 20);
    const visit = cards.open(railIn(rail).open.opens);
    for (let at = 0; at < 20; at += 1) {
      await passing(t, 300);
      visit.hold(63);
    }
    visit.hold(held);
    const before = cardsNow(t, visit);
    expect(before).toHaveLength(63);
    expect(readyIn(visit).notes).toHaveLength(1);
    answer.ms = () => 200;
    const seen = watch(visit);
    visit.retry();
    await passing(t, 1_000);
    visit.hold(63);
    await passing(t, 1_000);
    expect(Math.min(...lengths(seen))).toBe(63);
    expect(moved(seen)).toBeUndefined();
    expect(cardsNow(t, visit)).toEqual([...before, '3:50', '3:51']);
    expect(readyIn(visit).notes).toEqual([]);
    visit.settle();
    expect(cardsNow(t, visit)).toEqual([...before.slice(0, 3), '3:50', '3:51', ...before.slice(3)]);
  });

  it('left and opened again, until nobody is among them; but not what was hidden meanwhile', async () => {
    const s = await setupOrigins(PANELS, { indexed: [1, 3] });
    const { t, cards, answer } = s;
    const rail = await s.open(YEAR);
    answer.ms = (n) => (n === 3 ? 60_000 : 20);
    const { opens } = railIn(rail).open;
    let visit = cards.open(opens);
    for (let at = 0; at < 20; at += 1) {
      await passing(t, 300);
      visit.hold(63);
    }
    const before = cardsNow(t, visit);
    answer.ms = () => 20;
    visit.retry();
    await passing(t, 1_000);
    const last = [...before, '3:50', '3:51'];
    expect(cardsNow(t, visit)).toEqual(last);
    visit.close();
    visit = cards.open(opens);
    expect(cardsNow(t, visit)).toEqual(last);
    visit.hold(60);
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(last);
    visit.close();
    const [list] = s.rails.movie.categories(t.id(2));
    await t.choices.of(t.key(2)).setOverride('movie', list as never, 'hide');
    visit = cards.open(opens);
    const seen = watch(visit);
    await passing(t, 1_000);
    const drawn = seen.flatMap((one) => (one.s === 'ready' ? one.rows : []));
    expect(drawn.filter(({ sources: [{ accountId }] }) => accountId === t.id(2))).toEqual([]);
    expect([...cardsNow(t, visit)].sort()).toEqual(['1:1', '1:2', '1:3', '3:50', '3:51']);
  });

  it('by an account that joined while the entry was left', async () => {
    const s = await setupOrigins(PANELS, { indexed: [1, 3] });
    const { t } = s;
    t.transport.pace = (n) => (n === 3 ? 4_000 : 0);
    const rail = await s.open(YEAR, 1_000);
    let visit = s.cards.open(railIn(rail).open.opens);
    for (let at = 0; at < 10; at += 1) {
      await passing(t, 200);
      visit.hold(63);
    }
    const before = cardsNow(t, visit);
    expect(before).toHaveLength(63);
    visit.close();
    await passing(t, 9_000);
    visit = s.cards.open(railIn(rail).open.opens);
    const seen = watch(visit);
    visit.hold(63);
    await passing(t, 1_000);
    expect(Math.min(...lengths(seen))).toBe(63);
    expect(cardsNow(t, visit)).toEqual([...before, '3:50', '3:51']);
  });

  it('by an account that joins; what the household hides then goes at once', async () => {
    const s = await setupOrigins(PANELS, { indexed: [1, 3] });
    const { t } = s;
    t.transport.pace = (n) => (n === 3 ? 3_000 : 0);
    const rail = await s.open(YEAR, 1_000);
    const visit = showCards(s, rail);
    for (let at = 0; at < 10; at += 1) {
      await passing(t, 200);
      visit().hold(63);
    }
    const before = cardsNow(t, visit());
    expect(before).toHaveLength(63);
    const seen = watch(visit());
    await passing(t, 7_000);
    expect(Math.min(...lengths(seen))).toBe(63);
    expect(moved(seen)).toBeUndefined();
    expect(cardsNow(t, visit())).toEqual([...before, '3:50', '3:51']);
    const [list] = s.rails.movie.categories(t.id(2));
    await t.choices.of(t.key(2)).setOverride('movie', list as never, 'hide');
    await passing(t, 500);
    expect(cardsNow(t, visit())).toEqual(['1:1', '1:2', '1:3', '3:50', '3:51']);
  });
});

describe('after Try again', () => {
  it('back at the top, the late films come first, also with more pages below', async () => {
    const { t, visit, ids, answer } = await openLate(
      { 1: { 'AR | FILMS': egyptian(1, 400) }, 2: { 'AR | CINEMA': egyptian(1_001, 5, 5_000) } },
      YEAR,
      60_000,
    );
    await passing(t, 4_000);
    visit.hold(50);
    await passing(t, 500);
    expect(readyIn(visit).notes).toHaveLength(1);
    const before = ids();
    answer.ms = () => 20;
    visit.retry();
    await passing(t, 500);
    expect(ids().slice(0, before.length)).toEqual(before);
    visit.settle();
    visit.hold(0);
    await passing(t, 500);
    expect(readyIn(visit).reading.rest).toBe('below');
    expect(ids().length).toBeGreaterThanOrEqual(before.length);
    expect(ids().slice(0, 45)).toEqual([...idsOf(1_001, 5), ...idsOf(1, 40)]);
    for (let count = 40; count <= 440; count += 40) {
      visit.hold(Math.min(count, ids().length));
      await passing(t, 300);
    }
    expect(ids()).toEqual([...idsOf(1_001, 5), ...idsOf(1, 400)]);
  });

  it.each(Array.from({ length: 12 }, (_, seed) => seed))(
    'back at the top of a long entry, the newest are first, whoever was late (run %i)',
    async (seed) => {
      const random = randomOf(seed + 500);
      const upTo = (most: number): number => Math.floor(random() * most);
      const added = new Map<string, number>();
      const panelOf = (n: number): Panel => ({
        'AR | FILMS': Array.from({ length: 220 + upTo(60) }, (_, at): Title => {
          const id = n * 1_000 + at;
          const day = 1 + upTo(5_000) + id / 10_000;
          added.set(`${String(n)}:${String(id)}`, day);
          return filmOf(id, 2026, 'egypt', { added: day });
        }),
      });
      const s = await setupOrigins({ 1: panelOf(1), 2: panelOf(2), 3: panelOf(3) });
      const { t, answer, cards } = s;
      const rail = await s.open(YEAR);
      const silent = new Set([1 + upTo(3), 1 + upTo(3)]);
      if (silent.size === 2 && random() < 0.5) silent.delete([...silent][0] ?? 0);
      answer.ms = (n) => (silent.has(n) ? 60_000 : 20 + upTo(300));
      const visit = cards.open(railIn(rail).open.opens);
      await passing(t, 4_000);
      visit.hold(10 + upTo(60));
      await passing(t, upTo(600));
      silent.clear();
      visit.retry();
      const seen = watch(visit);
      await passing(t, upTo(1_000));
      visit.settle();
      visit.hold(0);
      await passing(t, 2_000);
      // One that answered after that waits: the first 40 stay for it (ADR-0024 §6).
      visit.settle();
      await passing(t, 500);
      const counts = seen.map((one) => (one.s === 'ready' ? one.rows.length : 0));
      expect(counts.every((count, at) => at === 0 || count >= (counts[at - 1] ?? 0))).toBe(true);
      const newest = [...added.keys()].sort((a, b) => (added.get(b) ?? 0) - (added.get(a) ?? 0));
      expect(cardsNow(t, visit).slice(0, 40)).toEqual(newest.slice(0, 40));
    },
  );

  it('an account that has an index by now is asked, and the number is right', async () => {
    const s = await setupOrigins(
      { 1: { 'AR | FILMS': egyptian(1, 5) }, 2: { 'AR | CINEMA': egyptian(50, 3, 500) } },
      { indexed: [1] },
    );
    const rail = await s.open(YEAR);
    const visit = showCards(s, rail);
    await passing(s.t, 500);
    expect(cardsOf(visit().state.get(), railIn(rail))).toEqual({ count: 5, isWhole: false });
    s.have.add(2);
    rail.retry();
    visit().retry();
    await passing(s.t, 1_000);
    expect(railIn(rail).byNames).toEqual([]);
    expect(cardsNow(s.t, visit())).toHaveLength(8);
    expect(cardsOf(visit().state.get(), railIn(rail))).toEqual({ count: 8, isWhole: true });
  });

  it.each([YEAR, TOP])(
    'in %s it isn’t whole while the account is asked, and its note is back when it is silent again',
    async (id) => {
      const { t, visit, number, answer } = await openLate(
        { 1: { 'AR | FILMS': scored(1, 5, 800) }, 2: { 'AR | CINEMA': scored(50, 2, 900) } },
        id,
        60_000,
      );
      await passing(t, 4_000);
      expect(readyIn(visit).notes).toHaveLength(1);
      visit.retry();
      expect(readyIn(visit).notes).toEqual([]);
      expect(number()).toEqual({ count: 5, isWhole: false });
      await passing(t, 1_000);
      expect(number()).toEqual({ count: 5, isWhole: false });
      await passing(t, 3_000);
      expect(readyIn(visit).notes).toHaveLength(1);
      expect(readyIn(visit).reading.rest).toBe('none');
      answer.ms = () => 20;
      visit.retry();
      await passing(t, 1_000);
      expect(number()).toEqual({ count: 7, isWhole: true });
    },
  );
});

describe('whatever happens to an entry that is open', () => {
  const FILMS: Readonly<Record<number, Panel>> = {
    1: { 'AR | FILMS': egyptian(1, 50) },
    2: { 'AR | EGYPT 2026': films(500, 30), 'AR | EGYPT FILMS 2026': films(600, 30) },
    3: { 'AR | CINEMA': [...egyptian(1_001, 20, 2_000), ...egyptian(1_101, 20, 980)] },
    4: { 'AR | CINEMA': egyptian(2_001, 30, 990) },
  };
  const ALL = [
    ...idsOf(1, 50).map((id) => `1:${String(id)}`),
    ...[...idsOf(500, 30), ...idsOf(600, 30)].map((id) => `2:${String(id)}`),
    ...[...idsOf(1_001, 20), ...idsOf(1_101, 20)].map((id) => `3:${String(id)}`),
    ...idsOf(2_001, 30).map((id) => `4:${String(id)}`),
  ];

  it.each(Array.from({ length: 12 }, (_, seed) => seed))(
    'no card among those passed moves or goes, and all are there in the end (run %i)',
    async (seed) => {
      const random = randomOf(seed + 100);
      const upTo = (most: number): number => Math.floor(random() * most);
      const s = await setupOrigins(FILMS, { indexed: [1, 3, 4] });
      const { t } = s;
      const late = new Map([3, 4].map((n) => [n, upTo(4_000)]));
      t.transport.pace = (n) => late.get(n) ?? 0;
      const rail = await s.open(YEAR, 1_000);
      const silent = new Set<number>();
      s.answer.ms = (n) => (silent.has(n) ? 60_000 : 20 + upTo(600));
      s.answer.retryAfterMs = () => 1_000 * (1 + upTo(3));
      const visit = showCards(s, rail);
      let held = 0;
      let last: readonly string[] = [];
      const wrong: string[] = [];
      const see = (what: string): void => {
        const now = visit().state.get();
        const cards = now.s === 'ready' ? now.rows : [];
        const shown = cards.map(({ key, sources: [{ itemKey }] }) => `${key} ${itemKey}`);
        if (new Set(shown).size !== shown.length) wrong.push(`twice: ${what}`);
        if (shown.length < last.length) wrong.push(`fewer: ${what}`);
        if (shown.slice(0, held).join() !== last.slice(0, held).join())
          wrong.push(`moved: ${what}`);
        last = shown;
      };
      visit().state.subscribe(() => see('by itself'));
      see('first');
      for (let step = 0; step < 24; step += 1) {
        const what = ['down', 'down', 'top', 'retry', 'silent', 'often', 'wait'][upTo(7)] ?? '';
        if (what === 'down') {
          held = Math.min(last.length, held + upTo(50));
          visit().hold(held);
        } else if (what === 'top') {
          held = 0;
          visit().settle();
          visit().hold(0);
        } else if (what === 'retry') {
          visit().retry();
        } else if (what === 'silent') {
          const n = [1, 3, 4][upTo(3)] ?? 1;
          if (!silent.delete(n)) silent.add(n);
        } else if (what === 'often') {
          s.answer.perMinute = s.answer.perMinute === Infinity ? upTo(4) : Infinity;
        }
        see(what);
        await passing(t, upTo(900));
      }
      silent.clear();
      s.answer.perMinute = Infinity;
      await passing(t, 7_000);
      visit().retry();
      for (let count = 0; count <= 200; count += 40) {
        held = Math.min(last.length, Math.max(held, count));
        visit().hold(held);
        await passing(t, 1_000);
      }
      expect(wrong).toEqual([]);
      expect([...cardsNow(t, visit())].sort()).toEqual([...ALL].sort());
      held = 0;
      visit().settle();
      await passing(t, 1_000);
      expect([...cardsNow(t, visit())].sort()).toEqual([...ALL].sort());
      expect(
        cardsNow(t, visit())
          .slice(-60)
          .every((one) => one.startsWith('2:')),
      ).toBe(true);
    },
  );
});

describe('twenty accounts whose lists are known one after another', () => {
  it('have one first page each', async () => {
    const panels = Object.fromEntries(
      idsOf(1, 20).map((n) => [n, { 'AR | FILMS': egyptian(n * 100, 3, n * 10) }]),
    );
    const s = await setupOrigins(panels);
    s.t.transport.pace = (n) => n * 60;
    const rail = await s.open(YEAR, 300);
    const visit = showCards(s, rail);
    await passing(s.t, 8_000);
    for (const count of [40, 60]) {
      visit().hold(count);
      await passing(s.t, 300);
    }
    expect(cardsNow(s.t, visit())).toHaveLength(60);
    expect(cardsOf(visit().state.get(), railIn(rail))).toEqual({ count: 60, isWhole: true });
    const firsts = s.questions.filter(({ request }) => request.offset === 0);
    expect(firsts.map(({ n }) => n).sort((a, b) => a - b)).toEqual(idsOf(1, 20));
  });
});
