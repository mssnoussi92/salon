// Movies and Series across the accounts, without a view (US-69, US-71; ADR-0020 §11 to §13; 05 §4.7):
// one card for a title that several accounts have, accounts that come one by one and move nothing that
// is held, an account that couldn't join and its own grid in From, what the address says and Back
// brings back, the copy a card opens, Favourites, chips and badges by title, hiding, what changes
// behind the screen, and what leaving it stops. The cards are the real ones (CORE-20).
import type { GroupedRail } from '@salon/core/app';
import {
  appError,
  AppFailure,
  fail,
  itemKeyOf,
  type ItemKey,
  type ItemSummary,
  type Progress,
} from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { AppContext, Navigation, Overlays, RouteParams } from '../../shell/types.ts';
import { FAVOURITES_ID } from '../live/lists.ts';
import { PARTIAL_WAIT_MS } from '../live/parts.ts';
import { manualClock, type ManualClock } from '../player/test-support.tsx';
import type { PlayerLauncher } from '../player/types.ts';
import { createBrowseHost, type BrowseHost } from './browse-host.ts';
import type { AcrossTitles, BrowseModel } from './browse-view.ts';
import { createGroupedModel } from './grouped-model.ts';
import {
  BACKUP,
  fakeTitles,
  favourite,
  filmOf,
  filmsOf,
  group,
  member,
  MONDAY,
  railSoFar,
  sharedFilm,
  SPARE,
  starsOf,
  together,
  type FakeTitles,
  type SavedAccount,
  type Together,
  note,
} from './grouped.test-support.ts';
import { MOVIES } from './index.ts';
import { createSortMemory } from './sort-memory.ts';
import { cached, categories, deferred, fakeCatalogue, films } from './test-support.tsx';
import type { BrowseAccount, BrowseShared, ItemOpener, LastShown } from './types.ts';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const ACTION = group('Action', { n: 1, in: [MONDAY, BACKUP, SPARE] });
const DRAMA = group('Drama', { n: 2, in: [MONDAY] });
const WESTERNS = group('Westerns', { n: 3, in: [BACKUP] });
const RAIL: GroupedRail = { groups: [ACTION, DRAMA, WESTERNS], notes: [] };
const SAVED = [MONDAY, BACKUP, SPARE];

/** Two films of its own in the account in use, three in Backup, four in Spare, and one they all have. */
const listOf = (account: SavedAccount): ItemSummary[] => [
  ...filmsOf(account, SAVED.indexOf(account) + 2),
  sharedFilm(account, 90),
];

function answering(titles: FakeTitles, rail: GroupedRail = RAIL): FakeTitles {
  titles.rail.mockResolvedValue(rail);
  titles.items.mockImplementation((of) =>
    Promise.resolve(listOf(SAVED.find(({ id }) => id === of.accountId) ?? MONDAY)),
  );
  return titles;
}

/** What each account's list answers, in place of its films. */
function answers(
  titles: FakeTitles,
  by: ReadonlyMap<SavedAccount, () => Promise<readonly ItemSummary[]>>,
): void {
  titles.items.mockImplementation((of) => {
    const account = SAVED.find(({ id }) => id === of.accountId) ?? MONDAY;
    return by.get(account)?.() ?? Promise.resolve(listOf(account));
  });
}
const down = () => Promise.reject(fail('PROVIDER_DOWN', 'load-category'));
const tooLarge = () =>
  Promise.reject(new AppFailure(appError('CATEGORY_TOO_LARGE', 'load-category')));

interface Setup {
  readonly host: BrowseHost;
  readonly model: BrowseModel;
  readonly across: AcrossTitles;
  readonly titles: FakeTitles;
  readonly all: Together;
  readonly clock: ManualClock;
  readonly shared: BrowseShared;
  readonly active: ReturnType<typeof writable<BrowseAccount | null>>;
  readonly details: Mock<ItemOpener['open']>;
  readonly toast: Mock<Overlays['showToast']>;
  readonly locate: Mock<Navigation['locate']>;
  readonly catalogue: ReturnType<typeof fakeCatalogue>;
}

interface SetupOptions {
  readonly params?: RouteParams;
  readonly titles?: FakeTitles;
  readonly all?: Together;
  readonly shared?: BrowseShared;
  readonly saved?: unknown;
  readonly inUse?: SavedAccount;
  readonly lastShown?: LastShown;
}

const hosts: BrowseHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
});

