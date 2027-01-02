// Home's model under All accounts (US-69 AC3, AC8, AC10; ADR-0020 §10; 05 §4.5): the rows from every
// taking-part account's library and what each card opens or plays, in its own account; the rows
// that change in place with the view and who takes part, never through an empty Home; and what Home
// reads of the accounts, in the background, without waiting for one that is slow or down.
// Stand-ins and a manual Clock; placeholders only.
import { fail, itemKeyOf, splitItemKey, type AccountId } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { copy, fakeCopies, SPARE } from '../live/grouped.test-support.ts';
import { manualClock } from '../player/test-support.tsx';
import { HOME_TURNS } from './accounts.ts';
import { createHomeModel, UP_NEXT_WAIT_MS, type HomeModel } from './home-model.ts';
import {
  BACKUP,
  CABIN,
  MAIN,
  household,
  movedTo,
  type Household,
  type MemberContent,
} from './household.test-support.ts';
import { accountOf, cardKey, isGrouped } from './rows.ts';
import {
  ACCOUNT,
  episode,
  fakeDetails,
  fakePlayer,
  favourite,
  inProgress,
  NO_CATEGORIES,
  played,
  seriesDetail,
} from './test-support.tsx';
import type { HomeAccount, HomeRow, HomeRowId, UpNextMemory } from './types.ts';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const WATCHED = 2990;

/** The items of the row `Id`. */
type ItemsOf<Row extends HomeRow, Id> = Row extends unknown
  ? Id extends Row['id']
    ? Row['items']
    : never
  : never;

const live: HomeModel[] = [];
afterEach(() => {
  for (const model of live.splice(0)) model.dispose();
});

function start(home: Household, memory: UpNextMemory = { details: new Map() }) {
  const clock = manualClock();
  const player = fakePlayer();
  const navigate = vi.fn<(path: string) => boolean>(() => true);
  const navigation = { navigate };
  const showToast = vi.fn();
  const account = writable<HomeAccount | null>(ACCOUNT);
  const ctx = {
    clock,
    navigation,
    accounts: home.pages,
    overlays: { showToast },
    i18n: { translator: writable({ t: (key: string) => key }) },
    services: {
      catalogue: home.first.catalogue.service,
      library: home.first.library.service,
      across: home.across,
    },
  } as unknown as AppContext;
  const model = createHomeModel(
    ctx,
    { account, player, details: fakeDetails(), accounts: home.home },
    memory,
  );
  live.push(model);
  const row = <Id extends HomeRowId>(id: Id) =>
    (model.rows.get().find((each) => each.id === id)?.items ?? []) as ItemsOf<HomeRow, Id>;
  /** A row's cards: "Main movie:1". */
  const cards = (id: HomeRowId): string[] =>
    (row(id) as readonly Parameters<typeof cardKey>[0][]).map((item) => {
      const name = home.members.find((member) => member.id === accountOf(item))?.nickname;
      const parts = splitItemKey(cardKey(item));
      return `${name ?? '-'} ${parts?.kind ?? ''} ${parts?.providerId ?? ''}`;
    });
  return { model, clock, player, navigate, navigation, account, showToast, row, cards };
}

const main = (content: Partial<MemberContent> = {}): MemberContent => ({
  account: MAIN,
  nickname: 'Main',
  ...content,
});
const backup = (content: Partial<MemberContent> = {}): MemberContent => ({
  account: BACKUP,
  nickname: 'Backup',
  ...content,
});
const cabin = (content: Partial<MemberContent> = {}): MemberContent => ({
  account: CABIN,
  nickname: 'Cabin',
  ...content,
});

/** "Film 1" with its year, which the other server's doesn't say. */
const DATED = { title: 'Film 1', year: 2019 };

