// Salon's rail while the accounts answer (US-72 PR 2b; ADR-0024 §2, §7), over the real data runtime
// behind the in-process RPC, the pool, the accounts' turns, each library's choices and a real
// salon-library (../sources/grouped-live.test-support.ts). Invented names and placeholders only.
import { afterEach, describe, expect, it } from 'vitest';
import { flush, NOW } from '../../data/catalogue.test-support.ts';
import {
  createCategoryReader,
  libraryKeyOf,
  sourceKeyOf,
  type SalonCategoryId,
} from '../../domain/index.ts';
import { HOUR } from '../accounts/accounts.test-support.ts';
import { createSmartSetting } from '../smart/setting.ts';
import { lateTagger } from '../sources/finder.test-support.ts';
import {
  notesIn,
  railOf,
  rowsIn,
  setupGrouped,
  type GroupedSetup,
  type TestGrouped,
} from '../sources/grouped-live.test-support.ts';
import { createSalonChoices } from './choices.ts';
import { entryIn } from './entries.ts';
import { SALON_READING } from './limits.ts';
import { createSalonRails } from './rails.ts';
import { entryOn, idsOn, namesIn } from './salon.test-support.ts';
import type { SalonRail, SalonRails, SalonRailVisit } from './types.ts';

const { drawEveryMs, firstAnswerMs, secondAnswerMs, railSettlesAfterMs, railSettlesAtMostMs } =
  SALON_READING;

type Lists = Readonly<Record<number, readonly string[]>>;

let current: { readonly t: TestGrouped; readonly rails: SalonRails[] } | undefined;

afterEach(() => {
  // AGENTS.md rule 5: a rail asks for names of categories, never for a whole catalogue.
  const whole = current?.t.transport.requests.filter((request) => request.whole) ?? [];
  for (const rails of current?.rails ?? []) rails.dispose();
  current?.t.close();
  current = undefined;
  if (whole.length > 0) throw new Error(`a whole catalogue was listed: ${whole[0]?.call ?? ''}`);
});

/** Each account's panel has its lists of channels, `<n>01` the first, one channel in each. */
async function setup(lists: Lists, o: Omit<GroupedSetup, 'answer'> = {}) {
  const now: Record<number, readonly string[]> = { ...lists };
  const t = await setupGrouped({
    accounts: Object.keys(lists).map(Number),
    tagger: createCategoryReader(),
    ...o,
    answer: (n, action, params) => {
      if (action === 'get_live_categories') {
        return (now[n] ?? []).map((category_name, at) => ({
          category_id: String(n * 100 + at + 1),
          category_name,
          parent_id: 0,
        }));
      }
      if (action !== 'get_live_streams') return [];
      const list = Number(params['category_id']);
      return [
        { stream_id: list * 10 + 1, name: `Example ${String(list)}`, num: 1 },
        // One that the panel marks, in an ordinary list.
        { stream_id: list * 10 + 2, name: `Example Night ${String(list)}`, num: 2, is_adult: '1' },
      ];
    },
  });
  const setting = createSmartSetting({ db: t.library.db, clock: t.clock, log: t.library.log });
  const choices = createSalonChoices(setting);
  const rails: SalonRails[] = [];
  current = { t, rails };
  /** A page that has just started: nothing in its memory, the device's cache as it is. */
  const start = (): SalonRails => {
    const made = createSalonRails('live', { ...t.deps, choices, year: () => 2026 });
    rails.push(made);
    return made;
  };
  /** Every account's names in the device's cache, as a visit of before left them. */
  async function visitBefore(): Promise<void> {
    const visit = start().open();
    await passing(t, 0);
    visit.close();
    t.clear();
  }
  return { t, setting, choices, start, visitBefore, lists: now };
}

/** `ms` go by, a little at a time, as the answers come. */
async function passing(t: TestGrouped, ms: number): Promise<void> {
  await flush();
  for (let left = ms; left > 0; left -= 100) {
    t.clock.advance(Math.min(left, 100));
    await flush();
  }
}