async function setup(options: SetupOptions = {}): Promise<Setup> {
  const titles = options.all?.titles ?? options.titles ?? answering(fakeTitles());
  const all = options.all ?? together({ titles });
  const clock = manualClock();
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(cached(films(5)));
  const active = writable<BrowseAccount | null>(options.inUse ?? MONDAY);
  const details = vi.fn<ItemOpener['open']>(() => true);
  const toast = vi.fn<Overlays['showToast']>(() => () => undefined);
  const locate = vi.fn<Navigation['locate']>();
  const shared: BrowseShared = options.shared ?? {
    session: { active },
    player: { play: () => true, lastChannel: () => null } as unknown as PlayerLauncher,
    takingPart: all.takingPart,
    sort: () => createSortMemory({ active, prefs: undefined, clock }),
    visits: {},
  };
  const ctx = {
    clock,
    services: { catalogue, across: all.across },
    accounts: all.pages,
    navigation: { navigate: () => true, back: () => true, locate },
    overlays: { showToast: toast },
    i18n: { translator: writable({ t: (key: string) => key, locale: 'en-GB' }) },
  } as unknown as AppContext;
  const host = createBrowseHost(
    ctx,
    { ...shared, details: { open: details, lastShown: () => options.lastShown ?? null } },
    MOVIES,
    options.params ?? {},
    createGroupedModel,
  );
  if (options.saved !== undefined) host.restore?.(options.saved);
  hosts.push(host);
  await flush();
  const model = host.browse.get();
  const { across } = model;
  if (across === undefined) throw new Error('one account’s screen');
  return {
    host,
    model,
    across,
    titles,
    all,
    clock,
    shared,
    active,
    details,
    toast,
    locate,
    catalogue,
  };
}

const railNames = ({ model }: Pick<Setup, 'model'>): string[] | string => {
  const rail = model.rail.get();
  return rail.s === 'ready' ? rail.shown.map(({ id, name }) => (name === '' ? id : name)) : rail.s;
};
const shownFilms = ({ model }: Pick<Setup, 'model'>): string[] =>
  model.items.get().map(({ title }) => title);
/** What the closed switch, or the line in its place, says; null: neither. */
const source = ({ across }: Pick<Setup, 'across'>): string | null => {
  const shown = across.source.get();
  if (shown === null) return null;
  return shown.together ? `together: ${shown.nicknames.join(', ')}` : (shown.nicknames[0] ?? '');
};
const choices = ({ across }: Pick<Setup, 'across'>) =>
  (across.source.get()?.choices ?? []).map(
    ({ nicknames, together: all, shown }) =>
      `${shown ? '> ' : ''}${all ? 'together: ' : ''}${nicknames.join(', ')}`,
  );
const address = ({ locate }: Pick<Setup, 'locate'>) => locate.mock.lastCall?.[0];
/** The categories read, call by call: "Backup 2001". */
const read = ({ titles }: Pick<Setup, 'titles'>): string[] =>
  titles.items.mock.calls.map(([{ accountId, category }]) => {
    const account = SAVED.find(({ id }) => id === accountId);
    return `${account?.nickname ?? '?'} ${category.id}`;
  });
/** Chooses the accounts together, or one apart, in From. */
function chooseSource(s: Setup, account: SavedAccount | 'together'): void {
  const chosen = s.across.source
    .get()
    ?.choices.find(({ member }) =>
      account === 'together' ? member === null : member?.accountId === account.id,
    );
  if (chosen === undefined) throw new Error('no such source');
  s.across.show(chosen);
}
const select = (s: Setup, name: string): void => {
  const rail = s.model.rail.get();
  const found = rail.s === 'ready' ? rail.shown.find((each) => each.name === name) : undefined;
  if (found === undefined) throw new Error(`no entry ${name}`);
  s.model.select(found.id);
};
const film = (s: Setup, title: string): ItemSummary => {
  const found = s.model.items.get().find((item) => item.title === title);
  if (found === undefined) throw new Error(`no film ${title}`);
  return found;
};
const keyIn = (account: SavedAccount, item: ItemSummary): ItemKey =>
  itemKeyOf(account.libraryKey, item.kind, item.id);

const OWN = ['Film 1 of Trial Monday', 'Film 2 of Trial Monday', 'Shared 90'];
const THEIRS = ['Film 1 of Backup', 'Film 2 of Backup', 'Film 3 of Backup'];
const SPARES = [1, 2, 3, 4].map((n) => `Film ${String(n)} of Spare`);