describe('the rows, from every taking-part account (US-69 AC3)', () => {
  it('Continue watching newest first, the favourites as they were added, each with its account', async () => {
    const { model, cards } = start(
      household([
        main({
          continueWatching: [inProgress('movie', '1', { updatedAt: 5, snapshot: DATED })],
          movie: [favourite('movie', '10', {}, 2)],
          series: [favourite('series', '20', {}, 9)],
        }),
        backup({
          continueWatching: [
            inProgress('movie', '1', { updatedAt: 8 }),
            inProgress('episode', '3', { updatedAt: 2 }),
          ],
          movie: [favourite('movie', '11', {}, 1)],
        }),
        cabin({ continueWatching: [inProgress('movie', '4', { updatedAt: 6 })] }),
      ]),
    );
    await tick();
    expect(model.rows.get().map(({ id }) => id)).toEqual(['continue', 'movies', 'series']);
    expect(cards('continue')).toEqual([
      'Backup movie 1',
      'Cabin movie 4',
      'Main movie 1',
      'Backup episode 3',
    ]);
    // "Film 1" with a year here and without one there may be two films: two cards (US-71 AC2).
    expect(cards('movies')).toEqual(['Backup movie 11', 'Main movie 10']);
    expect(cards('series')).toEqual(['Main series 20']);
  });

  it('Up next reads each series from its card’s account, and plays the episode there', async () => {
    const home = household([
      main({
        records: [played(episode('40', 1, 3), WATCHED, 5)],
        seriesDetails: [seriesDetail('40')],
      }),
      backup({
        records: [played(episode('40', 1, 1), WATCHED, 7, { langTags: ['fr'] })],
        seriesDetails: [seriesDetail('40', [2])],
      }),
    ]);
    const { model, cards, row, player, navigation } = start(home);
    await tick();
    expect(cards('upnext')).toEqual(['Backup series 40', 'Main series 40']);
    const [first, second] = home.members;
    expect(first?.catalogue.seriesDetail).toHaveBeenCalledExactlyOnceWith('40', {
      priority: 'background',
    });
    expect(second?.catalogue.seriesDetail).toHaveBeenCalledOnce();
    const [theirs, mine] = row('upnext');
    if (theirs === undefined || mine === undefined) throw new Error('two cards');
    model.playNext(theirs);
    expect(player.play).toHaveBeenLastCalledWith(
      navigation,
      expect.objectContaining({
        accountId: BACKUP.id,
        itemKey: itemKeyOf(BACKUP.libraryKey, 'episode', episode('40', 1, 2).id),
        seriesId: '40',
        langHint: ['fr'],
      }),
    );
    model.playNext(mine);
    expect(player.play).toHaveBeenLastCalledWith(
      navigation,
      expect.objectContaining({
        accountId: MAIN.id,
        itemKey: itemKeyOf(MAIN.libraryKey, 'episode', episode('40', 2, 1).id),
      }),
    );
  });

  it('listens to another account only once it gave an old copy, and reads the series again then', async () => {
    const home = household([
      main(),
      backup({
        records: [played(episode('40', 1, 1), WATCHED, 4), played(episode('40', 1, 2), WATCHED, 5)],
        seriesDetails: [seriesDetail('40', [2])],
      }),
    ]);
    const { catalogue } = home.members[1] ?? {};
    if (catalogue === undefined) throw new Error('no catalogue');
    const listen = vi.spyOn(catalogue.service, 'onRevalidated');
    const first = start(home);
    await tick();
    // A fresh copy: its session is let go.
    expect(listen).not.toHaveBeenCalled();
    expect(first.cards('upnext')).toEqual([]);
    first.model.dispose();
    const answer = catalogue.seriesDetail.getMockImplementation();
    catalogue.seriesDetail.mockImplementationOnce(async (id, o) => ({
      ...(await (answer?.(id, o) ?? Promise.reject(new Error('no answer')))),
      stale: true,
    }));
    const next = start(home);
    await tick();
    expect(listen).toHaveBeenCalledOnce();
    // The provider added an episode: the repository read it behind the old copy.
    catalogue.details.set('40', seriesDetail('40', [3]));
    catalogue.revalidated({ ref: { store: 'series-detail', id: '40' }, changed: true } as never);
    await tick();
    expect(next.cards('upnext')).toEqual(['Backup series 40']);
  });

  it('a favourite channel is one tile, whatever the accounts that have it', async () => {
    const home = household([
      main({ live: [favourite('live', '7', { title: 'News' })] }),
      backup({
        live: [
          favourite('live', '70', { title: 'News' }),
          favourite('live', '71', { title: 'Sport', langTags: ['ar'] }),
        ],
      }),
    ]);
    const { model, cards, row, player } = start(home);
    await tick();
    expect(cards('channels')).toEqual(['Main live 7', 'Backup live 71']);
    const [news, sport] = row('channels');
    if (news === undefined || sport === undefined) throw new Error('two channels');
    model.open(sport);
    const ctx = player.play.mock.calls[0]?.[1];
    expect(ctx).toMatchObject({
      accountId: BACKUP.id,
      itemKey: itemKeyOf(BACKUP.libraryKey, 'live', '71'),
      langHint: ['ar'],
      zapList: { listId: 'group::favourites', index: 1 },
    });
    // Its list is Live TV's Favourites: a zap crosses accounts, and a failed channel has its others.
    const { zapList } = ctx ?? {};
    expect(zapList?.entries.map(({ accountId }) => accountId)).toEqual([MAIN.id, BACKUP.id]);
    model.open(news);
    const played = player.play.mock.calls[1]?.[1];
    expect(played?.zapList?.entries).toBe(zapList?.entries);
    expect(played).not.toHaveProperty('langHint');
    if (played === undefined) throw new Error('nothing played');
    expect(home.home.zap.sourcesOf(played)?.map(({ accountId }) => accountId)).toEqual([
      MAIN.id,
      BACKUP.id,
    ]);
  });

  it('its sheet plays another of its sources, and takes its star off every account', async () => {
    const home = household([
      main({ live: [favourite('live', '7', { title: 'News' })] }),
      backup({ live: [favourite('live', '70', { title: 'News' })] }),
    ]);
    const { model, row, player } = start(home);
    await tick();
    const [news] = row('channels');
    if (news === undefined || !isGrouped(news)) throw new Error('one channel');
    const second = news.sources[1];
    if (second === undefined) throw new Error('two sources');
    model.playFrom(news, second);
    const ctx = player.play.mock.lastCall?.[1];
    expect(ctx).toMatchObject({ accountId: BACKUP.id, zapList: { index: 0 } });
    expect(ctx?.zapList?.entries.map(({ accountId }) => accountId)).toEqual([BACKUP.id]);
    model.unstar(news);
    expect(home.setFavourite).toHaveBeenCalledExactlyOnceWith(news, false);
  });

  it('its sheet asks the household’s others for it, and only then (US-72)', async () => {
    const home = household([
      main({ live: [favourite('live', '7', { title: 'News' })] }),
      backup({ live: [] }),
    ]);
    const finder = fakeCopies();
    const { model, row } = start({ ...home, home: { ...home.home, copies: finder.load } });
    await tick();
    const [news] = row('channels');
    if (news === undefined || !isGrouped(news)) throw new Error('one channel');
    expect(finder.load).not.toHaveBeenCalled();
    const found = model.elsewhere(news, new AbortController().signal);
    await tick();
    finder.answer(copy(7, SPARE));
    expect(found?.get().sources.map(({ accountId }) => accountId)).toEqual([SPARE.id]);
    expect(finder.asked[0]?.exclude).toEqual([MAIN.id]);
  });

  it('a star on another screen changes the channels, and only then', async () => {
    const home = household([main({ live: [favourite('live', '7')] }), backup()]);
    const { model, cards } = start(home);
    await tick();
    const seen = vi.fn();
    model.rows.subscribe(seen);
    // The rail read again: the same favourites, nothing drawn again.
    home.changed('rail');
    await tick();
    expect(seen).not.toHaveBeenCalled();
    home.members[1]?.library.live.set([movedTo(favourite('live', '8'), BACKUP)]);
    home.changed('favourites');
    await tick();
    expect(cards('channels')).toEqual(['Main live 7', 'Backup live 8']);
    expect(seen).toHaveBeenCalledOnce();
  });
});