function railIn(visit: SalonRailVisit): SalonRail {
  const state = visit.state.get();
  if (state.s !== 'ready') throw new Error(`the rail is ${state.s}`);
  return state.rail;
}
const waitingIn = (t: TestGrouped, visit: SalonRailVisit): readonly number[] =>
  railIn(visit).waiting.map((id) => t.number(id));

const THREE: Lists = {
  1: ['FR | SPORT', 'FR | INFOS'],
  2: ['EN | SPORT', 'FR | SPORT HD'],
  3: ['AR | SPORT', 'AR | NEWS'],
};
const ALL: readonly SalonCategoryId[] = [
  'live/ar/news',
  'live/ar/sport',
  'live/fr/news',
  'live/fr/sport',
  'live/en/sport',
];

describe('the rail', () => {
  it('has every account’s lists, settled as soon as all have answered', async () => {
    const { t, start } = await setup(THREE);
    const visit = start().open();
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await passing(t, 0);
    const rail = railIn(visit);
    expect(idsOn(rail)).toEqual(ALL);
    expect(namesIn(rail, 'live/fr/sport')).toEqual(['FR | SPORT', 'FR | SPORT HD']);
    expect(rail).toMatchObject({ settled: true, notes: [], waiting: [] });
  });

  it('E8 the rail is there at once from what was kept, also with an account that is down', async () => {
    const { t, start, visitBefore } = await setup(THREE);
    await visitBefore();
    // Its list is old, and nobody answers there any more.
    await passing(t, 100);
    t.clock.advance(7 * HOUR);
    t.transport.pace = (n) => (n === 3 ? 'never' : 0);
    const drawn: (readonly SalonCategoryId[])[] = [];
    const visit = start().open();
    visit.state.subscribe((state) => {
      if (state.s === 'ready') drawn.push(idsOn(state.rail));
    });
    await flush();
    // All of it in one drawing, and before any provider said a word.
    expect(drawn).toEqual([ALL]);
    expect(railIn(visit)).toMatchObject({ settled: true, notes: [], waiting: [] });
    await passing(t, 60_000);
    expect(drawn).toEqual([ALL]);
    expect(railIn(visit).notes).toEqual([]);
  });

  it('lets no account that is down keep the kept names of the others waiting', async () => {
    const seven = Object.fromEntries(
      Array.from({ length: 7 }, (_, at) => [at + 1, at === 6 ? ['AR | SPORT'] : ['FR | SPORT']]),
    );
    const { t, start } = await setup(seven);
    // Of 7 alone the device kept the names; 2 to 5 take the four turns there are, and say nothing.
    await t.deps.turns.run(t.id(7), undefined, async () => {
      const hold = await t.pool.hold(t.id(7), 'lookup', 'load-categories');
      await t.client.catalogue(t.id(7)).categories('live');
      hold.release();
    });
    t.transport.pace = (n) => (n >= 2 && n <= 5 ? 'never' : 0);
    const visit = start().open();
    await passing(t, firstAnswerMs + drawEveryMs);
    expect(idsOn(railIn(visit))).toEqual(['live/ar/sport', 'live/fr/sport']);
    expect(railIn(visit).settled).toBe(false);
    expect(waitingIn(t, visit)).toEqual([2, 3, 4, 5]);
  });

  it('E8a the first time, entries come in the table’s order, whoever answers first', async () => {
    const { t, start } = await setup(THREE);
    t.transport.pace = (n) => (n === 3 ? 1_000 : n === 2 ? 400 : 0);
    const visit = start().open();
    await passing(t, drawEveryMs);
    expect(idsOn(railIn(visit))).toEqual(['live/fr/news', 'live/fr/sport']);
    expect(waitingIn(t, visit)).toEqual([2, 3]);
    await passing(t, 500);
    expect(idsOn(railIn(visit))).toEqual(['live/fr/news', 'live/fr/sport', 'live/en/sport']);
    expect(railIn(visit).settled).toBe(false);
    await passing(t, 600);
    expect(idsOn(railIn(visit))).toEqual(ALL);
    expect(railIn(visit)).toMatchObject({ settled: true, waiting: [] });
  });

  it('E8b settled, an account that answers last adds lists to the entries there, and no entry before the next opening', async () => {
    const { t, start } = await setup({ ...THREE, 3: ['AR | SPORT', 'FR | SPORT 3'] });
    // Too slow for the first two questions; the third one, with the usual time, is answered.
    t.transport.pace = (n) => (n === 3 ? 6_000 : 0);
    const rails = start();
    const visit = rails.open();
    await passing(t, drawEveryMs + firstAnswerMs + secondAnswerMs);
    const early = ['live/fr/news', 'live/fr/sport', 'live/en/sport'];
    expect(idsOn(railIn(visit))).toEqual(early);
    expect(railIn(visit).settled).toBe(true);
    expect(waitingIn(t, visit)).toEqual([3]);

    await passing(t, 7_000);
    expect(idsOn(railIn(visit))).toEqual(early);
    expect(namesIn(railIn(visit), 'live/fr/sport')).toEqual([
      'FR | SPORT',
      'FR | SPORT HD',
      'FR | SPORT 3',
    ]);
    // Its Arabic entry isn't here: the foot names it still.
    expect(waitingIn(t, visit)).toEqual([3]);

    const next = rails.open();
    expect(idsOn(railIn(next))).toEqual(['live/ar/sport', ...early]);
    expect(railIn(next)).toMatchObject({ settled: true, waiting: [] });
  });

  /** 22 accounts that were never read: the last ones alone have Arabic and English. */
  const MANY: Lists = Object.fromEntries(
    Array.from({ length: 22 }, (_, at) => [
      at + 1,
      [at === 21 ? 'AR | SPORT' : at === 20 ? 'EN | SPORT' : 'FR | SPORT'],
    ]),
  );
  it.each([800, 1_400, 2_000])(
    'the first time, 22 accounts that take %i ms each are all there when it settles',
    async (ms) => {
      const { t, start } = await setup(MANY);
      await t.client.catalogue(t.id(1)).clear('account');
      t.transport.pace = () => ms;
      const visit = start().open();
      for (let i = 0; i < 300; i += 1) {
        const state = visit.state.get();
        if (state.s === 'ready' && state.rail.settled) break;
        await passing(t, 100);
      }
      const rail = railIn(visit);
      expect(rail).toMatchObject({ settled: true, notes: [], waiting: [] });
      expect(idsOn(rail)).toEqual(['live/ar/sport', 'live/fr/sport', 'live/en/sport']);
      expect(entryOn(rail, 'live/fr/sport').lists?.members).toHaveLength(20);
      // The account in use has the time it needs at once.
      expect(t.sent(1)).toEqual(['get_live_categories']);
    },
  );

  it('one that is down among 22 slow ones keeps no other out, and holds the rail for its time only', async () => {
    const { t, start } = await setup(MANY);
    t.transport.pace = (n) => (n === 5 ? 'never' : 800);
    const visit = start().open();
    await passing(t, 12_000);
    expect(railIn(visit).settled).toBe(true);
    expect(idsOn(railIn(visit))).toEqual(['live/ar/sport', 'live/fr/sport', 'live/en/sport']);
    expect(waitingIn(t, visit)).toEqual([5]);
  });

  it('22 accounts that are all down but one: it settles once each has had its time, before the limit', async () => {
    const { t, start } = await setup(MANY);
    t.transport.pace = (n) => (n === 1 ? 0 : 'never');
    const visit = start().open();
    await passing(t, 13_000);
    expect(railIn(visit).settled).toBe(false);
    await passing(t, 3_000);
    expect(railIn(visit).settled).toBe(true);
  });

  it('settles in the end, however many are down', async () => {
    const { t, start } = await setup({
      ...MANY,
      ...Object.fromEntries(Array.from({ length: 38 }, (_, at) => [at + 23, ['FR | SPORT']])),
    });
    t.transport.pace = (n) => (n === 1 ? 0 : 'never');
    const visit = start().open();
    await passing(t, drawEveryMs + railSettlesAtMostMs - 1_000);
    expect(railIn(visit).settled).toBe(false);
    await passing(t, 1_000);
    expect(railIn(visit).settled).toBe(true);
  });

  it('without an entry it doesn’t settle while somebody may answer, and takes the first that come', async () => {
    // The first one has an adult list alone, which its library hides.
    const { t, start, choices } = await setup({
      1: ['FR | XXX'],
      2: ['FR | SPORT'],
      3: ['AR | NEWS'],
    });
    t.transport.pace = (n) => (n === 2 ? 20_000 : n === 3 ? 22_000 : 0);
    const visit = start().open();
    await passing(t, 20_000);
    expect(idsOn(railIn(visit))).toEqual([]);
    expect(railIn(visit)).toMatchObject({ settled: false, notes: [] });
    expect(waitingIn(t, visit)).toEqual([2, 3]);
    await passing(t, 12_000);
    expect(idsOn(railIn(visit))).toEqual(['live/ar/news', 'live/fr/sport']);
    expect(railIn(visit)).toMatchObject({ settled: true, waiting: [] });
    // Nobody is waited for: now it is the household that hides everything.
    await choices.hide('live/ar/news');
    await choices.hide('live/fr/sport');
    expect(idsOn(railIn(visit))).toEqual([]);
    expect(railIn(visit)).toMatchObject({ settled: true, notes: [], waiting: [] });
  });

  it('counts its time from the first entry, not from the first account', async () => {
    const { t, start } = await setup({ 1: ['FR | XXX'], 2: ['FR | SPORT'], 3: ['AR | NEWS'] });
    t.transport.pace = (n) => (n === 2 ? 3_000 : n === 3 ? 'never' : 0);
    const visit = start().open();
    await passing(t, 5_000);
    // Asked twice: 1.5 s in vain, then 3 s.
    expect(idsOn(railIn(visit))).toEqual(['live/fr/sport']);
    await passing(t, 4_000);
    expect(railIn(visit).settled).toBe(false);
    await passing(t, 1_000);
    expect(railIn(visit)).toMatchObject({ settled: true });
  });

  it('what there was is hidden before it settles: it goes on taking what comes', async () => {
    const { t, start, choices } = await setup({ 1: ['FR | SPORT'], 2: ['AR | NEWS'] });
    t.transport.pace = (n) => (n === 2 ? 20_000 : 0);
    const visit = start().open();
    await passing(t, 1_000);
    await choices.hide('live/fr/sport');
    await passing(t, 21_000);
    expect(railIn(visit)).toMatchObject({ settled: false, blocks: [] });
    await passing(t, 6_000);
    expect(idsOn(railIn(visit))).toEqual(['live/ar/news']);
    expect(railIn(visit).settled).toBe(true);
  });

  it('is loading while one account is chosen and none is in use', async () => {
    const { t, start } = await setup(THREE);
    await t.view.setView('one');
    const visit = start().open();
    await passing(t, 0);
    const inUse = t.views.get();
    t.views.set(inUse.map((one) => ({ ...one, isActive: false })));
    await passing(t, railSettlesAfterMs);
    expect(visit.state.get()).toEqual({ s: 'loading' });
    expect(start().open().state.get()).toEqual({ s: 'loading' });
    t.views.set(inUse);
    await passing(t, 0);
    expect(idsOn(railIn(visit))).toEqual(['live/fr/news', 'live/fr/sport']);
  });

  it('waits for the rules that read the names, and settles without them in the end', async () => {
    const tagger = lateTagger(createCategoryReader());
    const { t, start } = await setup({ 1: ['FR | SPORT'] }, { tagger });
    const visit = start().open();
    await passing(t, drawEveryMs);
    // Not read yet: it is there, and nobody says that it stays there.
    expect(idsOn(railIn(visit))).toEqual(['live/unsaid/other']);
    expect(railIn(visit).settled).toBe(false);
    await passing(t, railSettlesAfterMs);
    expect(railIn(visit).settled).toBe(true);
  });

  it('names an account that failed, asks it again, and says when nobody answered', async () => {
    const { t, start } = await setup({ 1: ['FR | SPORT'], 2: ['AR | SPORT'] });
    t.transport.failing.add('2:get_live_categories');
    t.transport.failWith = 'AUTH_REFUSED';
    const visit = start().open();
    await passing(t, drawEveryMs);
    expect(notesIn(t, railIn(visit))).toEqual(['2:AUTH_REFUSED']);
    expect(railIn(visit)).toMatchObject({ settled: true, waiting: [] });
    // Refused: once is enough.
    expect(t.sent(2)).toEqual(['get_live_categories']);
    expect(t.log.lines.map(({ fields }) => fields)).toEqual([
      { code: 'AUTH_REFUSED', op: 'load-categories', kind: 'live' },
    ]);

    t.transport.failing.clear();
    visit.retry();
    expect(waitingIn(t, visit)).toEqual([2]);
    await passing(t, drawEveryMs);
    expect(railIn(visit).notes).toEqual([]);
    // The rail had settled: its entry comes at the next opening.
    expect(idsOn(railIn(visit))).toEqual(['live/fr/sport']);
    expect(waitingIn(t, visit)).toEqual([2]);
  });

  it('fails when nobody answers, and is there after another try', async () => {
    const { t, start } = await setup({ 2: ['FR | SPORT'], 1: ['AR | SPORT'] });
    // The account in use alone was read before: its names go too.
    await t.client.catalogue(t.id(1)).clear('account');
    t.transport.failing.add('1:get_live_categories').add('2:get_live_categories');
    t.transport.failWith = 'AUTH_REFUSED';
    const visit = start().open();
    await passing(t, drawEveryMs);
    expect(visit.state.get()).toMatchObject({
      s: 'failed',
      accountId: t.id(1),
      error: { code: 'AUTH_REFUSED' },
    });
    t.transport.failing.clear();
    visit.retry();
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await passing(t, drawEveryMs);
    expect(idsOn(railIn(visit))).toEqual(['live/ar/sport', 'live/fr/sport']);
  });

  it('asks nothing more once it is closed', async () => {
    const { t, start } = await setup(THREE);
    t.transport.pace = () => 1_000;
    const visit = start().open();
    await passing(t, 200);
    const sent = t.transport.requests.length;
    const state = visit.state.get();
    visit.close();
    visit.hold('live/fr/sport');
    visit.retry();
    await passing(t, 60_000);
    expect(t.transport.requests).toHaveLength(sent);
    expect(visit.state.get()).toBe(state);
  });
});

