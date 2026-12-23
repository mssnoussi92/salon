// Movies and Series across the accounts, without a view (US-69; ADR-0020 §11, §12.2; 05 §4.7): the
// member shown and the switch, one list at a time, answers that come account by account, what the
// address says and Back brings back, a source that fails, Favourites, chips and badges by library,
// hiding, what changes behind the screen, and what leaving it stops.
import type { GroupedRail } from '@salon/core/app';
import {
  appError,
  AppFailure,
  fail,
  itemKeyOf,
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
import {
  BACKUP,
  fakeTitles,
  favourite,
  filmOf,
  filmsOf,
  group,
  member,
  MONDAY,
  note,
  railSoFar,
  SPARE,
  together,
  type FakeTitles,
  type SavedAccount,
  type Together,
} from './grouped.test-support.ts';
import { MOVIES } from './index.ts';
import { createSortMemory } from './sort-memory.ts';
import { cached, categories, deferred, fakeCatalogue, films } from './test-support.tsx';
import type { BrowseAccount, BrowseShared, ItemOpener } from './types.ts';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const ACTION = group('Action', { n: 1, in: [MONDAY, BACKUP, SPARE] });
const DRAMA = group('Drama', { n: 2, in: [MONDAY] });
const WESTERNS = group('Westerns', { n: 3, in: [BACKUP] });
const RAIL: GroupedRail = { groups: [ACTION, DRAMA, WESTERNS], notes: [] };

/** Every member's films: two of the account in use, three of Backup, four of Spare. */
function answering(titles: FakeTitles, rail: GroupedRail = RAIL): FakeTitles {
  titles.rail.mockResolvedValue(rail);
  titles.items.mockImplementation((of) => {
    const index = [MONDAY, BACKUP, SPARE].findIndex(({ id }) => id === of.accountId);
    return Promise.resolve(filmsOf([MONDAY, BACKUP, SPARE][index] ?? MONDAY, index + 2));
  });
  return titles;
}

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
    { ...shared, details: { open: details, lastShown: () => null } },
    MOVIES,
    options.params ?? {},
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
const source = ({ across }: Pick<Setup, 'across'>): string | null =>
  across.source.get()?.nickname ?? null;
const address = ({ locate }: Pick<Setup, 'locate'>) => locate.mock.lastCall?.[0];
/** The categories read, call by call: "Backup 2001". */
const read = ({ titles }: Pick<Setup, 'titles'>): string[] =>
  titles.items.mock.calls.map(([{ accountId, category }]) => {
    const account = [MONDAY, BACKUP, SPARE].find(({ id }) => id === accountId);
    return `${account?.nickname ?? '?'} ${category.id}`;
  });
/** Chooses `account` in the source switch. */
function chooseSource(s: Setup, account: SavedAccount, n = 0): void {
  const choices = s.across.source.get()?.choices ?? [];
  const chosen = choices.filter(({ member: { accountId } }) => accountId === account.id)[n];
  if (chosen === undefined) throw new Error(`no source ${account.nickname}`);
  s.across.show(chosen);
}
const select = (s: Setup, name: string): void => {
  const rail = s.model.rail.get();
  const found = rail.s === 'ready' ? rail.shown.find((each) => each.name === name) : undefined;
  if (found === undefined) throw new Error(`no entry ${name}`);
  s.model.select(found.id);
};

describe('one rail, one account’s grid', () => {
  it('opens on the first entry, with the account in use’s films only', async () => {
    const s = await setup();
    expect(railNames(s)).toEqual(['Action', 'Drama', 'Westerns']);
    expect(s.model.selected.get()?.name).toBe('Action');
    expect(shownFilms(s)).toEqual(['Film 1 of Trial Monday', 'Film 2 of Trial Monday']);
    expect(read(s)).toEqual(['Trial Monday 1001']);
    expect(s.titles.items.mock.lastCall?.[1]).toMatchObject({ priority: 'user' });
    // Nothing is asked of the account in use by itself.
    expect(s.catalogue.categories).not.toHaveBeenCalled();
    expect(s.catalogue.items).not.toHaveBeenCalled();
    expect(s.model.start).toBe('rail');
    expect(s.across.source.get()).toMatchObject({
      nickname: 'Trial Monday',
      other: false,
      named: true,
    });
    expect(s.across.source.get()?.choices.map(({ nickname }) => nickname)).toEqual([
      'Trial Monday',
      'Backup',
      'Spare',
    ]);
  });

  it('one source: named when it is another account’s, never a choice', async () => {
    const s = await setup();
    select(s, 'Drama');
    expect(s.across.source.get()).toEqual({
      nickname: 'Trial Monday',
      other: false,
      named: false,
      choices: [],
    });
    select(s, 'Westerns');
    expect(s.across.source.get()).toEqual({
      nickname: 'Backup',
      other: true,
      named: true,
      choices: [],
    });
    await flush();
    expect(shownFilms(s)).toHaveLength(3);
  });

  it('another source: the list on screen goes first, that one category is read, its call is the only one', async () => {
    const s = await setup();
    const answer = deferred<readonly ItemSummary[]>();
    s.titles.items.mockReturnValue(answer.promise);
    chooseSource(s, BACKUP);
    expect(s.model.list.get()).toEqual({ s: 'loading', slow: false });
    expect(shownFilms(s)).toEqual([]);
    expect(source(s)).toBe('Backup');
    expect(read(s)).toEqual(['Trial Monday 1001', 'Backup 2001']);
    // Another one before it came: its call is aborted.
    const signal = s.titles.items.mock.lastCall?.[1]?.signal;
    chooseSource(s, SPARE);
    expect(signal?.aborted).toBe(true);
    answer.resolve(filmsOf(SPARE, 4));
    await flush();
    expect(shownFilms(s)[0]).toBe('Film 1 of Spare');
    // The one shown again: nothing to do.
    chooseSource(s, SPARE);
    expect(read(s)).toHaveLength(3);
  });

  it('an account with two categories in the entry: the switch says which, closed too', async () => {
    const twice = group('Action', [
      member(MONDAY, 1, 'Action'),
      member(SPARE, 1, 'Action'),
      member(SPARE, 9, 'ACTION'),
    ]);
    const s = await setup({
      titles: answering(fakeTitles(), { groups: [twice], notes: [] }),
    });
    chooseSource(s, SPARE, 1);
    expect(s.across.source.get()).toMatchObject({ nickname: 'Spare', category: 'ACTION' });
    expect(read(s).pop()).toBe('Spare 3009');
    const grid = s.model.gridId.get();
    chooseSource(s, SPARE, 0);
    // A list of its own, with its own place.
    expect(s.model.gridId.get()).not.toBe(grid);
  });

  it('the choice is the entry’s, for the session: another entry and back; not after the view left All accounts', async () => {
    const s = await setup();
    chooseSource(s, BACKUP);
    select(s, 'Drama');
    select(s, 'Action');
    expect(source(s)).toBe('Backup');
    s.titles.forget();
    select(s, 'Drama');
    select(s, 'Action');
    expect(source(s)).toBe('Trial Monday');
  });

  it('"Use this account" keeps it: Backup in use, Spare still chosen', async () => {
    const s = await setup();
    chooseSource(s, SPARE);
    const again = await setup({ all: s.all, inUse: BACKUP });
    expect(source(again)).toBe('Spare');
  });

  it('sort is the device’s, for every account’s list', async () => {
    const s = await setup();
    await s.model.chooseOrder('a-z');
    chooseSource(s, BACKUP);
    expect(s.model.order.get()).toBe('a-z');
  });
});

describe('the address and Back (§12.2)', () => {
  it('names the member shown, its account when it isn’t the one in use; Favourites the section', async () => {
    const titles = answering(fakeTitles());
    titles.favourites.mockResolvedValue([favourite(BACKUP, filmOf(BACKUP, 1))]);
    const s = await setup({ titles });
    expect(railNames(s)).toEqual([FAVOURITES_ID, 'Action', 'Drama', 'Westerns']);
    expect(address(s)).toBe('/movies');
    select(s, 'Action');
    expect(address(s)).toBe('/movies/c/1001');
    chooseSource(s, BACKUP);
    expect(address(s)).toBe(`/movies/c/2001?acc=${BACKUP.id}`);
    s.model.select(FAVOURITES_ID);
    expect(address(s)).toBe('/movies');
  });

  it('a route opens the entry that holds its category, on that account', async () => {
    const s = await setup({ params: { catId: '3001', acc: SPARE.id } });
    expect(s.model.selected.get()?.name).toBe('Action');
    expect(source(s)).toBe('Spare');
    expect(read(s)).toEqual(['Spare 3001']);
    expect(s.model.start).toBe('grid');
    const own = await setup({ params: { catId: '1002' } });
    expect(own.model.selected.get()?.name).toBe('Drama');
    // A category that is gone: the first entry.
    const gone = await setup({ params: { catId: '1999' } });
    expect(gone.model.selected.get()?.name).toBe('Action');
  });

  it('Back comes back to the member and the place, waiting for that account’s answer', async () => {
    const s = await setup();
    chooseSource(s, SPARE);
    await flush();
    s.model.remember(s.model.items.get()[2] ?? null);
    const saved = s.host.snapshot?.();

    const titles = answering(fakeTitles());
    const whole = deferred<GroupedRail>();
    titles.rail.mockReturnValue(whole.promise);
    const back = await setup({ titles, saved });
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [MONDAY] })], notes: [] });
    expect(railNames(back)).toBe('loading');
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [MONDAY, SPARE] })], notes: [] });
    await flush();
    expect(source(back)).toBe('Spare');
    expect(back.model.entryIndex()).toBe(2);
    // What is on screen is no choice: another visit of the entry has the account in use's.
    expect(titles.choose).not.toHaveBeenCalled();
    expect(read(back)).toEqual(['Spare 3001']);
  });

  it('later than a second: the account in use’s list shows, and stays', async () => {
    const s = await setup();
    chooseSource(s, SPARE);
    const saved = s.host.snapshot?.();
    const titles = answering(fakeTitles());
    const whole = deferred<GroupedRail>();
    titles.rail.mockReturnValue(whole.promise);
    const back = await setup({ titles, saved });
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [MONDAY] })], notes: [] });
    back.clock.advance(PARTIAL_WAIT_MS);
    expect(source(back)).toBe('Trial Monday');
    whole.resolve(RAIL);
    await flush();
    expect(source(back)).toBe('Trial Monday');
    expect(read(back)).toEqual(['Trial Monday 1001']);
  });

  it('left before its rail came: the next Back still knows the entry and the member', async () => {
    const s = await setup();
    chooseSource(s, BACKUP);
    const saved = s.host.snapshot?.();
    const early = await setup({ titles: fakeTitles(), saved });
    expect(early.host.snapshot?.()).toMatchObject({
      categoryId: ACTION.key,
      source: { accountId: BACKUP.id, categoryId: '2001' },
    });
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
});