describe('a card of another account (US-69 AC3; ADR-0020 §10.4, §10.5)', () => {
  const both = () =>
    household([
      main({
        continueWatching: [
          inProgress('movie', '1', { positionSec: 300, updatedAt: 1, snapshot: DATED }),
        ],
        movie: [favourite('movie', '10', { year: 2019 })],
      }),
      backup({
        continueWatching: [inProgress('movie', '1', { positionSec: 754, updatedAt: 2 })],
        movie: [favourite('movie', '10', {}, 2)],
        series: [favourite('series', 'a b', {}, 3)],
      }),
    ]);

  it('resumes, or starts over, in its account, from its own library’s position', async () => {
    const { model, row, player, navigation } = start(both());
    await tick();
    const [theirs, mine] = row('continue');
    if (theirs === undefined || mine === undefined) throw new Error('two cards');
    model.resume(theirs);
    model.resume(mine);
    model.startOver(theirs);
    expect(player.play.mock.calls.map(([, ctx]) => [ctx.accountId, ctx.startAtSec])).toEqual([
      [BACKUP.id, 754],
      [MAIN.id, 300],
      [BACKUP.id, undefined],
    ]);
    expect(player.play.mock.calls[0]?.[0]).toBe(navigation);
    expect(player.play.mock.calls[0]?.[1].itemKey).toBe(itemKeyOf(BACKUP.libraryKey, 'movie', '1'));
  });

  it('is removed from its server’s library only, with the toast', async () => {
    const home = both();
    const { model, row, cards, showToast } = start(home);
    await tick();
    const [theirs] = row('continue');
    if (theirs === undefined) throw new Error('no card');
    expect(await model.remove(theirs)).toBe(true);
    expect(cards('continue')).toEqual(['Main movie 1']);
    expect(home.first.library.removeProgress).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledExactlyOnceWith({ text: 'movie.continue.removed' });
  });

  it('opens its page with its account in the route; the account in use’s without', async () => {
    const { model, row, navigate } = start(both());
    await tick();
    for (const film of row('movies')) model.open(film);
    for (const series of row('series')) model.open(series);
    expect(navigate.mock.calls.map(([path]) => path)).toEqual([
      '/movie/10',
      `/movie/10?acc=${BACKUP.id}`,
      `/show/a%20b?acc=${BACKUP.id}`,
    ]);
  });
});