describe('one card for each title', () => {
  it('the accounts of the entry together: a film that all have is there once, with no From', async () => {
    const s = await setup();
    expect(railNames(s)).toEqual(['Action', 'Drama', 'Westerns']);
    expect(shownFilms(s)).toEqual([...OWN, ...THEIRS, ...SPARES]);
    expect(source(s)).toBeNull();
    expect(s.across.awaiting.get()).toBe(false);
    // One category of each account, one after another, and nothing of the account in use by itself.
    expect(read(s)).toEqual(['Trial Monday 1001', 'Backup 2001', 'Spare 3001']);
    expect(s.titles.items.mock.calls[0]?.[1]).toMatchObject({ priority: 'user' });
    expect(s.catalogue.categories).not.toHaveBeenCalled();
    expect(s.catalogue.items).not.toHaveBeenCalled();
    expect(s.model.start).toBe('rail');
  });

  it('an entry of one account: its films, and no From, another account’s too', async () => {
    const s = await setup();
    select(s, 'Westerns');
    await flush();
    expect(shownFilms(s)).toEqual([...THEIRS, 'Shared 90']);
    expect(source(s)).toBeNull();
  });

  it('the order chosen is the cards’, whichever account they come from', async () => {
    const s = await setup();
    const grid = s.model.gridId.get();
    await s.model.chooseOrder('a-z');
    await flush();
    expect(s.model.gridId.get()).not.toBe(grid);
    expect(shownFilms(s).slice(0, 4)).toEqual([
      'Film 1 of Backup',
      'Film 1 of Spare',
      'Film 1 of Trial Monday',
      'Film 2 of Backup',
    ]);
    expect(read(s)).toHaveLength(3);
  });

  it('another entry lets the one before go: its reading stops', async () => {
    const titles = answering(fakeTitles());
    titles.items.mockReturnValue(new Promise(() => undefined));
    const s = await setup({ titles });
    const signal = titles.items.mock.lastCall?.[1]?.signal;
    select(s, 'Drama');
    expect(signal?.aborted).toBe(true);
    expect(s.model.list.get()).toEqual({ s: 'loading', slow: false });
  });
});

describe('accounts answer at their own pace (AC3)', () => {
  it('what has come shows at once; a slow account joins the end, a dead one is said', async () => {
    const titles = answering(fakeTitles());
    const slow = deferred<readonly ItemSummary[]>();
    answers(
      titles,
      new Map([
        [BACKUP, () => slow.promise],
        [SPARE, down],
      ]),
    );
    const s = await setup({ titles });
    expect(shownFilms(s)).toEqual(OWN);
    expect(s.across.awaiting.get()).toBe(true);
    s.all.overtake();
    await flush();
    expect(read(s)).toHaveLength(3);
    expect(s.across.notes.get().map(({ accountId }) => accountId)).toEqual([SPARE.id]);
    slow.resolve(listOf(BACKUP));
    await flush();
    expect(shownFilms(s)).toEqual([...OWN, ...THEIRS]);
    expect(s.across.awaiting.get()).toBe(false);
  });

  it('accounts whose categories come later join the entry that is open; its grid never goes', async () => {
    const titles = answering(fakeTitles());
    const whole = deferred<GroupedRail>();
    titles.rail.mockReturnValue(whole.promise);
    const s = await setup({ titles });
    const states: string[] = [];
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [MONDAY] }), DRAMA], notes: [] });
    await flush();
    expect(shownFilms(s)).toEqual(OWN);
    s.model.list.subscribe(({ s: state }) => states.push(state));
    railSoFar(titles, {
      groups: [group('Action', { n: 1, in: [MONDAY, SPARE] }), DRAMA],
      notes: [],
    });
    await flush();
    expect(shownFilms(s)).toEqual([...OWN, ...SPARES]);
    // Backup is the second of the rail and comes last: its films do too.
    whole.resolve(RAIL);
    await flush();
    expect(railNames(s)).toEqual(['Action', 'Drama', 'Westerns']);
    expect(shownFilms(s)).toEqual([...OWN, ...SPARES, ...THEIRS]);
    expect(states).not.toContain('loading');
    expect(read(s)).toEqual(['Trial Monday 1001', 'Spare 3001', 'Backup 2001']);
  });

  it('nothing moves above what is held; it takes its place once the grid is at its top', async () => {
    const titles = answering(fakeTitles());
    const slow = deferred<readonly ItemSummary[]>();
    answers(titles, new Map([[BACKUP, () => slow.promise]]));
    const s = await setup({ titles });
    await s.model.chooseOrder('a-z');
    await flush();
    expect(shownFilms(s)).toEqual(OWN);
    s.model.hold?.(2);
    slow.resolve(listOf(BACKUP));
    await flush();
    // "Film 1 of Backup" goes before both; "Film 3 of Backup" between the second and the last.
    expect(shownFilms(s).slice(0, 2)).toEqual(OWN.slice(0, 2));
    expect(shownFilms(s)).toContain('Film 3 of Backup');
    expect(shownFilms(s)).not.toContain('Film 1 of Backup');
    s.model.settle?.();
    expect(shownFilms(s)[0]).toBe('Film 1 of Backup');
  });

  it('the first account slow: another’s films show, and one that stays silent is slow to answer', async () => {
    const titles = answering(fakeTitles());
    answers(titles, new Map([[MONDAY, () => new Promise(() => undefined)]]));
    const s = await setup({ titles });
    expect(s.model.list.get()).toEqual({ s: 'loading', slow: false });
    s.all.overtake();
    await flush();
    expect(shownFilms(s)).toEqual([...THEIRS, 'Shared 90', ...SPARES]);
  });

  it('a list that never answers: after ten seconds it is named and in From; it still joins', async () => {
    const titles = answering(fakeTitles());
    const silent = deferred<readonly ItemSummary[]>();
    answers(titles, new Map([[BACKUP, () => silent.promise]]));
    const s = await setup({ titles });
    s.all.overtake();
    await flush();
    expect(shownFilms(s)).toEqual([...OWN, ...SPARES]);
    s.clock.advance(9_999);
    expect(s.across.late.get()).toEqual([]);
    expect(s.across.source.get()).toBeNull();
    s.clock.advance(1);
    expect(s.across.late.get()).toEqual([BACKUP.id]);
    expect(choices(s)).toEqual(['> together: Trial Monday, Spare', 'Backup']);
    // Its own list, tried by hand, and back: ten seconds again.
    chooseSource(s, BACKUP);
    await flush();
    expect(source(s)).toBe('Backup');
    expect(choices(s)).toEqual(['together: Trial Monday, Spare', '> Backup']);
    chooseSource(s, 'together');
    await flush();
    expect(s.across.late.get()).toEqual([]);
    s.clock.advance(10_000);
    expect(s.across.late.get()).toEqual([BACKUP.id]);
    silent.resolve(listOf(BACKUP));
    await flush();
    expect(shownFilms(s)).toEqual(expect.arrayContaining(THEIRS));
    expect(s.across.late.get()).toEqual([]);
    expect(s.across.source.get()).toBeNull();
  });

  it('categories that never answer: the account is named too, with nothing in From', async () => {
    const titles = answering(fakeTitles());
    titles.rail.mockReturnValue(new Promise(() => undefined));
    const s = await setup({ titles });
    railSoFar(titles, {
      groups: [group('Action', { n: 1, in: [MONDAY] }), DRAMA],
      notes: [note(SPARE)],
    });
    await flush();
    s.clock.advance(10_000);
    expect(s.across.late.get()).toEqual([BACKUP.id]);
    expect(s.across.source.get()).toBeNull();
  });

  it('no account answered the rail: the failure is the first one’s; Try again reads again', async () => {
    const titles = fakeTitles();
    titles.rail.mockRejectedValueOnce(fail('ACCOUNT_EXPIRED', 'load-categories'));
    const s = await setup({ titles });
    expect(s.model.rail.get()).toMatchObject({ s: 'failed', error: { code: 'ACCOUNT_EXPIRED' } });
    expect(s.across.failing.get()).toBe(MONDAY.id);
    answering(titles);
    s.model.retry();
    await flush();
    expect(railNames(s)).toHaveLength(3);
    expect(s.across.failing.get()).toBeNull();
  });
});