describe('accounts answer at their own pace', () => {
  it('what is in shows; the rest joins the end, and nothing of the open entry changes', async () => {
    const titles = answering(fakeTitles());
    const whole = deferred<GroupedRail>();
    titles.rail.mockReturnValue(whole.promise);
    const s = await setup({ titles });
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [MONDAY] }), DRAMA], notes: [] });
    await flush();
    expect(railNames(s)).toEqual(['Action', 'Drama']);
    expect(s.across.awaiting.get()).toBe(true);
    expect(s.across.source.get()).toMatchObject({ named: false, choices: [] });
    const list = s.model.list.get();
    whole.resolve({ ...RAIL, notes: [note(SPARE)] });
    await flush();
    expect(railNames(s)).toEqual(['Action', 'Drama', 'Westerns']);
    expect(s.across.awaiting.get()).toBe(false);
    expect(s.across.notes.get().map(({ accountId }) => accountId)).toEqual([SPARE.id]);
    expect(s.across.source.get()?.choices).toHaveLength(3);
    // The same films, not read again.
    expect(s.model.list.get()).toBe(list);
    expect(read(s)).toEqual(['Trial Monday 1001']);
  });

  it('the account in use late: the list on screen stays the other’s; the entry’s next visit has its own', async () => {
    const titles = answering(fakeTitles());
    const whole = deferred<GroupedRail>();
    titles.rail.mockReturnValue(whole.promise);
    const s = await setup({ titles });
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [BACKUP] })], notes: [] });
    expect(railNames(s)).toBe('loading');
    s.clock.advance(PARTIAL_WAIT_MS);
    await flush();
    expect(source(s)).toBe('Backup');
    whole.resolve(RAIL);
    await flush();
    expect(source(s)).toBe('Backup');
    expect(read(s)).toEqual(['Backup 2001']);
    // The switch marks the one on screen, not the one the entry would open on now.
    expect(s.across.source.get()?.choices.map((each) => [each.nickname, each.shown])).toEqual([
      ['Trial Monday', false],
      ['Backup', true],
      ['Spare', false],
    ]);
    select(s, 'Drama');
    select(s, 'Action');
    expect(source(s)).toBe('Trial Monday');
  });

  it('but one that failed gives way to it', async () => {
    const titles = answering(fakeTitles());
    const whole = deferred<GroupedRail>();
    titles.rail.mockReturnValue(whole.promise);
    titles.items.mockRejectedValueOnce(fail('PROVIDER_DOWN', 'load-category'));
    const s = await setup({ titles });
    railSoFar(titles, { groups: [group('Action', { n: 1, in: [BACKUP] })], notes: [] });
    s.clock.advance(PARTIAL_WAIT_MS);
    await flush();
    expect(s.model.list.get().s).toBe('failed');
    whole.resolve(RAIL);
    await flush();
    expect(source(s)).toBe('Trial Monday');
    expect(shownFilms(s)).toHaveLength(2);
  });

  it('no account answered: the failure is the first one’s; Try again reads again', async () => {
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

describe('a source that fails', () => {
  async function failed(): Promise<Setup> {
    const s = await setup({
      titles: answering(fakeTitles(), { ...RAIL, notes: [note(SPARE)] }),
    });
    s.titles.items.mockRejectedValueOnce(
      new AppFailure(appError('CATEGORY_TOO_LARGE', 'load-category')),
    );
    chooseSource(s, BACKUP);
    await flush();
    return s;
  }

  it('is named, about its account, and the switch still opens another', async () => {
    const s = await failed();
    expect(s.model.list.get()).toMatchObject({ s: 'failed' });
    expect(s.across.failing.get()).toBe(BACKUP.id);
    expect(s.across.source.get()).toMatchObject({ nickname: 'Backup', named: true });
    chooseSource(s, MONDAY);
    await flush();
    expect(s.across.failing.get()).toBeNull();
    expect(shownFilms(s)).toHaveLength(2);
  });

  it('chosen again, OK on its entry and Try again load it again, and ask the accounts the rail is without', async () => {
    const s = await failed();
    const rails = s.titles.rail.mock.calls.length;
    s.titles.items.mockRejectedValueOnce(fail('PROVIDER_DOWN', 'load-category'));
    chooseSource(s, BACKUP);
    await flush();
    expect(s.model.list.get().s).toBe('failed');
    s.model.select(ACTION.key);
    await flush();
    expect(source(s)).toBe('Backup');
    expect(shownFilms(s)).toHaveLength(3);
    expect(s.titles.rail.mock.calls.length).toBe(rails + 1);
  });

  it('the account in use’s only source that fails is named too', async () => {
    const s = await setup();
    s.titles.items.mockRejectedValueOnce(fail('PROVIDER_DOWN', 'load-category'));
    select(s, 'Drama');
    await flush();
    expect(s.across.source.get()).toMatchObject({ nickname: 'Trial Monday', named: true });
    expect(s.across.failing.get()).toBe(MONDAY.id);
  });

  it('a slow one cancelled: not an error; Try again takes the same source', async () => {
    const s = await setup();
    s.titles.items.mockReturnValueOnce(new Promise(() => undefined));
    chooseSource(s, BACKUP);
    s.model.cancel();
    expect(s.model.list.get()).toEqual({ s: 'cancelled' });
    expect(s.across.failing.get()).toBeNull();
    // An answer behind it doesn't start it again.
    s.titles.change({ what: 'rail' });
    await flush();
    expect(s.model.list.get()).toEqual({ s: 'cancelled' });
    s.model.retry();
    await flush();
    expect(shownFilms(s)[0]).toBe('Film 1 of Backup');
  });
});

describe('cards, badges and chips are the member’s', () => {
  it('a film opens its account’s page over that account’s films (OD-17)', async () => {
    const s = await setup();
    chooseSource(s, BACKUP);
    await flush();
    const item = s.model.items.get()[1];
    if (item === undefined) throw new Error('no film');
    s.model.open(item);
    const [, opened, account, list] = s.details.mock.lastCall ?? [];
    expect(opened).toBe(item);
    expect(account).toBe(BACKUP.id);
    expect(list?.index).toBe(1);
    expect(list?.entries.map(({ itemKey }) => itemKey)).toEqual(
      s.model.items.get().map((each) => itemKeyOf(BACKUP.libraryKey, 'movie', each.id)),
    );
  });

  it('the account in use’s names no account', async () => {
    const s = await setup();
    const item = s.model.items.get()[0];
    if (item === undefined) throw new Error('no film');
    s.model.open(item);
    expect(s.details.mock.lastCall?.[2]).toBeUndefined();
  });

  it('ticks and bars come from its library', async () => {
    const item = filmOf(BACKUP, 1);
    const key = itemKeyOf(BACKUP.libraryKey, 'movie', item.id);
    const record = { itemKey: key } as Progress;
    const all = together({
      titles: answering(fakeTitles()),
      badges: new Map([[key, { fav: true, progress: 'watched' }]]),
      progress: new Map([[key, record]]),
    });
    const s = await setup({ all });
    chooseSource(s, BACKUP);
    await flush();
    const first = s.model.items.get()[0];
    if (first === undefined) throw new Error('no film');
    expect(s.model.badgeKey(first)).toBe(key);
    expect(s.model.badges.get()?.get(key)).toEqual({ fav: true, progress: 'watched' });
    expect(s.model.progressOf(first)).toBe(record);
  });

  it('chips: every category of its account, hidden ones too, without what the shown one says', async () => {
    const french = group('Action', [
      member(MONDAY, 1, 'FR | Action', { langTags: ['fr'] }),
      member(BACKUP, 1, 'Action'),
    ]);
    const titles = answering(fakeTitles(), { groups: [french], notes: [] });
    titles.categories.mockImplementation((id) =>
      id === MONDAY.id
        ? [
            member(MONDAY, 1, 'FR | Action', { langTags: ['fr'] }).category,
            member(MONDAY, 7, 'AR | Action', { langTags: ['ar'] }).category,
          ]
        : [],
    );
    const s = await setup({ titles });
    const both = filmOf(MONDAY, 1, { categoryIds: ['1001', '1007'] });
    expect(s.model.chips.get().all(both)).toEqual(['FR', 'AR']);
    expect(s.model.chips.get().card(both)).toEqual(['AR']);
    chooseSource(s, BACKUP);
    // Backup's 1001 and 1007 are other categories.
    expect(s.model.chips.get().all(both)).toEqual([]);
  });
});

describe('Favourites across the accounts (§11.1)', () => {
  /** Two servers that number two films the same. */
  const MINE = favourite(MONDAY, filmOf(MONDAY, 1, { id: '7' }), ['fr']);
  const THEIRS = favourite(BACKUP, filmOf(BACKUP, 1, { id: '7', categoryIds: ['2001'] }));
  const starred = (titles = answering(fakeTitles())): FakeTitles => {
    titles.favourites.mockResolvedValue([THEIRS, MINE]);
    titles.categories.mockImplementation((id) =>
      id === BACKUP.id ? [member(BACKUP, 1, 'AR | Action', { langTags: ['ar'] }).category] : [],
    );
    return titles;
  };

  it('head the rail and open first, as the libraries order them, with no request and no source', async () => {
    const s = await setup({ titles: starred() });
    expect(railNames(s)).toEqual([FAVOURITES_ID, 'Action', 'Drama', 'Westerns']);
    expect(shownFilms(s)).toEqual(['Film 1 of Backup', 'Film 1 of Trial Monday']);
    expect(s.titles.items).not.toHaveBeenCalled();
    expect(s.across.source.get()).toBeNull();
    expect(s.model.canHide(s.model.selected.get())).toBe(false);
  });

  it('each card is its own account’s: its page, its badge, its chips, its place', async () => {
    const s = await setup({ titles: starred() });
    s.model.open(THEIRS.item);
    expect(s.details.mock.lastCall?.slice(1)).toEqual([THEIRS.item, BACKUP.id, undefined]);
    s.model.open(MINE.item);
    expect(s.details.mock.lastCall?.[2]).toBeUndefined();
    expect(s.model.badgeKey(THEIRS.item)).toBe(THEIRS.itemKey);
    expect(s.model.badgeKey(MINE.item)).toBe(MINE.itemKey);
    // The tags its record saved, else its categories' in its own account.
    expect(s.model.chips.get().card(MINE.item)).toEqual(['FR']);
    expect(s.model.chips.get().card(THEIRS.item)).toEqual(['AR']);
    s.model.remember(MINE.item);
    expect(s.model.entryIndex()).toBe(1);
  });

  it('one saved before clean titles: clean on its card and for its page, with its chips (US-29b)', async () => {
    const raw = 'FR - Film 9 (2021) [مترجم] 4K';
    const old = favourite(BACKUP, filmOf(BACKUP, 9, { name: raw, title: raw }));
    const titles = starred();
    titles.favourites.mockResolvedValue([old, MINE]);
    const s = await setup({ titles });
    const state = s.model.list.get();
    const [first, second] = state.s === 'ready' ? state.items : [];
    expect(first).toEqual({ ...old.item, title: 'Film 9', year: 2021 });
    expect(second).toBe(MINE.item);
    // Its own name's marks, and the tags of its category in its own account.
    expect(s.model.chips.get().card(first!)).toEqual(['FR', 'AR', 'SUB']);
    // Still its own account's.
    s.model.open(first!);
    expect(s.details.mock.lastCall?.slice(1)).toEqual([first, BACKUP.id, undefined]);
    expect(s.model.badgeKey(first!)).toBe(old.itemKey);
  });

  it('an account’s categories that come later give its favourites their chips', async () => {
    const titles = answering(fakeTitles());
    const whole = deferred<GroupedRail>();
    titles.rail.mockReturnValue(whole.promise);
    titles.favourites.mockResolvedValue([THEIRS]);
    const s = await setup({ titles });
    railSoFar(titles, { groups: [DRAMA], notes: [] });
    await flush();
    expect(s.model.chips.get().card(THEIRS.item)).toEqual([]);
    starred(titles);
    whole.resolve(RAIL);
    await flush();
    expect(s.model.chips.get().card(THEIRS.item)).toEqual(['AR']);
  });

  it('a star on another screen: they follow; emptied, they stay until left', async () => {
    const s = await setup({ titles: starred() });
    s.titles.favourites.mockResolvedValue([THEIRS]);
    s.titles.change({ what: 'favourites' });
    await flush();
    expect(shownFilms(s)).toEqual(['Film 1 of Backup']);
    s.titles.favourites.mockResolvedValue([]);
    s.titles.change({ what: 'favourites' });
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

  it('the list shown was revalidated: read again in place; another account’s isn’t', async () => {
    const s = await setup();
    s.titles.change({ what: 'items', accountId: BACKUP.id, categoryId: '2001' });
    expect(read(s)).toHaveLength(1);
    s.titles.items.mockResolvedValue(filmsOf(MONDAY, 3));
    s.titles.change({ what: 'items', accountId: MONDAY.id, categoryId: '1001' });
    expect(s.model.list.get().s).toBe('ready');
    await flush();
    expect(shownFilms(s)).toHaveLength(3);
  });

  it('the source shown is hidden in its library: the entry’s first takes its place', async () => {
    const s = await setup();
    chooseSource(s, BACKUP);
    await flush();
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
    expect(source(s)).toBe('Trial Monday');
    expect(shownFilms(s)).toHaveLength(2);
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
