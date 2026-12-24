// The smart categories of each rail (US-64 AC2, AC3; DESIGN.md §6, §7; PR 4 of §12: T1 to T4).
// Placeholders and invented names only.
import { describe, expect, it } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import type { Category, SmartKind } from '../../domain/index.ts';
import { failingWrites } from '../accounts/accounts.test-support.ts';
import { EXPIRED } from '../sources/accounts-view.test-support.ts';
import { openPresetHousehold } from './household.ts';
import { createSmartRails, type SmartRails } from './rails.ts';
import { createSmartSetting } from './setting.ts';
import { ownOf, setupHousehold, showing } from './smart.test-support.ts';
import type { SmartEntry } from './types.ts';

async function setup(options?: Parameters<typeof setupHousehold>[0], isFull = false) {
  const t = await setupHousehold(options);
  const db = isFull ? failingWrites(t.db, 'settings') : t.db;
  const setting = createSmartSetting({ db, clock: t.clock, log: t.log });
  const household = await openPresetHousehold(t);
  const rails = createSmartRails({ ...t, setting, household: household.value });
  return { ...t, setting, rails };
}

const idsOf = (rails: SmartRails, kind: SmartKind): string[] =>
  rails.entries[kind].get().map(({ id }) => id);
const entry = (rails: SmartRails, id: string): SmartEntry => {
  const { movie, series } = rails.entries;
  const found = [...movie.get(), ...series.get()].find((one) => one.id === id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
};

describe('the entries of a rail', () => {
  it('T1 the entries are the presets of the household’s languages, then its own', async () => {
    const t = await setup({ shows: { 1: 'FR', 2: 'AR', 3: 'FR' } });
    await t.setting.save({
      own: [ownOf('a'), ownOf('b', { kind: 'series' }), ownOf('c')],
      hidden: [],
    });
    expect(idsOf(t.rails, 'movie')).toEqual([
      'movies-top',
      'movies-recent-fr',
      'movies-dub-ar',
      'own-a',
      'own-c',
    ]);
    expect(idsOf(t.rails, 'series')).toEqual(['series-top', 'series-dub-ar', 'own-b']);
    // The screens name a preset; the household named its own.
    expect(entry(t.rails, 'movies-top').name).toBeNull();
    expect(entry(t.rails, 'own-a')).toEqual(ownOf('a'));
  });

  it('T1b offers nothing in a language that the household listens to and no account shows', async () => {
    const t = await setup({ shows: { 1: 'EN', 2: 'EN', 3: 'EN SUB' } });
    expect(idsOf(t.rails, 'movie')).toEqual(['movies-top', 'movies-recent-en']);
    expect(idsOf(t.rails, 'series')).toEqual(['series-top']);
  });

  it('T2 a hidden preset isn’t there', async () => {
    const t = await setup();
    await t.setting.save({ own: [], hidden: ['movies-top', 'series-dub-ar'] });
    expect(idsOf(t.rails, 'movie')).toEqual(['movies-recent-fr', 'movies-dub-ar']);
    expect(idsOf(t.rails, 'series')).toEqual(['series-top']);
    await t.setting.save({ own: [], hidden: [] });
    expect(idsOf(t.rails, 'movie')).toContain('movies-top');
  });

  it('T3 the rail that is open never changes by itself', async () => {
    const t = await setup({ shows: { 1: 'FR', 2: 'AR', 3: 'FR' } });
    t.rails.opened('movie');
    const before = t.rails.entries.movie.get();
    let changes = 0;
    t.rails.entries.movie.subscribe(() => (changes += 1));

    // Arabic goes with the account that had it, and nobody has a film for the first one.
    t.session.answer(2, EXPIRED);
    await flush();
    const top = entry(t.rails, 'movies-top');
    t.rails.answered(
      top,
      [1, 3].map((n) => ({ accountId: t.session.id(n), total: 0 })),
    );
    expect(t.rails.entries.movie.get()).toBe(before);
    expect(changes).toBe(0);

    t.rails.opened('movie');
    expect(idsOf(t.rails, 'movie')).toEqual(['movies-recent-fr']);
    // Each section on its own.
    expect(idsOf(t.rails, 'series')).toEqual(['series-top', 'series-dub-ar']);
    t.rails.opened('series');
    expect(idsOf(t.rails, 'series')).toEqual(['series-top']);
  });

  it('T3b what the household does to it shows at once, and an opening that changes nothing says nothing', async () => {
    const t = await setup();
    const seen: number[] = [];
    t.rails.entries.movie.subscribe((entries) => seen.push(entries.length));
    t.rails.opened('movie');
    await t.setting.save({ own: [ownOf('b', { kind: 'series' })], hidden: ['series-top'] });
    expect(seen).toEqual([]);
    await t.setting.save({ own: [ownOf('a')], hidden: ['movies-top', 'movies-dub-ar'] });
    expect(seen).toEqual([2]);
  });

  it('T4 a change that couldn’t be stored rejects, and the entries are as before', async () => {
    const t = await setup({}, true);
    const before = idsOf(t.rails, 'movie');
    const saved = t.setting.save({ own: [ownOf('a')], hidden: ['movies-top'] });
    expect(idsOf(t.rails, 'movie')).toEqual(['movies-recent-fr', 'movies-dub-ar', 'own-a']);
    await expect(saved).rejects.toMatchObject({
      error: { code: 'STORAGE_FULL', op: 'save-settings' },
    });
    expect(idsOf(t.rails, 'movie')).toEqual(before);
  });
});

describe('a preset without a title (DESIGN.md §6)', () => {
  /** The accounts' answers for `id`, as `{ 1: 0, 2: 40 }`. */
  const answer = (
    t: Awaited<ReturnType<typeof setup>>,
    id: string,
    totals: Readonly<Record<number, number>>,
  ): void => {
    const counts = Object.entries(totals).map(([n, total]) => ({
      accountId: t.session.id(Number(n)),
      total,
    }));
    t.rails.answered(entry(t.rails, id), counts);
  };
  const offers = (t: Awaited<ReturnType<typeof setup>>, id: string): boolean => {
    const kind = id.startsWith('movies') ? 'movie' : 'series';
    t.rails.opened(kind);
    return idsOf(t.rails, kind).includes(id);
  };
  const DUB = 'movies-dub-ar';
  /** Each of the three has answered that it has none. */
  const emptied = async () => {
    const t = await setup();
    answer(t, DUB, { 1: 0, 2: 0, 3: 0 });
    return t;
  };

  it('T2b one without a title leaves at the next opening once every account that takes part has answered 0, and stays while one has no index, failed or wasn’t asked', async () => {
    const t = await setup();
    // Account 3 isn't among those that answered: no index, no answer, or not asked.
    answer(t, DUB, { 1: 0, 2: 0 });
    expect(offers(t, DUB)).toBe(true);
    answer(t, DUB, {});
    expect(offers(t, DUB)).toBe(true);
    answer(t, DUB, { 1: 0, 2: 1, 3: 0 });
    expect(offers(t, DUB)).toBe(true);

    answer(t, DUB, { 1: 0, 2: 0, 3: 0 });
    expect(idsOf(t.rails, 'movie')).toContain(DUB);
    expect(offers(t, DUB)).toBe(false);
    expect(offers(t, 'movies-top')).toBe(true);
    expect(offers(t, 'series-dub-ar')).toBe(true);
  });

  it('T2b not when one of them answers meanwhile that it has some: it was asked again', async () => {
    const t = await emptied();
    answer(t, DUB, { 3: 2 });
    expect(offers(t, DUB)).toBe(true);
  });

  it('T2b also of the one account chosen, and never one of the household’s own', async () => {
    const t = await setup();
    t.isAll.set(false);
    await t.setting.save({ own: [ownOf('a')], hidden: [] });
    answer(t, DUB, { 1: 0 });
    answer(t, 'own-a', { 1: 0 });
    expect(offers(t, DUB)).toBe(false);
    expect(idsOf(t.rails, 'movie')).toContain('own-a');
    // All accounts is another question.
    t.isAll.set(true);
    expect(offers(t, DUB)).toBe(true);
  });

  it('T2c it is offered again once an account, the `builtAt` of an index or what a library shows is another one', async () => {
    const another = await emptied();
    another.session.save([{ n: 1 }, { n: 2 }, { n: 4 }]);
    another.built(4);
    expect(offers(another, DUB)).toBe(true);

    const rebuilt = await emptied();
    rebuilt.built(2, rebuilt.clock.now() + 1);
    expect(offers(rebuilt, DUB)).toBe(true);

    const shows = await emptied();
    await shows.choices(3).setSelection(showing('AR'));
    await flush();
    expect(offers(shows, DUB)).toBe(true);

    const ticked = await emptied();
    const concerts = { kind: 'movie', id: '7', name: 'Concerts', order: 0, adult: false } as const;
    await ticked.choices(3).setOverride('movie', { ...concerts, langTags: ['ar'] }, 'hide');
    await flush();
    expect(offers(ticked, DUB)).toBe(true);

    const adult = await emptied();
    await adult.choices(2).setShowAdult(true);
    await flush();
    expect(offers(adult, DUB)).toBe(true);
  });

  it('T2c also when a category goes from hidden to shown, and nothing else changes', async () => {
    const t = await setup();
    const category = { kind: 'movie', id: '7', name: 'Concerts', order: 0, adult: false } as const;
    const concerts: Category = { ...category, langTags: ['ar'] };
    await t.choices(3).setOverride('movie', concerts, 'hide');
    await flush();
    answer(t, DUB, { 1: 0, 2: 0, 3: 0 });
    expect(offers(t, DUB)).toBe(false);
    await t.choices(3).setOverride('movie', concerts, 'show');
    await flush();
    expect(offers(t, DUB)).toBe(true);
  });

  it('T2c not for a switch that only puts the ticks of a library in another order', async () => {
    const t = await setup();
    for (const id of ['9', '3']) {
      const category = {
        kind: 'movie',
        id,
        name: `Concerts ${id}`,
        order: 0,
        adult: false,
      } as const;
      await t.choices(1).setOverride('movie', { ...category, langTags: ['ar'] }, 'hide');
    }
    await flush();
    const ticks = () =>
      t
        .choices(1)
        .state.get()
        .overrides.movie.map((one) => one.categoryId);
    expect(ticks()).toEqual(['9', '3']);
    answer(t, DUB, { 1: 0, 2: 0, 3: 0 });
    expect(offers(t, DUB)).toBe(false);

    await t.session.activate(t.session.id(2));
    await t.choices(1).ready();
    await flush();
    expect(ticks()).toEqual(['3', '9']);
    expect(offers(t, DUB)).toBe(false);
  });

  it('T2c not for what changes none of them: another account in use, a check, a channel hidden', async () => {
    const t = await emptied();
    await t.session.activate(t.session.id(2));
    await flush();
    t.session.answer(3, { ...EXPIRED, state: 'active' });
    const news = { kind: 'live', id: '7', name: 'News', order: 0, adult: false } as const;
    await t.choices(3).setOverride('live', { ...news, langTags: ['ar'] }, 'hide');
    await flush();
    expect(offers(t, DUB)).toBe(false);
  });
});