describe('an account that couldn’t join (AC11)', () => {
  /** The three accounts, Spare over the device's bound. */
  const bounded = () => together({ titles: answering(fakeTitles()), maxCopies: 7 });

  it('too many films: From has those together and it; its own grid opens, and back', async () => {
    const s = await setup({ all: bounded() });
    expect(shownFilms(s)).toEqual([...OWN, ...THEIRS]);
    expect(source(s)).toBe('together: Trial Monday, Backup');
    expect(choices(s)).toEqual(['> together: Trial Monday, Backup', 'Spare']);
    expect(s.across.source.get()?.other).toBe(false);
    expect(s.across.notes.get()).toMatchObject([{ accountId: SPARE.id, tooMany: true }]);
    const grid = s.model.gridId.get();
    chooseSource(s, SPARE);
    expect(s.model.list.get()).toEqual({ s: 'loading', slow: false });
    await flush();
    expect(s.model.gridId.get()).not.toBe(grid);
    expect(shownFilms(s)).toEqual([...SPARES, 'Shared 90']);
    expect(source(s)).toBe('Spare');
    expect(s.across.source.get()?.other).toBe(true);
    expect(choices(s)).toEqual(['together: Trial Monday, Backup', '> Spare']);
    expect(address(s)).toBe(`/movies/c/3001?acc=${SPARE.id}`);
    const calls = read(s).length;
    // The one shown again: nothing to do.
    chooseSource(s, SPARE);
    expect(read(s)).toHaveLength(calls);
    chooseSource(s, 'together');
    await flush();
    expect(shownFilms(s)).toEqual([...OWN, ...THEIRS]);
    // They were kept: nothing is read again.
    expect(read(s)).toHaveLength(calls);
  });

  it('a list over the byte guard, or that failed: said, and in From', async () => {
    const titles = answering(fakeTitles());
    answers(
      titles,
      new Map([
        [BACKUP, tooLarge],
        [SPARE, down],
      ]),
    );
    const s = await setup({ titles });
    expect(shownFilms(s)).toEqual(OWN);
    expect(choices(s)).toEqual(['> together: Trial Monday', 'Backup', 'Spare']);
    expect(
      s.across.notes.get().map(({ error, tooMany }) => [error.code, tooMany ?? false]),
    ).toEqual([
      ['CATEGORY_TOO_LARGE', false],
      ['PROVIDER_DOWN', false],
    ]);
    chooseSource(s, SPARE);
    await flush();
    expect(s.model.list.get().s).toBe('failed');
    expect(s.across.failing.get()).toBe(SPARE.id);
    // Together again: the one that failed is asked again, the one too large isn't.
    answers(titles, new Map([[BACKUP, tooLarge]]));
    titles.items.mockClear();
    chooseSource(s, 'together');
    await flush();
    expect(read(s)).toEqual(['Spare 3001']);
    expect(shownFilms(s)).toEqual([...OWN, ...SPARES]);
    expect(choices(s)).toEqual(['> together: Trial Monday, Spare', 'Backup']);
  });

  it('none gave anything: the first one’s failure, named; Try again reads them again', async () => {
    const titles = answering(fakeTitles());
    answers(titles, new Map(SAVED.map((account) => [account, down])));
    const s = await setup({ titles });
    expect(s.model.list.get()).toMatchObject({ s: 'failed', error: { code: 'PROVIDER_DOWN' } });
    expect(s.across.failing.get()).toBe(MONDAY.id);
    expect(source(s)).toBe('Trial Monday');
    expect(choices(s)).toEqual([]);
    answering(titles);
    s.model.retry();
    await flush();
    expect(shownFilms(s)).toHaveLength(10);
    expect(s.across.failing.get()).toBeNull();
    expect(source(s)).toBeNull();
  });

  it('cancelled while nothing had come: not an error, and what answers later doesn’t start it', async () => {
    const titles = answering(fakeTitles());
    answers(titles, new Map(SAVED.map((account) => [account, () => new Promise(() => undefined)])));
    const s = await setup({ titles });
    s.model.cancel();
    expect(s.model.list.get()).toEqual({ s: 'cancelled' });
    expect(s.across.failing.get()).toBeNull();
    s.titles.change({ what: 'rail' });
    await flush();
    expect(s.model.list.get()).toEqual({ s: 'cancelled' });
    answering(titles);
    s.model.retry();
    await flush();
    expect(shownFilms(s)).toHaveLength(10);
  });
});

