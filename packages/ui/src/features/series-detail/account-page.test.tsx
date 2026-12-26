// The series page and the player of another saved account (US-69 AC3; ADR-0020 §12; 05 §4.9) in the
// real shell: the page reads that account's series, its meta line ends with the account's name, an
// episode plays from it, and the player's next episode comes from its catalogue too; its resume
// point and watched marks are its own server's (US-69b). An account no longer saved never shows
// the account in use's series. Placeholders only.
import { itemKeyOf, type LibraryKey, type Progress } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listsByTitle } from '../../shell/by-title.test-support.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { testLibrary } from '../browse/test-support.tsx';
import { movieEn } from '../movie-detail/messages.en.ts';
import { fakeAcross, fakePages, OTHER, sourceLists } from '../movie-detail/test-support.tsx';
import {
  ACCOUNT,
  cached,
  chosenShow,
  season,
  settle,
  showCatalogue,
  showDetail,
  startShow,
  stopShows,
  sync,
  type ShowOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopShows();
  dom.restore();
});

async function start(options: Partial<ShowOptions> = {}) {
  const mine = showCatalogue();
  const theirs = showCatalogue();
  mine.seriesDetail.mockResolvedValue(cached(showDetail('42', season(1, 1))));
  theirs.seriesDetail.mockResolvedValue(cached(showDetail('42', season(1, 3))));
  const accounts = fakePages([
    { ...ACCOUNT, nickname: 'Main', catalogue: mine },
    { ...OTHER, nickname: 'Backup', catalogue: theirs },
  ]);
  const d = await startShow({ catalogue: mine, accounts, ...options });
  return { d, mine, theirs, accounts };
}

describe('the series page of another account (AC3)', () => {
  it('its route, its episodes, its name at the end of the meta line; an episode plays from it', async () => {
    const { d, mine, theirs } = await start();
    const { navigation } = d.shell.context;
    sync(() => void d.feature.open(navigation, chosenShow('42'), OTHER.id));
    await settle();
    expect(navigation.path.get()).toBe(`/show/42?acc=${OTHER.id}`);
    expect(mine.seriesDetail).not.toHaveBeenCalled();
    expect(d.facts()[0]).toMatch(/, Backup$/);
    expect(d.text()).toContain('Episode Title 1.3');
    const row = [...d.host.querySelectorAll('button')].find(
      (each) => each.textContent?.includes('Episode Title 1.2') === true,
    );
    sync(() => row?.click());
    await settle();
    expect(navigation.path.get()).toBe(`/play/episode/102?acc=${OTHER.id}`);
    expect(d.playback.play.mock.lastCall?.[0]).toMatchObject({
      accountId: OTHER.id,
      itemKey: itemKeyOf(OTHER.libraryKey, 'episode', '102'),
    });
    // The player, over the same account: only its catalogue is asked.
    expect(theirs.seriesDetail).toHaveBeenCalled();
    expect(mine.seriesDetail).not.toHaveBeenCalled();
  });

  it('the account in use’s page ends with its own name', async () => {
    const { d } = await start();
    await d.choose(chosenShow('42'));
    expect(d.facts()[0]).toMatch(/, Main$/);
  });

  it('an account no longer saved: never the account in use’s series under its route', async () => {
    const { d, mine, accounts } = await start();
    accounts.remove(OTHER.id);
    // This shell has no Home for the route to open instead (account-routes.ts): the page fails.
    await d.open(`/show/42?acc=${OTHER.id}`);
    expect(d.host.textContent).not.toContain('Episode Title');
    expect(mine.seriesDetail).not.toHaveBeenCalled();
  });

  it('its episodes’ marks, resume point, ☆ and removal are its own server’s (US-69b)', async () => {
    const keyOf = (id: string) => itemKeyOf(OTHER.libraryKey, 'episode', id);
    const played = (id: string, positionSec: number, watched: boolean, at: number): Progress => ({
      itemKey: keyOf(id),
      libraryKey: OTHER.libraryKey,
      kind: 'episode',
      positionSec,
      durationSec: 2400,
      seriesId: '42',
      snapshot: { title: 'Series 42', seriesId: '42' },
      watched,
      updatedAt: at,
    });
    const mine = testLibrary();
    const theirs = testLibrary({
      libraryKey: OTHER.libraryKey,
      progress: [played('101', 2400, true, 1), played('102', 750, false, 2)],
    });
    const { d } = await start({
      library: mine.service,
      across: fakeAcross(theirs.service).across,
    });
    sync(() => void d.feature.open(d.shell.context.navigation, chosenShow('42'), OTHER.id));
    await settle();
    expect(d.host.querySelector('[aria-label="Watched"]')).not.toBeNull();
    sync(() => d.button(movieEn['movie.favourite']).click());
    await settle();
    expect([...theirs.stored.keys()]).toEqual([itemKeyOf(OTHER.libraryKey, 'series', '42')]);
    expect(mine.stored.size).toBe(0);
    sync(() => d.button('Resume S1 E2 at 12:30').click());
    await settle();
    expect(d.playback.play.mock.lastCall?.[0]).toMatchObject({
      accountId: OTHER.id,
      itemKey: keyOf('102'),
      startAtSec: 750,
    });
    d.press('back');
    await settle();
    sync(() => d.button(movieEn['movie.actions']).click());
    await settle();
    sync(() => d.button(movieEn['movie.continue.remove']).click());
    await settle();
    expect(theirs.service.resumeAt(keyOf('102'))).toBeUndefined();
    expect(d.button('Play S1 E2')).toBeDefined();
  });
});