describe('the rows change in place (US-69 AC4, AC6, AC10)', () => {
  const two = () =>
    household([
      main({ movie: [favourite('movie', '10')], live: [favourite('live', '7')] }),
      backup({ movie: [favourite('movie', '11', {}, 2)], live: [favourite('live', '8')] }),
      cabin({ movie: [favourite('movie', '12', {}, 3)] }),
    ]);
  /** Every list of rows drawn since, in short. */
  const drawn = ({ model, cards }: ReturnType<typeof start>): string[] => {
    const seen: string[] = [];
    model.rows.subscribe(() => seen.push([...cards('channels'), ...cards('movies')].join(', ')));
    return seen;
  };

  it('an account that expires takes its cards with it, and brings them back', async () => {
    const home = two();
    const s = start(home);
    await tick();
    const seen = drawn(s);
    home.expire(CABIN);
    await tick();
    home.back(CABIN);
    await tick();
    expect(seen).toEqual([
      'Main live 7, Backup live 8, Main movie 10, Backup movie 11',
      'Main live 7, Backup live 8, Main movie 10, Backup movie 11, Cabin movie 12',
    ]);
  });

  it('one left taking part, or one chosen: the account in use’s own Home, and back', async () => {
    const home = two();
    const s = start(home);
    await tick();
    const seen = drawn(s);
    home.view.set('one');
    // No account on its cards: exactly the Home of one account.
    expect(s.cards('movies')).toEqual(['- movie 10']);
    s.model.open(s.row('movies')[0] ?? favourite('movie', 'none'));
    expect(s.navigate).toHaveBeenLastCalledWith('/movie/10');
    home.view.set('all');
    await tick();
    expect(seen).toEqual([
      '- live 7, - movie 10',
      'Main live 7, Backup live 8, Main movie 10, Backup movie 11, Cabin movie 12',
    ]);
    // An old source never writes over the new one.
    home.first.library.movie.set([]);
    expect(s.cards('movies')).toEqual(['Backup movie 11', 'Cabin movie 12']);
  });

  it('while a library is read again (another account put in use), the rows on screen stay', async () => {
    const home = two();
    const s = start(home);
    await tick();
    const seen = drawn(s);
    const { state } = home.first.library;
    state.set({ ...state.get(), loaded: false });
    expect(seen).toEqual([]);
    expect(s.cards('movies')).toHaveLength(3);
    state.set({ ...state.get(), loaded: true });
    // Whole again, and never without its cards in between.
    expect(new Set(seen)).toEqual(
      new Set(['Main live 7, Backup live 8, Main movie 10, Backup movie 11, Cabin movie 12']),
    );
    expect(s.model.loaded.get()).toBe(true);
  });
});