describe('the address and Back (§12.2)', () => {
  it('names the entry’s first member, its account when it isn’t the one in use; Favourites the section', async () => {
    const all = together({ titles: answering(fakeTitles()) });
    all.stars.set([starsOf(favourite(BACKUP, filmOf(BACKUP, 1)))]);
    const s = await setup({ all });
    expect(railNames(s)).toEqual([FAVOURITES_ID, 'Action', 'Drama', 'Westerns']);
    expect(address(s)).toBe('/movies');
    select(s, 'Action');
    expect(address(s)).toBe('/movies/c/1001');
    select(s, 'Westerns');
    expect(address(s)).toBe(`/movies/c/2003?acc=${BACKUP.id}`);
    s.model.select(FAVOURITES_ID);
    expect(address(s)).toBe('/movies');
  });

  it('a route opens the entry that holds its category, whichever account’s it is', async () => {
    const s = await setup({ params: { catId: '3001', acc: SPARE.id } });
    expect(s.model.selected.get()?.name).toBe('Action');
    expect(shownFilms(s)).toHaveLength(10);
    expect(s.model.start).toBe('grid');
    const own = await setup({ params: { catId: '1002' } });
    expect(own.model.selected.get()?.name).toBe('Drama');
    // A category that is gone: the first entry.
    const gone = await setup({ params: { catId: '1999' } });
    expect(gone.model.selected.get()?.name).toBe('Action');
  });

  it('Back finds the entry as it was left, on its card, whichever account’s, with no request', async () => {
    const s = await setup();
    s.model.remember(film(s, 'Film 2 of Spare'));
    const saved = s.host.snapshot?.();
    s.host.dispose();
    s.titles.items.mockClear();
    const back = await setup({ all: s.all, saved });
    expect(back.model.items.get()[back.model.entryIndex()]?.title).toBe('Film 2 of Spare');
    expect(shownFilms(back)).toHaveLength(10);
    expect(read(back)).toEqual([]);
  });

  it('left while accounts were still to come: Back shows what was there, and they go on', async () => {
    const titles = answering(fakeTitles());
    answers(titles, new Map([[SPARE, () => new Promise(() => undefined)]]));
    const s = await setup({ titles });
    s.model.remember(film(s, 'Film 2 of Backup'));
    const saved = s.host.snapshot?.();
    s.host.dispose();
    answering(titles);
    titles.items.mockClear();
    const whole = deferred<GroupedRail>();
    titles.rail.mockReturnValue(whole.promise);
    const back = await setup({ all: s.all, saved });
    // The rail comes account by account again, and takes nothing off the grid: the entry knows its own.
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [MONDAY] })], notes: [] });
    expect(shownFilms(back)).toEqual([...OWN, ...THEIRS]);
    expect(back.model.items.get()[back.model.entryIndex()]?.title).toBe('Film 2 of Backup');
    whole.resolve(RAIL);
    await flush();
    expect(shownFilms(back)).toEqual([...OWN, ...THEIRS, ...SPARES]);
    expect(read(back)).toEqual(['Spare 3001']);
  });

  it('Back comes back to an account’s own grid, waiting for its answer', async () => {
    const all = together({ titles: answering(fakeTitles()), maxCopies: 7 });
    const s = await setup({ all });
    chooseSource(s, SPARE);
    await flush();
    s.model.remember(film(s, 'Film 3 of Spare'));
    const saved = s.host.snapshot?.();
    s.host.dispose();
    const { titles } = s;
    const whole = deferred<GroupedRail>();
    titles.rail.mockReturnValue(whole.promise);
    titles.items.mockClear();
    const back = await setup({ all, saved });
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [MONDAY] })], notes: [] });
    expect(railNames(back)).toBe('loading');
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [MONDAY, SPARE] })], notes: [] });
    await flush();
    expect(source(back)).toBe('Spare');
    expect(back.model.entryIndex()).toBe(2);
    expect(read(back)).toEqual(['Spare 3001']);
  });

  it('left before its rail came: the next Back still knows the entry and the account', async () => {
    const all = together({ titles: answering(fakeTitles()), maxCopies: 7 });
    const s = await setup({ all });
    chooseSource(s, SPARE);
    const saved = s.host.snapshot?.();
    const early = await setup({ titles: fakeTitles(), saved });
    expect(early.host.snapshot?.()).toMatchObject({
      categoryId: ACTION.key,
      source: { accountId: SPARE.id, categoryId: '3001' },
    });
  });

  it('later than a second: what has come shows', async () => {
    const titles = answering(fakeTitles());
    titles.rail.mockReturnValue(new Promise(() => undefined));
    const s = await setup({ titles });
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [BACKUP] })], notes: [] });
    expect(railNames(s)).toBe('loading');
    s.clock.advance(PARTIAL_WAIT_MS);
    await flush();
    expect(shownFilms(s)).toEqual([...THEIRS, 'Shared 90']);
  });

  it('a later visit in the session: the entry and the place; one account’s visit is not taken', async () => {
    const s = await setup();
    select(s, 'Westerns');
    await flush();
    s.model.remember(s.model.items.get()[1] ?? null);
    s.host.dispose();
    const again = await setup({ all: s.all, shared: s.shared });
    expect(again.model.selected.get()?.name).toBe('Westerns');
    expect(again.model.entryIndex()).toBe(1);
    expect(again.model.start).toBe('grid');
    again.host.dispose();
    s.shared.visits.movie = { accountId: MONDAY.id, categoryId: '1002', place: null };
    const fresh = await setup({ all: s.all, shared: s.shared });
    expect(fresh.model.selected.get()?.name).toBe('Action');
    expect(fresh.model.start).toBe('rail');
  });

  it('Back from the player lands on the card of the film it was moved to, by any of its copies', async () => {
    const s = await setup();
    const saved = s.host.snapshot?.();
    s.model.open(film(s, 'Film 1 of Trial Monday'));
    const list = s.details.mock.lastCall?.[3];
    s.host.dispose();
    const spares = sharedFilm(SPARE, 90);
    const back = await setup({
      all: s.all,
      saved,
      lastShown: { id: spares.id, listId: list?.listId ?? '', itemKey: keyIn(SPARE, spares) },
    });
    const at = back.model.landing();
    expect(back.model.items.get()[at ?? -1]?.title).toBe('Shared 90');
  });
});

