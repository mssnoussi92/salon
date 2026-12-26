// The series' page on the TV with its remote (UI-16; 05 §4.9, §5.4) in the real shell, frame, focus engine,
// Series grid and player: it arrives on the episode to watch and OK plays it (J8), the wall's line on the
// episode the remote is on, the seasons under the row, the wall's two keys and More's rows, a long season,
// one request a page, the failures, French. Its boxes are tv-series.browser.test.tsx's. Placeholders only.
import {
  appError,
  AppFailure,
  itemKeyOf,
  type Episode,
  type ItemKey,
  type SeriesDetail,
} from '@salon/core/domain';
import type { LibraryService } from '@salon/core/app';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, pass, type Dom } from '../../virtual/test-support.tsx';
import { movieEn } from '../movie-detail/messages.en.ts';
import { showEn } from './messages.en.ts';
import { showFr } from './messages.fr.ts';
import {
  ACCOUNT,
  cached,
  categories,
  chosenShow,
  deferred,
  episode,
  fakeShowLibrary,
  season,
  seriesList,
  settle,
  showCatalogue,
  showDetail,
  startShow,
  stopShows,
  type Played,
  type Show,
  type ShowCatalogue,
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

/** Specials, a season of 8 and one of 10. */
const EPISODES = [episode(0, 1), ...season(1, 8), ...season(2, 10)];

function answering(of: SeriesDetail = showDetail('42', EPISODES)): ShowCatalogue {
  const catalogue = showCatalogue();
  catalogue.seriesDetail.mockResolvedValue(cached(of));
  return catalogue;
}

const keyOf = (each: Episode): ItemKey => itemKeyOf(ACCOUNT.libraryKey, 'episode', each.id);

/** A library that knows these episodes: how far each was seen, of 2,400 s. */
function library(...seen: readonly (readonly [Episode, number])[]): LibraryService {
  const records = new Map<ItemKey, Played>(
    seen.map(([each, positionSec], i) => [
      keyOf(each),
      { positionSec, durationSec: 2400, watched: positionSec === 2400, updatedAt: i + 1 },
    ]),
  );
  return { ...fakeShowLibrary(records).service, continueWatching: writable([]) };
}

async function start(options: ShowOptions = {}): Promise<Show> {
  const s = await startShow({ uiMode: 'tv', catalogue: answering(), ...options });
  await s.choose(chosenShow('42'));
  return s;
}

const sheet = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const rows = (): string[] =>
  [...(sheet()?.querySelectorAll('button') ?? [])]
    .filter((each) => !(each.dataset['focusId'] ?? '').endsWith('.close'))
    .map((each) => each.textContent?.trim() ?? '');
const written = (s: Show): string | undefined => s.writes[s.writes.length - 1];
const played = (s: Show) => s.playback.last();

describe('the arrival (J8)', () => {
  it('nothing seen: the first season’s first episode; OK plays it, Back returns to it', async () => {
    const s = await start();
    expect(s.focused()).toBe('episodes-1');
    expect(s.index()).toBe(0);
    expect(s.table()).toBe('660');
    expect(s.wall()).toContain('Series 42');
    expect(s.wall()).toContain('2016, rated 8.1');
    expect(s.wall()).toMatch(/Episode 1, Episode Title 1\.1, ends at/);
    expect(s.catalogue.seriesDetail).toHaveBeenCalledTimes(1);
    await s.ok();
    expect(played(s).item.id).toBe(episode(1, 1).id);
    s.press('back');
    await settle();
    expect(written(s)).toBe('#/show/42');
    expect(s.focused()).toBe('episodes-1');
  });

  it('an episode begun in the second season: on it, and OK goes on from its place', async () => {
    const s = await start({ library: library([episode(1, 8), 2400], [episode(2, 4), 750]) });
    expect(s.focused()).toBe('episodes-2');
    expect(s.index()).toBe(3);
    await s.ok();
    expect(played(s).item.id).toBe(episode(2, 4).id);
    expect(played(s).startAtSec).toBe(750);
  });

  it('the details come late: nothing has the focus, then the episode has it', async () => {
    const catalogue = showCatalogue();
    const pending = deferred<{ data: SeriesDetail }>();
    catalogue.seriesDetail.mockReturnValue(pending.promise as never);
    const s = await start({ catalogue });
    expect(s.wall()).toContain('Series 42');
    pending.resolve(cached(showDetail('42', EPISODES)));
    await settle();
    expect(s.focused()).toBe('episodes-1');
  });

  it('a key went to the wall meanwhile: it stays there', async () => {
    const catalogue = showCatalogue();
    const pending = deferred<{ data: SeriesDetail }>();
    catalogue.seriesDetail.mockReturnValue(pending.promise as never);
    const s = await start({ catalogue });
    s.press('up');
    const at = s.focused();
    expect(at).toMatch(/^wall\//);
    pending.resolve(cached(showDetail('42', EPISODES)));
    await settle();
    expect(s.focused()).toBe(at);
  });
});

describe('the paths (05 §5.4)', () => {
  it('a card has its number and its thread, without a picture too', async () => {
    const bare = season(1, 2).map((each) => ({ ...each, image: undefined as never }));
    const s = await start({
      catalogue: answering(showDetail('42', bare)),
      library: library([episode(1, 2), 750]),
    });
    const cards = [...s.host.querySelectorAll('[data-focus-id$="/episodes-1"] button')];
    expect(cards.map((card) => /E\d/.exec(card.textContent ?? '')?.[0])).toEqual(['E1', 'E2']);
    expect(cards[1]?.textContent).toContain('In progress');
  });

  it('along the episodes the wall follows; Down, the seasons, which show theirs at once', async () => {
    const s = await start();
    s.press('right');
    s.press('right');
    expect(s.wall()).toContain('Episode 3, Episode Title 1.3');
    s.press('down');
    expect(s.focused()).toBe('season-1');
    s.press('right');
    expect(s.focused()).toBe('season-2');
    expect(s.host.querySelector('[data-focus-id$="/episodes-2"]')).not.toBeNull();
    await s.ok();
    expect(s.focused()).toBe('episodes-2');
    expect(s.index()).toBe(0);
    s.press('down');
    expect(s.focused()).toBe('season-2');
    s.press('left');
    s.press('left');
    expect(s.focused()).toBe('season-0');
    s.press('up');
    expect(s.focused()).toBe('episodes-0');
  });

  it('Up: the wall’s keys, and the plot over them; the wall keeps the episode', async () => {
    const s = await start({ library: library() });
    s.press('right');
    s.press('up');
    expect(s.focused()).toBe('wall/favourite');
    expect(s.wall()).toContain('Episode 2');
    s.press('right');
    expect(s.focused()).toBe('wall/options');
    s.press('up');
    expect(s.focused()).toBe('wall/plot');
    await s.ok();
    expect(s.focused()).toBe('about.text');
    expect(sheet()?.textContent).toContain('A made-up plot about an example household.');
    s.press('back');
    await settle();
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('episodes-1');
    expect(s.index()).toBe(1);
  });

  it('More speaks of the episode: about it, about the series, From the start, Remove', async () => {
    const s = await start({ library: library([episode(1, 2), 750]) });
    expect(s.index()).toBe(1);
    s.press('up');
    while (s.focused() !== 'wall/options') s.press('right');
    await s.ok();
    expect(rows()).toEqual([
      showEn['show.about.episode'],
      showEn['show.about'],
      movieEn['movie.fromstart'],
      movieEn['movie.continue.remove'],
    ]);
    await s.ok();
    expect(sheet()?.textContent).toContain('A made-up plot for episode 2.');
    s.press('back');
    await settle();
    expect(s.focused()).toBe('wall/options');
    await s.ok();
    s.press('down');
    s.press('down');
    await s.ok();
    expect(played(s).item.id).toBe(episode(1, 2).id);
    expect(played(s).startAtSec).toBeUndefined();
  });

  it('Back from the page: the grid, on its poster', async () => {
    const catalogue = answering();
    catalogue.categories.mockResolvedValue(cached(categories(2, 'series')));
    catalogue.items.mockResolvedValue(cached(seriesList(8)));
    const s = await startShow({ uiMode: 'tv', catalogue });
    s.press('right');
    s.press('right');
    const from = s.index();
    await s.ok();
    expect(s.focused()).toBe('episodes-1');
    s.press('back');
    await settle();
    expect(written(s)).toBe('#/series');
    expect(s.focused()).toMatch(/^grid/);
    expect(s.index()).toBe(from);
  });
});

describe('a long season (AC4)', () => {
  it('300 episodes: a window of cards; held, Right crosses them and the wall follows at the end', async () => {
    const s = await start({ catalogue: answering(showDetail('42', season(1, 300))) });
    const cards = (): number =>
      s.host.querySelectorAll('[data-focus-id$="/episodes-1"] button').length;
    expect(cards()).toBeLessThan(20);
    s.press('right');
    pass(s, dom, 3_000, 'right');
    s.press('right', 'up');
    pass(s, dom, 500);
    await settle();
    const at = s.index() ?? 0;
    expect(at).toBeGreaterThan(20);
    expect(cards()).toBeLessThan(20);
    expect(s.wall()).toContain(`Episode ${String(at + 1)},`);
  }, 30_000);
});

describe('failures and nothing (05 §4.14, §4.15)', () => {
  it('the details fail: the panel in the row’s place; Try again brings the episodes', async () => {
    const catalogue = showCatalogue();
    catalogue.seriesDetail.mockRejectedValueOnce(
      new AppFailure(appError('PROVIDER_DOWN', 'load-detail', { httpStatus: 521 })),
    );
    const s = await start({ catalogue });
    expect(s.wall()).toContain('Series 42');
    expect(s.text()).toContain(showEn['show.failed']);
    expect(s.focused()).toBe('retry');
    s.press('up');
    expect(s.focused()).toMatch(/^wall\//);
    s.press('down');
    expect(s.focused()).toBe('retry');
    catalogue.seriesDetail.mockResolvedValueOnce(cached(showDetail('42', EPISODES)));
    await s.ok();
    expect(s.focused()).toBe('episodes-1');
  });

  it('a key went to the wall before the failure: the panel doesn’t take the focus', async () => {
    const catalogue = showCatalogue();
    const pending = deferred<{ data: SeriesDetail }>();
    catalogue.seriesDetail.mockReturnValue(pending.promise as never);
    const s = await start({ catalogue });
    s.press('up');
    const at = s.focused();
    expect(at).toMatch(/^wall\//);
    pending.reject(new AppFailure(appError('PROVIDER_DOWN', 'load-detail', { httpStatus: 521 })));
    await settle();
    expect(s.text()).toContain(showEn['show.failed']);
    expect(s.focused()).toBe(at);
    s.press('down');
    expect(s.focused()).toBe('retry');
  });

  it('no episode: the sentence and Back', async () => {
    const s = await start({ catalogue: answering(showDetail('42', [])) });
    expect(s.text()).toContain(showEn['show.empty']);
    expect(s.focused()).toBe('empty-back');
    await s.ok();
    expect(written(s)).toBe('#/series');
  });

  it('by its path and nothing known: the panel alone, on the plain stage', async () => {
    const catalogue = showCatalogue();
    catalogue.seriesDetail.mockRejectedValue(
      new AppFailure(appError('PROVIDER_UNREACHABLE', 'load-detail')),
    );
    const s = await startShow({ uiMode: 'tv', catalogue });
    await s.open('/show/42');
    expect(s.text()).toContain(showEn['show.failed.page']);
    expect(s.table()).toBe('134');
    expect(s.focused()).toBe('retry');
  });
});

it('French', async () => {
  const s = await start({ locale: 'fr-FR' });
  expect(s.wall()).toContain('Épisode 1, Episode Title 1.1');
  s.press('up');
  s.press('right');
  await s.ok();
  expect(rows()).toEqual([showFr['show.about.episode'], showFr['show.about']]);
});
