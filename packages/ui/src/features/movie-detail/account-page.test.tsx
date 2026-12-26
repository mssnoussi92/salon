// The film page of another saved account (US-69 AC3; ADR-0020 §12; 05 §4.8) in the real shell: the
// route names the account, the page reads that account's catalogue and never the one in use's, ends
// its meta line with the account's name, and Play plays from it; ☆ and the resume point are that
// account's server's (US-69b), read and written in its own library; a removed account's route opens
// Home's place; one saved account: as before. Placeholders only.
import { appError, AppFailure, itemKeyOf, type Favourite, type Progress } from '@salon/core/domain';
import type { OtherSourcesMode } from '@salon/core/app';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountPages, PageAccount } from '../../shell/types.ts';
import { listsByTitle } from '../../shell/by-title.test-support.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { testLibrary } from '../browse/test-support.tsx';
import { streamLinkEn } from '../stream-link/messages.en.ts';
import { movieEn } from './messages.en.ts';
import {
  ACCOUNT,
  cached,
  chosenFilm,
  detail,
  detailCatalogue,
  fakeAcross,
  fakePages,
  OTHER,
  listOf,
  phone,
  routeSelector,
  settle,
  sourceLists,
  startDetail,
  stopDetails,
  sync,
  type Detail,
  type DetailCatalogue,
  type DetailOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopDetails();
  dom.restore();
});

const ofOther = `/movie/42?acc=${OTHER.id}`;

interface Pair {
  readonly d: Detail;
  readonly mine: DetailCatalogue;
  readonly theirs: DetailCatalogue;
  readonly accounts: ReturnType<typeof fakePages>;
}

/** "Main" in use and "Backup" on another host, each with its own film 42. */
async function start(options: Partial<DetailOptions> = {}, other = OTHER): Promise<Pair> {
  const mine = detailCatalogue();
  const theirs = detailCatalogue();
  mine.movieDetail.mockResolvedValue(cached(detail('42', { genre: 'Mine' })));
  const summary = chosenFilm('42', { title: 'Their film', year: 1999 });
  theirs.movieDetail.mockResolvedValue(cached(detail('42', { genre: 'Theirs', summary })));
  const accounts = fakePages([
    { ...ACCOUNT, nickname: 'Main', catalogue: mine },
    { ...other, nickname: 'Backup', catalogue: theirs },
  ]);
  const d = await startDetail({ catalogue: mine, accounts, ...options });
  return { d, mine, theirs, accounts };
}

describe('the film page of another account (AC3)', () => {
  it('the opener names it in the route; its details come from its catalogue; the meta line ends with its name', async () => {
    const { d, mine, theirs } = await start();
    const { navigation } = d.shell.context;
    sync(() => void d.feature.open(navigation, chosenFilm('42'), OTHER.id));
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe(`#${ofOther}`);
    expect(ofOther).not.toMatch(/Backup|example/);
    // The list's item at once, handed over for this account.
    expect(d.title()).toBe('Film 42');
    expect(theirs.movieDetail).toHaveBeenCalledOnce();
    expect(mine.movieDetail).not.toHaveBeenCalled();
    expect(d.facts()).toMatch(/^2021, 1 h 42, Theirs, rated 7\.2, Backup, ends at /);
  });

  it('Play plays from it, under its own library key, and the player’s route names it', async () => {
    const { d } = await start();
    sync(() => void d.feature.open(d.shell.context.navigation, chosenFilm('42'), OTHER.id));
    await settle();
    sync(() => d.button(movieEn['movie.play']).click());
    await settle();
    expect(d.shell.context.navigation.path.get()).toBe(`/play/movie/42?acc=${OTHER.id}`);
    expect(d.playback.play).toHaveBeenCalledOnce();
    expect(d.playback.play.mock.lastCall?.[0]).toMatchObject({
      accountId: OTHER.id,
      itemKey: itemKeyOf(OTHER.libraryKey, 'movie', '42'),
    });
  });

  it('the account in use: no acc, its catalogue, its own name; the same ID of the other account isn’t mixed up', async () => {
    const { d, mine, theirs } = await start();
    await d.choose(chosenFilm('42'));
    expect(d.shell.context.navigation.path.get()).toBe('/movie/42');
    expect(d.facts()).toMatch(/^2021, 1 h 42, Mine, rated 7\.2, Main, ends at /);
    expect(theirs.movieDetail).not.toHaveBeenCalled();
    // The other's film 42 by its path: from its own details, not from what the list handed over.
    await d.open(ofOther);
    expect(theirs.movieDetail).toHaveBeenCalledOnce();
    expect(mine.movieDetail).toHaveBeenCalledOnce();
    expect(d.title()).toBe('Their film');
    expect(d.facts()).toMatch(/^1999, 1 h 42, Theirs, rated 7\.2, Backup, ends at /);
  });

  it('an error about it offers its Replace details, not the account in use’s', async () => {
    const { d, theirs } = await start();
    theirs.movieDetail.mockRejectedValue(new AppFailure(appError('AUTH_REFUSED', 'load-detail')));
    await d.open(ofOther);
    const navigate = vi.spyOn(d.shell.context.navigation, 'navigate');
    sync(() => d.button('Replace details').click());
    expect(navigate).toHaveBeenCalledExactlyOnceWith(`/accounts/${OTHER.id}/replace`);
  });

  it('one saved account: no name on the page', async () => {
    const mine = detailCatalogue();
    mine.movieDetail.mockResolvedValue(cached(detail('42')));
    const accounts: AccountPages = fakePages([{ ...ACCOUNT, nickname: 'Main', catalogue: mine }]);
    const d = await startDetail({ catalogue: mine, accounts });
    await d.choose(chosenFilm('42'));
    expect(d.facts()).toMatch(/^2021, 1 h 42, Drama, Comedy, rated 7\.2, ends at /);
  });
});