describe('the copy a card opens (AC5)', () => {
  it('an account’s own film: its page there, over the grid’s cards (OD-17, US-70 AC2)', async () => {
    const s = await setup();
    s.model.open(film(s, 'Film 2 of Backup'));
    const [, opened, account, list] = s.details.mock.lastCall ?? [];
    expect(opened?.id).toBe('2002');
    expect(account).toBe(BACKUP.id);
    expect(list?.index).toBe(4);
    // Each title once, each in its own account.
    expect(list?.entries).toHaveLength(10);
    expect(list?.entries[0]?.itemKey).toBe(keyIn(MONDAY, filmOf(MONDAY, 1)));
    expect(list?.entries[9]?.itemKey).toBe(keyIn(SPARE, filmOf(SPARE, 4)));
  });

  it('one that all have opens in the account in use, whoever the card’s picture is from', async () => {
    const s = await setup();
    s.model.open(film(s, 'Shared 90'));
    expect(s.details.mock.lastCall?.[2]).toBeUndefined();
    expect(s.details.mock.lastCall?.[1]?.id).toBe(sharedFilm(MONDAY, 90).id);
    s.all.takingPart.set([BACKUP.id, MONDAY.id, SPARE.id]);
    s.model.open(film(s, 'Shared 90'));
    const [, opened, account, list] = s.details.mock.lastCall ?? [];
    expect(account).toBe(BACKUP.id);
    expect(opened?.id).toBe(sharedFilm(BACKUP, 90).id);
    // The page, the player and the libraries know the title by its card.
    expect(s.all.noted.mock.lastCall?.[0].sources).toHaveLength(3);
    // The player's place in the list is that copy's.
    expect(list?.entries[list.index]?.itemKey).toBe(keyIn(BACKUP, sharedFilm(BACKUP, 90)));
  });

  it('in an account’s own grid: that account’s films', async () => {
    const s = await setup({ all: together({ titles: answering(fakeTitles()), maxCopies: 7 }) });
    chooseSource(s, SPARE);
    await flush();
    s.model.open(film(s, 'Shared 90'));
    const [, , account, list] = s.details.mock.lastCall ?? [];
    expect(account).toBe(SPARE.id);
    expect(list?.entries).toHaveLength(5);
  });
});