describe('what changes behind a rail', () => {
  it('a list that the household hides, or a language it switches off, leaves at once', async () => {
    const { t, start } = await setup(THREE);
    const visit = start().open();
    await passing(t, 0);
    const [sport] = entryOn(railIn(visit), 'live/en/sport').lists?.members ?? [];
    if (sport === undefined) throw new Error('no list');
    await t.choices.of(t.key(2)).setOverride('live', sport.category, 'hide');
    expect(idsOn(railIn(visit))).not.toContain('live/en/sport');
    await t.choices.of(t.key(3)).setSelection({ fr: true, ar: false, en: true, sub: true });
    expect(idsOn(railIn(visit))).toEqual(['live/fr/news', 'live/fr/sport']);
  });

  it('a newer list of names takes the place of the old one, in the entries there are', async () => {
    const { t, start, visitBefore, lists } = await setup(THREE);
    await visitBefore();
    t.clock.advance(7 * HOUR);
    lists[2] = ['EN | SPORT', 'EN | SPORT UK', 'EN | NEWS'];
    const visit = start().open();
    await passing(t, 1_000);
    expect(idsOn(railIn(visit))).toEqual(ALL);
    expect(namesIn(railIn(visit), 'live/en/sport')).toEqual(['EN | SPORT', 'EN | SPORT UK']);
    expect(waitingIn(t, visit)).toEqual([2]);
  });

  it('another account in use puts its lists first, and moves no entry', async () => {
    const { t, start } = await setup(THREE);
    const visit = start().open();
    await passing(t, 0);
    const drawn: string[] = [];
    visit.state.subscribe(() => drawn.push(idsOn(railIn(visit)).join()));
    const lists: number[] = [];
    visit.state.subscribe(() =>
      lists.push(entryOn(railIn(visit), 'live/fr/sport').lists?.members.length ?? 0),
    );
    t.use(2);
    await passing(t, 0);
    // Also not while the choices of a library are read again, when its account stays as it was.
    expect([...new Set(drawn)]).toEqual([ALL.join()]);
    expect([...new Set(lists)]).toEqual([2]);
    expect(namesIn(railIn(visit), 'live/fr/sport')).toEqual(['FR | SPORT HD', 'FR | SPORT']);
  });

  it('after a switch, no adult entry before its library’s choices are read, and the same one again then', async () => {
    const { t, start } = await setup({ 1: ['FR | SPORT', 'XXX'], 2: ['EN | SPORT'] });
    await t.choices.of(t.key(1)).setShowAdult(true);
    const rails = start();
    const visit = rails.open();
    await passing(t, 0);
    expect(idsOn(railIn(visit))).toContain('live/all/adult');
    const choices = () => t.choices.of(t.key(1)).state.get();
    const drawn: { readonly isRead: boolean; readonly hasAdult: boolean }[] = [];
    const look = (one: SalonRailVisit): void => {
      const { loaded, showAdult } = choices();
      const hasAdult = idsOn(railIn(one)).includes('live/all/adult');
      drawn.push({ isRead: loaded && showAdult, hasAdult });
    };
    visit.state.subscribe(() => look(visit));
    t.use(2);
    // The section opens now: its first drawing.
    const next = rails.open();
    look(next);
    expect(drawn[drawn.length - 1]).toEqual({ isRead: false, hasAdult: false });
    await passing(t, 0);
    expect(drawn.filter(({ isRead, hasAdult }) => hasAdult && !isRead)).toEqual([]);
    expect(idsOn(railIn(visit))).toEqual(['live/fr/sport', 'live/en/sport', 'live/all/adult']);
    expect(idsOn(railIn(next))).toEqual(idsOn(railIn(visit)));
  });

  it('one account chosen has the list of its own categories, and all of them again after', async () => {
    const { t, start } = await setup(THREE);
    const visit = start().open();
    await passing(t, 0);
    await t.view.setView('one');
    await passing(t, 0);
    expect(idsOn(railIn(visit))).toEqual(['live/fr/news', 'live/fr/sport']);
    expect(railIn(visit)).toMatchObject({ settled: true, waiting: [] });
    t.clear();
    await t.view.setView('all');
    // From memory: at once.
    expect(idsOn(railIn(visit))).toEqual(ALL);
  });

  it.each([
    ['', false],
    [', also when it keeps its library', true],
  ])('a replaced account shows nothing of its old server%s', async (_, keepsLibrary) => {
    const { t, start } = await setup(THREE);
    const visit = start().open();
    await passing(t, 0);
    t.transport.pace = (n) => (n === 3 ? 1_000 : 0);
    const sourceKey = sourceKeyOf('xtream', {
      scheme: 'http',
      host: 'provider.example',
      port: 8099,
    });
    t.change(3, { sourceKey, ...(keepsLibrary ? {} : { libraryKey: libraryKeyOf(sourceKey) }) });
    expect(idsOn(railIn(visit))).toEqual(['live/fr/news', 'live/fr/sport', 'live/en/sport']);
    expect(railIn(visit).settled).toBe(false);
    expect(waitingIn(t, visit)).toEqual([3]);
  });
});