it('a series that two accounts have: one star, and an episode leaves Continue watching on both (US-71)', async () => {
  const begun = (libraryKey: LibraryKey, id: string): Progress => ({
    itemKey: itemKeyOf(libraryKey, 'episode', id),
    libraryKey,
    kind: 'episode',
    seriesId: '42',
    season: 1,
    episode: 1,
    positionSec: 600,
    durationSec: 3000,
    snapshot: { title: 'Series 42 · S01E01', year: 2019 },
    watched: false,
    updatedAt: 1,
  });
  const mine = testLibrary({ progress: [begun(ACCOUNT.libraryKey, '101')] });
  const theirs = testLibrary({
    libraryKey: OTHER.libraryKey,
    progress: [begun(OTHER.libraryKey, '901')],
  });
  await Promise.all([mine.service.ready(), theirs.service.ready()]);
  const byTitle = listsByTitle([
    { ...ACCOUNT, service: mine.service },
    { ...OTHER, service: theirs.service },
  ]);
  const item = { ...chosenShow('42'), title: 'Series 42', year: 2019 };
  const copyOn = ({ id, libraryKey }: typeof ACCOUNT) => ({
    accountId: id,
    libraryKey,
    item,
    itemKey: itemKeyOf(libraryKey, 'series', '42'),
    langHint: [],
  });
  byTitle.cardMemory.note({ key: 'shared', sources: [copyOn(ACCOUNT), copyOn(OTHER)] });
  const { across } = fakeAcross(theirs.service, { byTitle });
  const { load } = sourceLists([
    { ...ACCOUNT, nickname: 'Main', catalogue: showCatalogue() },
    { ...OTHER, nickname: 'Backup', catalogue: showCatalogue() },
  ]);
  const { d } = await start({ library: mine.service, across, sources: load });
  await d.choose(item);
  sync(() => d.button(movieEn['movie.favourite']).click());
  await settle();
  expect([mine.stored.size, theirs.stored.size]).toEqual([1, 1]);
  sync(() => d.button(movieEn['movie.actions']).click());
  await settle();
  sync(() => d.button(movieEn['movie.continue.remove']).click());
  await settle();
  expect(mine.service.continueWatching.get()).toEqual([]);
  expect(theirs.service.continueWatching.get()).toEqual([]);
  // Sources, in More: the other account's seasons in this page's place, and Back leaves both.
  expect(d.text()).not.toContain('Episode Title 1.3');
  sync(() => d.button(movieEn['movie.actions']).click());
  await settle();
  sync(() => d.button('Backup').click());
  await settle();
  const { path } = d.shell.context.navigation;
  expect(path.get()).toBe(`/show/42?acc=${OTHER.id}`);
  expect(d.text()).toContain('Episode Title 1.3');
  // And back to the first one from there.
  sync(() => d.button(movieEn['movie.actions']).click());
  await settle();
  sync(() => d.button('Main').click());
  await settle();
  expect(path.get()).toBe(`/show/42?acc=${ACCOUNT.id}`);
  d.press('back');
  await settle();
  expect(path.get()).toBe('/series');
});

it('a series whose star is on another copy in the same library: its page has it, one press takes it off (US-71)', async () => {
  const uhd = itemKeyOf(ACCOUNT.libraryKey, 'series', '43');
  const mine = testLibrary({
    favourites: [
      {
        itemKey: uhd,
        libraryKey: ACCOUNT.libraryKey,
        kind: 'series',
        addedAt: 1,
        updatedAt: 1,
        snapshot: { title: 'Series 42 4K', year: 2019 },
      },
    ],
  });
  const theirs = testLibrary({ libraryKey: OTHER.libraryKey });
  await Promise.all([mine.service.ready(), theirs.service.ready()]);
  const byTitle = listsByTitle([
    { ...ACCOUNT, service: mine.service },
    { ...OTHER, service: theirs.service },
  ]);
  const { across } = fakeAcross(theirs.service, { byTitle });
  const { d } = await start({ library: mine.service, across });
  await d.choose({ ...chosenShow('42'), title: 'Series 42', year: 2019 });
  const star = (): HTMLButtonElement => d.button(movieEn['movie.favourite']);
  expect(star().getAttribute('aria-pressed')).toBe('true');
  sync(() => star().click());
  await settle();
  expect(star().getAttribute('aria-pressed')).toBe('false');
  expect(mine.service.isFavourite(uhd)).toBe(false);
  expect(mine.stored.size).toBe(0);
});