describe('an account that is slow or down never keeps Home waiting', () => {
  const never = () => new Promise<never>(() => undefined);

  it('its series details: the rows are drawn without them, and its series join when they come', async () => {
    const home = household([
      main({ movie: [favourite('movie', '10')] }),
      backup({ records: [played(episode('40', 1, 1), WATCHED, 5)] }),
    ]);
    home.members[1]?.catalogue.seriesDetail.mockImplementation(never);
    home.members[1]?.catalogue.categories.mockImplementation(never);
    const { model, clock, cards } = start(home);
    await tick();
    expect(model.loaded.get()).toBe(false);
    clock.advance(UP_NEXT_WAIT_MS);
    expect(model.loaded.get()).toBe(true);
    expect(cards('movies')).toEqual(['Main movie 10']);
  });
});

describe('Live TV’s lists are warmed for every taking-part account (ADR-0020 §10.6)', () => {
  const warmed = (home: Household): string[] =>
    home.members.flatMap(({ nickname, catalogue }) =>
      catalogue.categories.mock.calls.map((call) => `${nickname} ${JSON.stringify(call)}`),
    );

  it('the account in use at once, the others once the rows are drawn; each once', async () => {
    const home = household([main({ loaded: false }), backup(), cabin()]);
    start(home);
    await tick();
    const call = '["live",{"priority":"background"}]';
    expect(warmed(home)).toEqual([`Main ${call}`]);
    const { state } = home.first.library;
    state.set({ ...state.get(), loaded: true });
    await tick();
    expect(warmed(home)).toEqual([`Main ${call}`, `Backup ${call}`, `Cabin ${call}`]);
    home.changed('rail');
    await tick();
    expect(warmed(home)).toHaveLength(3);
  });

  it('not one that takes no part; one that comes back, then', async () => {
    const home = household([main(), backup(), cabin()]);
    home.expire(CABIN);
    start(home);
    await tick();
    expect(warmed(home)).toHaveLength(2);
    home.back(CABIN);
    await tick();
    expect(warmed(home)).toHaveLength(3);
  });

  it('accounts that never answer give their turn to the next ones after a second', async () => {
    const others = Array.from({ length: HOME_TURNS + 2 }, (_, i) => ({
      account: { ...CABIN, id: `${CABIN.id}${String(i)}` as AccountId },
      nickname: `Other ${String(i)}`,
    }));
    const home = household([main(), ...others]);
    let asked = 0;
    for (const { catalogue } of home.members) {
      catalogue.categories.mockImplementation(() => {
        asked += 1;
        return new Promise(() => undefined);
      });
    }
    const { clock } = start(home);
    await tick();
    expect(asked).toBe(HOME_TURNS);
    clock.advance(1_000);
    await tick();
    expect(asked).toBe(home.members.length);
  });

  it('a few accounts at once; when Home closes the others never start, and what runs goes on', async () => {
    const others = Array.from({ length: HOME_TURNS + 2 }, (_, i) => ({
      account: { ...CABIN, id: `${CABIN.id}${String(i)}` as AccountId },
      nickname: `Other ${String(i)}`,
    }));
    const home = household([main(), ...others]);
    const asked: (AbortSignal | undefined)[] = [];
    const answers: (() => void)[] = [];
    for (const { catalogue } of home.members) {
      catalogue.categories.mockImplementation((...[, o]) => {
        asked.push((o as { signal?: AbortSignal }).signal);
        return new Promise((resolve) => answers.push(() => resolve(NO_CATEGORIES)));
      });
    }
    const { model } = start(home);
    await tick();
    expect(asked).toHaveLength(HOME_TURNS);
    answers[1]?.();
    await tick();
    expect(asked).toHaveLength(HOME_TURNS + 1);
    model.dispose();
    for (const answer of answers) answer();
    await tick();
    expect(asked).toHaveLength(HOME_TURNS + 1);
    // No signal: Live TV, opened meanwhile, joins the ones that run.
    expect(asked.every((signal) => signal === undefined)).toBe(true);
  });

  it('a list that fails is Live TV’s to say: the next account’s is read', async () => {
    const home = household([main(), backup(), cabin()]);
    home.members[1]?.catalogue.categories.mockRejectedValue(
      fail('PROVIDER_UNREACHABLE', 'load-categories'),
    );
    start(home);
    await tick();
    expect(warmed(home)).toHaveLength(3);
  });
});