describe('the choices about the rail', () => {
  it('E10 view `provider`: the rail is today’s, entry for entry', async () => {
    const { t, choices } = await setup(THREE);
    const today = railOf(t, await t.grouped.rail());
    expect(today).toHaveLength(6);
    await choices.setView('provider');
    await choices.hide('live/ar/sport');
    await choices.setLanguages(['en', 'fr', 'ar']);
    expect(railOf(t, await t.grouped.rail())).toEqual(today);
  });

  it('E12 hiding an entry writes its ID, and no `hide` on any category of any account', async () => {
    const { t, start, setting, choices } = await setup(THREE);
    const visit = start().open();
    await passing(t, 0);
    await choices.hide('live/ar/sport');
    expect(idsOn(railIn(visit))).toEqual(ALL.filter((id) => id !== 'live/ar/sport'));
    expect(railIn(visit).waiting).toEqual([]);
    expect(setting.value.get().hidden).toEqual(['live/ar/sport']);
    for (const n of [1, 2, 3]) {
      expect(await t.library.repo.categoryPrefs(t.key(n), 'live')).toEqual([]);
    }
    // Its list is where the providers' categories have it.
    expect(railOf(t, await t.grouped.rail())).toContain('AR | SPORT: 3:301');
  });

  it('draws nothing again when another entry is open and none folds', async () => {
    const { t, start } = await setup(THREE);
    t.transport.pace = (n) => (n === 3 ? 'never' : 0);
    const visit = start().open('live/fr/sport');
    await passing(t, drawEveryMs);
    const before = visit.state.get();
    visit.hold('live/fr/news');
    visit.hold(null);
    // Nothing folds here: the same rail, and nothing is drawn again.
    expect(visit.state.get()).toBe(before);
  });

  it('arranges nothing again for another open entry once it is settled', async () => {
    const { t, choices } = await setup(THREE);
    let arranged = 0;
    const value = {
      ...choices.value,
      get: () => {
        arranged += 1;
        return choices.value.get();
      },
    };
    const rails = createSalonRails('live', { ...t.deps, choices: { value }, year: () => 2026 });
    const visit = rails.open();
    await passing(t, drawEveryMs);
    expect(railIn(visit).settled).toBe(true);
    const before = arranged;
    expect(before).toBeGreaterThan(0);
    visit.hold('live/fr/news');
    expect(arranged).toBe(before);
    rails.dispose();
  });

  it('puts the languages in the household’s order at once', async () => {
    const { t, start, choices } = await setup(THREE);
    const visit = start().open();
    await passing(t, 0);
    await choices.setLanguages(['en', 'fr', 'ar']);
    expect(railIn(visit).blocks.map(({ group }) => group)).toEqual(['en', 'fr', 'ar']);
  });
});