describe('☆ and Resume on another server’s page (US-69b; ADR-0020 §10.5)', () => {
  /** Film 42 of the account's server, left at `positionSec` of 1 h 42 min. */
  const left = ({ libraryKey }: PageAccount, positionSec: number): Progress => ({
    itemKey: itemKeyOf(libraryKey, 'movie', '42'),
    libraryKey,
    kind: 'movie',
    positionSec,
    durationSec: 6120,
    snapshot: { title: 'Film 42' },
    watched: false,
    updatedAt: 1,
  });
  const has = (d: Detail, text: string): boolean =>
    [...d.host.querySelectorAll('button')].some(
      (each) => each.textContent?.trim() === text || each.getAttribute('aria-label') === text,
    );
  const star = (d: Detail): HTMLButtonElement => d.button(movieEn['movie.favourite']);
  const THEIRS = itemKeyOf(OTHER.libraryKey, 'movie', '42');

  /** The same film ID on both servers: left at 5:00 on the account in use's, at 42:10 on the other. */
  async function two(works = true) {
    const mine = testLibrary({ progress: [left(ACCOUNT, 300)] });
    const theirs = testLibrary({
      libraryKey: OTHER.libraryKey,
      progress: [left(OTHER, 2530)],
    });
    const { across, of } = fakeAcross(theirs.service, { works });
    const pair = await start({ library: mine.service, across });
    return { ...pair, mine, theirs, across, of };
  }

  it('are that server’s: Resume starts at its point, the star is written there, a removal too', async () => {
    const { d, mine, theirs } = await two();
    await d.open(ofOther);
    expect(has(d, 'Resume from 42:10')).toBe(true);
    expect(star(d).getAttribute('aria-pressed')).toBe('false');
    sync(() => star(d).click());
    await settle();
    expect(star(d).getAttribute('aria-pressed')).toBe('true');
    expect([...theirs.stored.keys()]).toEqual([THEIRS]);
    expect(mine.stored.size).toBe(0);
    sync(() => d.button('Resume from 42:10').click());
    await settle();
    expect(d.playback.play.mock.lastCall?.[0]).toMatchObject({
      accountId: OTHER.id,
      itemKey: THEIRS,
      startAtSec: 2530,
    });
    // A position saved there while the player is open: the page Back opens has it.
    theirs.service.recordProgress({ ...left(OTHER, 3000), itemKey: THEIRS });
    d.press('back');
    await settle();
    expect(has(d, 'Resume from 50:00')).toBe(true);
    sync(() => d.button(movieEn['movie.actions']).click());
    await settle();
    sync(() => d.button(movieEn['movie.continue.remove']).click());
    await settle();
    expect(has(d, movieEn['movie.play'])).toBe(true);
    expect(theirs.service.resumeAt(THEIRS)).toBeUndefined();
    expect(mine.service.resumeAt(itemKeyOf(ACCOUNT.libraryKey, 'movie', '42'))).toBe(300);
  });

  it('a page of the account in use, or of another account on its server, keeps the app’s own', async () => {
    const { d, of } = await two();
    await d.choose(chosenFilm('42'));
    expect(has(d, 'Resume from 5:00')).toBe(true);
    expect(of).not.toHaveBeenCalled();
    stopDetails();
    const theirs = testLibrary({ libraryKey: OTHER.libraryKey });
    const shared = fakeAcross(theirs.service);
    const same = await start(
      {
        library: testLibrary({ progress: [left(ACCOUNT, 300)] }).service,
        across: shared.across,
      },
      { ...OTHER, libraryKey: ACCOUNT.libraryKey },
    );
    await same.d.open(ofOther);
    expect(has(same.d, 'Resume from 5:00')).toBe(true);
    expect(star(same.d)).toBeDefined();
    expect(shared.of).not.toHaveBeenCalled();
  });

  it('their chunk didn’t load: neither shows, never the wrong server’s; the next opening tries again', async () => {
    const { d, across } = await two(false);
    const load = vi.spyOn(across, 'load');
    await d.open(ofOther);
    expect(has(d, movieEn['movie.play'])).toBe(true);
    expect(() => star(d)).toThrow();
    expect(load).toHaveBeenCalledOnce();
    d.press('back');
    await settle();
    // Movies under it needs them too (US-69c), and has tried again.
    load.mockClear();
    await d.open(ofOther);
    expect(load).toHaveBeenCalledOnce();
  });
});