describe('ticks, bars and chips of every copy (AC4)', () => {
  it('the newest record of any copy', async () => {
    const [mine, theirs] = [MONDAY, BACKUP].map((account) =>
      keyIn(account, sharedFilm(account, 90)),
    ) as [ItemKey, ItemKey];
    const old = { itemKey: mine, updatedAt: 1 } as Progress;
    const newer = { itemKey: theirs, updatedAt: 2 } as Progress;
    const all = together({
      titles: answering(fakeTitles()),
      badges: new Map([[theirs, { fav: false, progress: 'watched' }]]),
      progress: new Map([
        [mine, old],
        [theirs, newer],
      ]),
    });
    const s = await setup({ all });
    const card = film(s, 'Shared 90');
    expect(s.model.badgeKey(card)).toBe(theirs);
    expect(s.model.badges.get()?.get(theirs)).toEqual({ fav: false, progress: 'watched' });
    expect(s.model.progressOf(card)).toBe(newer);
    // None: its first copy's.
    expect(s.model.badgeKey(film(s, 'Film 1 of Spare'))).toBe(keyIn(SPARE, filmOf(SPARE, 1)));
  });

  it('every copy’s chips, each by its own account’s categories, without what the whole entry says', async () => {
    const entry = group('Action', [
      member(MONDAY, 1, 'FR | Action', { langTags: ['fr'] }),
      member(BACKUP, 1, 'FR | Action AR', { langTags: ['fr', 'ar'] }),
    ]);
    const titles = answering(fakeTitles(), { groups: [entry], notes: [] });
    titles.categories.mockImplementation((id) =>
      entry.members.filter(({ accountId }) => accountId === id).map(({ category }) => category),
    );
    const s = await setup({ titles });
    expect(s.model.chips.get().all(film(s, 'Shared 90'))).toEqual(['FR', 'AR']);
    expect(s.model.chips.get().card(film(s, 'Shared 90'))).toEqual(['AR']);
    expect(s.model.chips.get().card(film(s, 'Film 1 of Trial Monday'))).toEqual([]);
  });
});

describe('Favourites across the accounts (AC7)', () => {
  const MINE = favourite(MONDAY, filmOf(MONDAY, 1, { id: '7' }), ['fr']);
  const BACKUPS = favourite(BACKUP, filmOf(BACKUP, 1, { id: '7', categoryIds: ['2001'] }));
  const starred = (): Together => {
    const titles = answering(fakeTitles());
    titles.categories.mockImplementation((id) =>
      id === BACKUP.id ? [member(BACKUP, 1, 'AR | Action', { langTags: ['ar'] }).category] : [],
    );
    const all = together({ titles });
    all.stars.set([starsOf(BACKUPS), starsOf(MINE)]);
    return all;
  };

  it('head the rail and open first, in the libraries’ order, with no request and no From', async () => {
    const s = await setup({ all: starred() });
    expect(railNames(s)).toEqual([FAVOURITES_ID, 'Action', 'Drama', 'Westerns']);
    expect(shownFilms(s)).toEqual(['Film 1 of Backup', 'Film 1 of Trial Monday']);
    expect(s.titles.items).not.toHaveBeenCalled();
    expect(source(s)).toBeNull();
    expect(s.model.canHide(s.model.selected.get())).toBe(false);
  });

  it('a title starred in two accounts is there once', async () => {
    const all = starred();
    const [mine, theirs] = [MONDAY, BACKUP].map((account) =>
      favourite(account, sharedFilm(account, 90)),
    );
    if (mine === undefined || theirs === undefined) throw new Error('no star');
    all.stars.set([starsOf(theirs, mine)]);
    const s = await setup({ all });
    expect(shownFilms(s)).toEqual(['Shared 90']);
    // In the account in use, which has it too.
    s.model.open(film(s, 'Shared 90'));
    expect(s.details.mock.lastCall?.[2]).toBeUndefined();
  });

  it('not before every library is read: the rail waits for them', async () => {
    const all = starred();
    all.loaded.set({ loaded: false });
    const s = await setup({ all });
    expect(railNames(s)).toBe('loading');
    all.loaded.set({ loaded: true });
    await flush();
    expect(railNames(s)).toContain(FAVOURITES_ID);
  });

  it('each card is its own account’s: its page, its badge, its chips, its place', async () => {
    const s = await setup({ all: starred() });
    const [theirs, mine] = [film(s, 'Film 1 of Backup'), film(s, 'Film 1 of Trial Monday')];
    s.model.open(theirs);
    expect(s.details.mock.lastCall?.slice(1)).toEqual([theirs, BACKUP.id, undefined]);
    s.model.open(mine);
    expect(s.details.mock.lastCall?.[2]).toBeUndefined();
    expect(s.model.badgeKey(theirs)).toBe(BACKUPS.itemKey);
    expect(s.model.badgeKey(mine)).toBe(MINE.itemKey);
    // The tags its record saved.
    expect(s.model.chips.get().card(mine)).toEqual(['FR']);
    s.model.remember(mine);
    expect(s.model.entryIndex()).toBe(1);
  });

  it('one saved before clean titles: clean on its card and for its page, with its chips (US-29b)', async () => {
    const raw = 'FR - Film 9 (2021) [مترجم] 4K';
    const all = starred();
    all.stars.set([starsOf(favourite(BACKUP, filmOf(BACKUP, 9, { name: raw, title: raw })))]);
    const s = await setup({ all });
    const item = film(s, 'Film 9');
    expect(item.year).toBe(2021);
    expect(s.model.chips.get().card(item)).toContain('SUB');
    s.model.open(item);
    expect(s.details.mock.lastCall?.slice(1)).toEqual([item, BACKUP.id, undefined]);
  });

  it('a star on another screen: they follow; emptied, they stay until left', async () => {
    const s = await setup({ all: starred() });
    s.all.stars.set([starsOf(BACKUPS)]);
    await flush();
    expect(shownFilms(s)).toEqual(['Film 1 of Backup']);
    s.all.stars.set([]);
    await flush();
    expect(s.model.list.get()).toEqual({ s: 'ready', items: [] });
    expect(railNames(s)).toContain(FAVOURITES_ID);
    select(s, 'Action');
    expect(railNames(s)).toEqual(['Action', 'Drama', 'Westerns']);
  });
});