describe('an entry of the rail', () => {
  it('is read by today’s service as it is, and a title marked adult in it stays hidden', async () => {
    const adultsOf2: GroupedSetup['seed'] = ({ library, key }) =>
      library.repo.setSourcePrefs({
        libraryKey: key(2),
        sort: {},
        showAdult: true,
        updatedAt: NOW,
      });
    const { t, start } = await setup(THREE, { seed: adultsOf2 });
    const visit = start().open();
    await passing(t, 0);
    const { lists } = entryOn(railIn(visit), 'live/fr/sport');
    if (lists === null) throw new Error('no lists');
    // Account 1 hides what is adult; account 2 shows it, where its list is, until an index answers.
    expect(rowsIn(t, await t.grouped.channels(lists))).toEqual(['1:1011', '2:2021', '2:2022']);
  });

  it('is looked for in the player’s own rail, which has it open whatever the page’s has', async () => {
    const { t, start } = await setup(THREE);
    const rails = start();
    const page = rails.open('live/fr/sport');
    await passing(t, 0);
    const player = rails.open('live/en/sport');
    expect(railIn(player).settled).toBe(true);
    const member = { accountId: t.id(2), categoryId: '202' };
    // Chosen in an entry that this rail hasn't: the one that has its list.
    const found = entryIn(railIn(player), { entry: 'live/fr/cinema', member });
    expect(found?.category.id).toBe('live/fr/sport');
    player.close();
    // The page's rail goes on.
    await t.choices.of(t.key(3)).setSelection({ fr: true, ar: false, en: true, sub: true });
    expect(idsOn(railIn(page))).toEqual(['live/fr/news', 'live/fr/sport', 'live/en/sport']);
  });
});