describe('a film that two accounts have (US-71 AC7, AC8)', () => {
  const FILM = { title: 'Film 42', year: 2021 };
  const left = ({ libraryKey }: PageAccount, positionSec: number, updatedAt: number): Progress => ({
    itemKey: itemKeyOf(libraryKey, 'movie', '42'),
    libraryKey,
    kind: 'movie',
    positionSec,
    durationSec: 6120,
    snapshot: FILM,
    watched: false,
    updatedAt,
  });
  const MINE = itemKeyOf(ACCOUNT.libraryKey, 'movie', '42');
  const THEIRS = itemKeyOf(OTHER.libraryKey, 'movie', '42');

  interface Stars {
    readonly mine?: readonly Favourite[];
    readonly theirs?: readonly Favourite[];
  }
  const starOf = ({ libraryKey }: PageAccount, id: string, title = FILM.title): Favourite => ({
    itemKey: itemKeyOf(libraryKey, 'movie', id),
    libraryKey,
    kind: 'movie',
    addedAt: 1,
    updatedAt: 1,
    snapshot: { ...FILM, title },
  });

  /** Its card met in a grid, played on both, on the other's last. */
  async function shared(
    byTitle = true,
    { stars = {}, ...options }: Partial<DetailOptions> & { readonly stars?: Stars } = {},
  ) {
    const mine = testLibrary({
      progress: [left(ACCOUNT, 300, 1)],
      favourites: stars.mine ?? [],
    });
    const theirs = testLibrary({
      favourites: stars.theirs ?? [],
      libraryKey: OTHER.libraryKey,
      progress: [left(OTHER, 2530, 2)],
    });
    await Promise.all([mine.service.ready(), theirs.service.ready()]);
    const lists = listsByTitle(
      [
        { ...ACCOUNT, service: mine.service },
        { ...OTHER, service: theirs.service },
      ],
      undefined,
      writable(byTitle),
    );
    const item = chosenFilm('42');
    lists.cardMemory.note({
      key: 'shared',
      sources: [
        {
          accountId: ACCOUNT.id,
          libraryKey: ACCOUNT.libraryKey,
          item,
          itemKey: MINE,
          langHint: [],
        },
        { accountId: OTHER.id, libraryKey: OTHER.libraryKey, item, itemKey: THEIRS, langHint: [] },
      ],
    });
    const { across } = fakeAcross(theirs.service, { byTitle: lists });
    const sources = sourceLists([
      { ...ACCOUNT, nickname: 'Main', catalogue: detailCatalogue() },
      { ...OTHER, nickname: 'Backup', catalogue: detailCatalogue() },
    ]);
    const pair = await start({ library: mine.service, across, sources: sources.load, ...options });
    return { ...pair, mine, theirs, sources };
  }
  const star = (d: Detail): HTMLButtonElement => d.button(movieEn['movie.favourite']);

  it('one star: set on one page, it is on the other’s, and taken off there it is off on both', async () => {
    const { d, mine, theirs } = await shared();
    await d.choose(chosenFilm('42'));
    sync(() => star(d).click());
    await settle();
    expect([[...mine.stored.keys()], [...theirs.stored.keys()]]).toEqual([[MINE], [THEIRS]]);
    d.press('back');
    await d.open(ofOther);
    expect(star(d).getAttribute('aria-pressed')).toBe('true');
    sync(() => star(d).click());
    await settle();
    expect(star(d).getAttribute('aria-pressed')).toBe('false');
    expect(mine.stored.size + theirs.stored.size).toBe(0);
  });

  it('one minute: this account’s page goes on from the other’s, and Remove takes it off both', async () => {
    const { d, mine, theirs } = await shared();
    await d.choose(chosenFilm('42'));
    sync(() => d.button('Resume from 42:10').click());
    await settle();
    expect(d.playback.play.mock.lastCall?.[0]).toMatchObject({
      accountId: ACCOUNT.id,
      itemKey: MINE,
      startAtSec: 2530,
    });
    d.press('back');
    await settle();
    sync(() => d.button(movieEn['movie.actions']).click());
    await settle();
    sync(() => d.button(movieEn['movie.continue.remove']).click());
    await settle();
    expect(mine.service.progressOf(MINE)).toBeUndefined();
    expect(theirs.service.progressOf(THEIRS)).toBeUndefined();
  });

  it('the star is on another copy in the same library, not on the card: the page has it, one press takes it off', async () => {
    const uhd = starOf(ACCOUNT, '43', 'Film 42 4K');
    const { d, mine, theirs } = await shared(true, { stars: { mine: [uhd] } });
    await d.choose(chosenFilm('42'));
    expect(star(d).getAttribute('aria-pressed')).toBe('true');
    // No second star in that library.
    expect(mine.service.isFavourite(MINE)).toBe(false);
    sync(() => star(d).click());
    await settle();
    expect(star(d).getAttribute('aria-pressed')).toBe('false');
    expect(mine.service.isFavourite(uhd.itemKey)).toBe(false);
    expect(mine.stored.size + theirs.stored.size).toBe(0);
  });

  it('opening the page passes the other account’s star and minute on to this one’s library', async () => {
    const { d, mine } = await shared(true, { stars: { theirs: [starOf(OTHER, '42')] } });
    expect(mine.service.isFavourite(MINE)).toBe(false);
    await d.choose(chosenFilm('42'));
    expect(mine.service.isFavourite(MINE)).toBe(true);
    expect(mine.service.progressOf(MINE)?.positionSec).toBe(2530);
  });

  it('two quick presses on the star leave it as it was', async () => {
    const { d, mine, theirs } = await shared();
    await d.choose(chosenFilm('42'));
    sync(() => star(d).click());
    sync(() => star(d).click());
    await settle();
    expect(star(d).getAttribute('aria-pressed')).toBe('false');
    expect(mine.stored.size + theirs.stored.size).toBe(0);
  });

  /** What the open sheet has: each row's account, its words, and whether it is the one in use. */
  const rows = (): string[] =>
    [...document.querySelectorAll('[role=radio]')].map(
      (row) => `${row.getAttribute('aria-checked') === 'true' ? '> ' : ''}${row.textContent}`,
    );

  it('TV: Sources is the first group of More; OK plays the copy as its own film, Back shows its page', async () => {
    const { d, mine, theirs, sources } = await shared(true, { uiMode: 'tv' });
    const list = listOf([chosenFilm('41'), chosenFilm('42')], 1);
    await d.choose(chosenFilm('42'), list);
    expect(sources.find).not.toHaveBeenCalled();
    sync(() => d.button(movieEn['movie.actions']).click());
    await settle();
    expect(rows()).toEqual(['> Main', 'Backup']);
    expect(d.engine.focused.get()?.id).toContain('source-');
    // Both are on the card: nobody else is looked in.
    expect(sources.find.mock.lastCall?.[1].exclude).toEqual([OTHER.id]);
    d.press('ok');
    await settle();
    const played = d.playback.play.mock.lastCall?.[0];
    expect(played).toMatchObject({ accountId: OTHER.id, itemKey: THEIRS, startAtSec: 2530 });
    expect(played?.origin).toBeUndefined();
    expect(played?.zapList?.entries.map(({ itemKey }) => itemKey)).toContain(THEIRS);
    // The test's clock stands still: without this account's own, the copy that played is the last begun.
    await mine.service.removeProgress(MINE);
    theirs.service.recordProgress({ ...left(OTHER, 3000, 9), itemKey: THEIRS });
    d.press('back');
    await settle();
    expect(d.shell.context.navigation.path.get()).toBe(ofOther);
    d.press('back');
    await settle();
    expect(d.shell.context.navigation.path.get()).toBe('/movies');
  });

  it('a chosen copy that never played: Back shows the page it was chosen on', async () => {
    const { d, theirs } = await shared();
    await theirs.service.removeProgress(THEIRS);
    await d.choose(chosenFilm('42'));
    sync(() => d.button(movieEn['movie.actions']).click());
    await settle();
    sync(() => d.button('Backup').click());
    await settle();
    d.press('back');
    await settle();
    expect(d.shell.context.navigation.path.get()).toBe('/movie/42');
  });

  it('the title’s newest minute is on a copy that isn’t on the card: Back shows the page it was chosen on', async () => {
    const { d, mine, theirs } = await shared();
    await d.choose(chosenFilm('42'));
    sync(() => d.button(movieEn['movie.actions']).click());
    await settle();
    sync(() => d.button('Backup').click());
    await settle();
    await mine.service.removeProgress(MINE);
    await theirs.service.removeProgress(THEIRS);
    const uhd = itemKeyOf(OTHER.libraryKey, 'movie', '43');
    theirs.service.recordProgress({ ...left(OTHER, 3000, 9), itemKey: uhd });
    d.press('back');
    await settle();
    expect(d.shell.context.navigation.path.get()).toBe('/movie/42');
    expect(d.button('Resume from 50:00')).toBeDefined();
  });

  it('More closes with Back: the search stops, and the focus is on More', async () => {
    const { d, sources } = await shared(true, { uiMode: 'tv' });
    await d.choose(chosenFilm('42'));
    while (d.focused() !== 'options') d.press('right');
    d.press('ok');
    await settle();
    expect(sources.find.mock.lastCall?.[1].signal?.aborted).toBe(false);
    d.press('back');
    await settle();
    expect(sources.find.mock.lastCall?.[1].signal?.aborted).toBe(true);
    expect(d.focused()).toBe('options');
  });

  it('the phone: Sources is a key, with a sheet of its own', async () => {
    phone();
    const { d } = await shared(true, { uiMode: 'touch' });
    await d.choose(chosenFilm('42'));
    sync(() => d.button('Sources').click());
    await settle();
    expect(rows()).toEqual(['> Main', 'Backup']);
    expect(document.querySelector('[role=dialog]')?.textContent).not.toContain(
      movieEn['movie.about'],
    );
  });

  it('one account chosen: its own star and its own minute', async () => {
    const { d, mine, theirs } = await shared(false);
    await d.choose(chosenFilm('42'));
    expect(d.button('Resume from 5:00')).toBeDefined();
    sync(() => star(d).click());
    await settle();
    expect([mine.stored.size, theirs.stored.size]).toEqual([1, 0]);
  });
});