describe('hiding, and what changes behind the screen', () => {
  it('Hide this category: every account’s, the next one opens', async () => {
    const s = await setup();
    const entry = s.model.selected.get();
    if (entry === null) throw new Error('nothing open');
    expect(s.model.canHide(entry)).toBe(true);
    s.model.hide(entry);
    expect(s.titles.hide).toHaveBeenCalledExactlyOnceWith(ACTION);
    expect(railNames(s)).toEqual(['Drama', 'Westerns']);
    expect(s.model.selected.get()?.name).toBe('Drama');
    await flush();
    expect(s.toast).toHaveBeenCalledOnce();
  });

  it('one account’s list changed: it alone is read again, in place', async () => {
    const s = await setup();
    s.titles.items.mockClear();
    s.titles.items.mockResolvedValue([...listOf(BACKUP), filmOf(BACKUP, 8)]);
    s.titles.change({ what: 'items', accountId: BACKUP.id, categoryId: '2001' });
    expect(s.model.list.get().s).toBe('ready');
    await flush();
    expect(read(s)).toEqual(['Backup 2001']);
    expect(shownFilms(s)).toContain('Film 8 of Backup');
    expect(shownFilms(s)).toHaveLength(11);
  });

  it('an account hidden in its library: the entry without its films', async () => {
    const s = await setup();
    s.titles.rail.mockResolvedValue({
      groups: [
        group('Action', [
          member(MONDAY, 1, 'Action'),
          member(BACKUP, 1, 'Action', { visible: false }),
        ]),
      ],
      notes: [],
    });
    s.titles.change({ what: 'rail' });
    await flush();
    expect(shownFilms(s)).toEqual(OWN);
  });

  it('nothing left to show: the household hides it all', async () => {
    const s = await setup({ titles: answering(fakeTitles(), { groups: [], notes: [] }) });
    expect(s.model.rail.get()).toEqual({ s: 'ready', shown: [], total: 1 });
    expect(s.model.list.get()).toEqual({ s: 'none' });
    expect(address(s)).toBeNull();
  });
});

describe('leaving, and one account’s screen', () => {
  it('aborts what it was reading (the accounts’ turns are shared)', async () => {
    const s = await setup({ titles: fakeTitles() });
    const rail = s.titles.rail.mock.lastCall?.[0]?.signal;
    s.host.dispose();
    expect(rail?.aborted).toBe(true);
    const titles = answering(fakeTitles());
    titles.items.mockReturnValue(new Promise(() => undefined));
    const reading = await setup({ titles });
    const items = titles.items.mock.lastCall?.[1]?.signal;
    expect(items?.aborted).toBe(false);
    reading.host.dispose();
    expect(items?.aborted).toBe(true);
  });

  it('one account is left while the screen is open: its own screen, in place, at the section’s address', async () => {
    const s = await setup();
    s.all.grouped.set(false);
    await flush();
    const own = s.host.browse.get();
    expect(own.across).toBeUndefined();
    expect(own.items.get()).toHaveLength(5);
    expect(address(s)).toBeNull();
    s.all.grouped.set(true);
    await flush();
    expect(s.host.browse.get().across).toBeDefined();
  });
});