describe('one account saved, or one chosen (US-69 AC8; ADR-0020 §10.7)', () => {
  it('today’s reads and requests: one list of live categories, its own library, nothing of the others', async () => {
    const home = household([
      main({
        records: [played(episode('40', 1, 1), WATCHED, 5)],
        seriesDetails: [seriesDetail('40')],
        live: [favourite('live', '7')],
      }),
      backup({ live: [favourite('live', '8')] }),
    ]);
    home.view.set('one');
    const { model, row, player } = start(home);
    await tick();
    expect(home.first.catalogue.categories).toHaveBeenCalledExactlyOnceWith('live', {
      priority: 'background',
    });
    expect(home.first.catalogue.seriesDetail).toHaveBeenCalledOnce();
    expect(home.members[1]?.catalogue.categories).not.toHaveBeenCalled();
    expect(home.members[1]?.catalogue.seriesDetail).not.toHaveBeenCalled();
    expect(home.favourites).not.toHaveBeenCalled();
    const [channel] = row('channels');
    if (channel === undefined) throw new Error('no channel');
    model.open(channel);
    expect(player.play.mock.calls[0]?.[1]).toMatchObject({
      accountId: MAIN.id,
      zapList: { listId: 'favourites' },
    });
  });
});

describe('one card for a title, whichever accounts have it (US-71 AC7, AC8)', () => {
  const film = { title: 'Shared', year: 2021 };
  const both = () =>
    household([
      main({
        continueWatching: [
          { ...inProgress('movie', '1', { positionSec: 300, updatedAt: 1 }), snapshot: film },
        ],
        movie: [favourite('movie', '1', film, 1), favourite('movie', '9', {}, 3)],
      }),
      backup({
        continueWatching: [
          { ...inProgress('movie', '2', { positionSec: 754, updatedAt: 2 }), snapshot: film },
        ],
        movie: [favourite('movie', '2', film, 2)],
      }),
    ]);

  it('Continue watching has it once, at its newest minute, and removes it everywhere', async () => {
    const home = both();
    const { model, row, cards, player, showToast } = start(home);
    await tick();
    expect(cards('continue')).toEqual(['Backup movie 2']);
    const [card] = row('continue');
    if (card === undefined) throw new Error('no card');
    model.resume(card);
    expect(player.play.mock.lastCall?.[1]).toMatchObject({ accountId: BACKUP.id, startAtSec: 754 });
    // Known by its card from now on, so its minute goes to both when it is left.
    expect(
      home.across
        .loaded()
        ?.cardMemory.of(card.itemKey)
        ?.sources.map(({ accountId }) => accountId),
    ).toEqual([BACKUP.id, MAIN.id]);
    expect(await model.remove(card)).toBe(true);
    expect(cards('continue')).toEqual([]);
    for (const { library } of home.members) {
      expect(library.removeProgress).toHaveBeenCalledOnce();
    }
    expect(showToast).toHaveBeenCalledExactlyOnceWith({ text: 'movie.continue.removed' });
  });

  it('its star is one card, which opens the copy begun last', async () => {
    const { model, row, cards, navigate } = start(both());
    await tick();
    expect(cards('movies')).toEqual(['Main movie 1', 'Main movie 9']);
    const [card] = row('movies');
    if (card === undefined) throw new Error('no card');
    model.open(card);
    expect(navigate).toHaveBeenCalledExactlyOnceWith(`/movie/2?acc=${BACKUP.id}`);
  });

  it('a series is once in Up next, after the episode played last, in its account', async () => {
    const show = { title: 'Series 40 · S01E01', year: 2020 };
    const { cards } = start(
      household([
        main({
          records: [{ ...played(episode('40', 1, 1), WATCHED, 5, show), season: 1, episode: 1 }],
          seriesDetails: [seriesDetail('40')],
        }),
        backup({
          records: [{ ...played(episode('41', 1, 1), WATCHED, 7, show), season: 1, episode: 1 }],
          seriesDetails: [seriesDetail('41')],
        }),
      ]),
    );
    await tick();
    expect(cards('upnext')).toEqual(['Backup series 41']);
  });

  it('one account left: its own rows still remove the title from the ended one’s library', async () => {
    const home = both();
    home.expire(BACKUP);
    const { model, row, cards } = start(home);
    await tick();
    expect(cards('continue')).toEqual(['- movie 1']);
    const [card] = row('continue');
    if (card === undefined) throw new Error('no card');
    await model.remove(card);
    expect(home.members[1]?.library.removeProgress).toHaveBeenCalledOnce();
  });

  it('one account left and the one in use ended: the rows of the one left, whose film plays from it, its minute in its library', async () => {
    const home = both();
    const { model, row, cards, player } = start(home);
    await tick();
    home.expire(MAIN);
    await tick();
    expect(cards('continue')).toEqual(['Backup movie 2']);
    expect(cards('movies')).toEqual(['Backup movie 2']);
    const [card] = row('continue');
    if (card === undefined) throw new Error('no card');
    expect(card.libraryKey).toBe(BACKUP.libraryKey);
    model.resume(card);
    expect(player.play.mock.lastCall?.[1]).toMatchObject({
      accountId: BACKUP.id,
      itemKey: card.itemKey,
      startAtSec: 754,
    });
    // Nothing of the ended one is taken away: renewed, its own are back with it.
    for (const { library } of home.members) expect(library.removeProgress).not.toHaveBeenCalled();
    expect(home.first.library.movie.get()).toHaveLength(2);
    home.back(MAIN);
    await tick();
    expect(cards('continue')).toEqual(['Backup movie 2']);
    expect(cards('movies')).toEqual(['Main movie 1', 'Main movie 9']);
  });

  it('one account chosen: its own library alone, as before', async () => {
    const home = both();
    home.view.set('one');
    const { model, row } = start(home);
    await tick();
    const [card] = row('continue');
    if (card === undefined) throw new Error('no card');
    await model.remove(card);
    expect(home.members[1]?.library.removeProgress).not.toHaveBeenCalled();
  });
});