describe('a version that this device is known not to play (OD-26; 05 §4.8)', () => {
  const copy = (id: string, title: string, container: string) => ({
    accountId: ACCOUNT.id,
    libraryKey: ACCOUNT.libraryKey,
    item: chosenFilm(id, { title: 'Film 42', name: title, container }),
    itemKey: itemKeyOf(ACCOUNT.libraryKey, 'movie', id),
    langHint: [],
  });
  const UHD = copy('42', 'Film 42 4K', 'mkv');
  const HD = copy('44', 'Film 42', 'mp4');

  /** The account in use has both; the details of the 4K one say a codec that a rule rules out. */
  async function known(
    mode: OtherSourcesMode,
    options: Partial<DetailOptions> = {},
    next = true,
    container = 'mkv',
    played = false,
  ) {
    const progress: Progress = {
      itemKey: HD.itemKey,
      libraryKey: ACCOUNT.libraryKey,
      kind: 'movie',
      positionSec: 2530,
      durationSec: 6120,
      snapshot: { title: 'Film 42', year: 2021 },
      watched: false,
      updatedAt: 1,
    };
    const mine = testLibrary({ progress: [progress] });
    const theirs = testLibrary({ libraryKey: OTHER.libraryKey });
    await Promise.all([mine.service.ready(), theirs.service.ready()]);
    const lists = listsByTitle([
      { ...ACCOUNT, service: mine.service },
      { ...OTHER, service: theirs.service },
    ]);
    lists.cardMemory.note({ key: 'shared', sources: [UHD, HD] });
    const sources = sourceLists(
      [
        { ...ACCOUNT, nickname: 'Main', catalogue: detailCatalogue() },
        { ...OTHER, nickname: 'Backup', catalogue: detailCatalogue() },
      ],
      {
        mode,
        hasPlayed: ({ itemKey }) => played && itemKey === UHD.itemKey,
        versionInstead: (_card, open, codecs) =>
          next && !played && open.itemKey === UHD.itemKey && codecs?.video === 'av1' ? HD : null,
      },
    );
    const pair = await start({
      library: mine.service,
      across: fakeAcross(theirs.service, { byTitle: lists }).across,
      sources: sources.load,
      playability: routeSelector('ios-safari'),
      ...options,
    });
    pair.mine.movieDetail.mockResolvedValue(cached(detail('42', { codecs: { video: 'av1' } })));
    pair.d.playback.externalOptions.mockReturnValue(['android-intent']);
    await pair.d.choose({ ...UHD.item, container });
    return { ...pair, sources, library: mine };
  }
  const playedKey = (d: Detail) => d.playback.play.mock.lastCall?.[0].itemKey;
  const keys = (d: Detail): string[] =>
    [...d.host.querySelectorAll('[data-focus-id$="/actions"] button')].map(
      (key) => key.textContent?.trim() ?? '',
    );

  it('Switch automatically: Resume starts the other version at the title’s minute; no badge for the one left out', async () => {
    const { d, library } = await known('auto', { uiMode: 'tv' });
    expect(d.wall()).not.toContain('MKV');
    sync(() => d.button('Resume from 42:10').click());
    await settle();
    expect(d.playback.play).toHaveBeenCalledOnce();
    expect(d.playback.play.mock.lastCall?.[0]).toMatchObject({
      itemKey: HD.itemKey,
      startAtSec: 2530,
    });
    expect(d.playback.play.mock.lastCall?.[0].origin).toBeUndefined();
    // It has been begun: Back shows its page.
    library.service.recordProgress({
      itemKey: HD.itemKey,
      libraryKey: ACCOUNT.libraryKey,
      kind: 'movie',
      positionSec: 3000,
      durationSec: 6120,
      snapshot: { title: 'Film 42', year: 2021 },
    });
    d.press('back');
    await settle();
    expect(d.shell.context.navigation.path.get()).toBe('/movie/44');
  });

  it('Switch automatically: From the start starts it from its start', async () => {
    const { d } = await known('auto', { uiMode: 'tv' });
    sync(() => d.button(movieEn['movie.fromstart']).click());
    await settle();
    expect(playedKey(d)).toBe(HD.itemKey);
    expect(d.playback.play.mock.lastCall?.[0].startAtSec).toBeUndefined();
  });

  it('Ask me: Play another version comes first and has the focus, with Try here anyway after it', async () => {
    const { d } = await known('ask', { uiMode: 'tv' });
    expect(d.focused()).toBe('another');
    expect(keys(d)[0]).toBe('Play another version');
    expect(keys(d)).toContain(movieEn['movie.try']);
    d.press('ok');
    await settle();
    expect(playedKey(d)).toBe(HD.itemKey);
  });

  it('Ask me, where another app comes before Play: the app is in More while the version leads', async () => {
    const APP = streamLinkEn['link.app'];
    const { d, sources } = await known(
      'off',
      { uiMode: 'tv', playability: routeSelector('android-browser') },
      true,
      'avi',
    );
    expect(keys(d)[0]).toBe(APP);
    expect(d.focused()).toBe('external');
    sync(() => sources.mode.set('ask'));
    expect(d.focused()).toBe('another');
    expect(keys(d)).not.toContain(APP);
    sync(() => d.button(movieEn['movie.more.key']).click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(APP);
  });

  it('Ask me: From the start goes with the first key; on the TV it is in More then', async () => {
    const { d } = await known('ask', { uiMode: 'tv' });
    expect(keys(d)).not.toContain(movieEn['movie.fromstart']);
    sync(() => d.button(movieEn['movie.more.key']).click());
    sync(() => d.button(movieEn['movie.fromstart']).click());
    await settle();
    expect(playedKey(d)).toBe(HD.itemKey);
    expect(d.playback.play.mock.lastCall?.[0].startAtSec).toBeUndefined();
  });

  it('Switch automatically: OK on the ticked row of Sources plays the page’s own, from the title’s minute', async () => {
    const { d } = await known('auto', { uiMode: 'tv' });
    sync(() => d.button(movieEn['movie.more.key']).click());
    await settle();
    const ticked = document.querySelector<HTMLElement>('[role="dialog"] [aria-checked="true"]');
    sync(() => ticked?.click());
    await settle();
    expect(d.playback.play).toHaveBeenCalledOnce();
    expect(d.playback.play.mock.lastCall?.[0]).toMatchObject({
      itemKey: UHD.itemKey,
      startAtSec: 2530,
    });
    expect(d.playback.play.mock.lastCall?.[0].origin).toBeUndefined();
  });

  it.each(['auto', 'ask', 'off'] as const)(
    'has played here (%s): Resume takes it, with no badge and nothing before it',
    async (mode) => {
      const { d } = await known(mode, { uiMode: 'tv' }, true, 'mkv', true);
      expect(d.wall()).not.toContain('MKV');
      expect(d.focused()).toBe('play');
      expect(keys(d)[0]).toBe(movieEn['movie.resume.short']);
      d.press('ok');
      await settle();
      expect(playedKey(d)).toBe(UHD.itemKey);
    },
  );

  it('Ask me: Try here anyway tries the page’s own', async () => {
    const { d } = await known('ask', { uiMode: 'tv' });
    sync(() => d.button(movieEn['movie.try']).click());
    await settle();
    expect(playedKey(d)).toBe(UHD.itemKey);
  });

  it('Ask me on the phone: it is the main key, and Try here anyway a small one', async () => {
    phone();
    const { d } = await known('ask', { uiMode: 'touch' });
    sync(() => d.button('Play another version').click());
    await settle();
    expect(playedKey(d)).toBe(HD.itemKey);
  });

  it.each([
    ['Do nothing', 'off', true],
    ['no other version', 'auto', false],
  ] as const)('%s: Try here anyway, as today', async (_name, mode, next) => {
    const { d } = await known(mode, { uiMode: 'tv' }, next);
    expect(keys(d)).not.toContain('Play another version');
    sync(() => d.button(movieEn['movie.try']).click());
    await settle();
    expect(playedKey(d)).toBe(UHD.itemKey);
  });

  it('the setting changes while the page is open: the keys follow it', async () => {
    const { d, sources } = await known('off', { uiMode: 'tv' });
    sync(() => sources.mode.set('ask'));
    expect(keys(d)[0]).toBe('Play another version');
  });

  it.each([
    ['tv', ''],
    ['desktop', 'wall/'],
  ] as const)(
    'the version comes after the page (%s): the focus stays on the first key, or where it was moved to',
    async (uiMode, at) => {
      const { d, sources } = await known('off', { uiMode });
      expect(d.focused()).toBe(`${at}play`);
      sync(() => sources.mode.set('ask'));
      expect(d.focused()).toBe(`${at}another`);
      sync(() => sources.mode.set('off'));
      expect(d.focused()).toBe(`${at}play`);
      const { engine } = d;
      const play = engine.focused.get()?.id ?? '';
      sync(() => engine.focus(play.replace(/play$/, 'favourite')));
      sync(() => sources.mode.set('ask'));
      expect(d.focused()).toBe(`${at}favourite`);
    },
  );
});
