// The film's page on the TV with its remote (UI-16; 05 §4.8, §5.4) in the real shell, frame, focus engine,
// Movies grid and player: the wall's words, every situation of 05 §4.8's table of keys, the paths (the
// plot's line and "About" on any film, the category under the keys and Back from it), one request a page,
// the failures, French. Its boxes are tv-film.browser.test.tsx's. Placeholders only.
import { appError, AppFailure, itemKeyOf, type Progress } from '@salon/core/domain';
import type { MovieDetail } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { testLibrary } from '../browse/test-support.tsx';
import { movieEn } from './messages.en.ts';
import { movieFr } from './messages.fr.ts';
import {
  ACCOUNT,
  cached,
  categories,
  chosenFilm,
  deferred,
  detail,
  detailCatalogue,
  films,
  listOf,
  routeSelector,
  settle,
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

const FILM = itemKeyOf(ACCOUNT.libraryKey, 'movie', '42');

/** Film 42 left at 2,530 s of 6,120 s: "Resume from 42:10", 59 min 50 s left. */
const STARTED: Progress = {
  itemKey: FILM,
  libraryKey: ACCOUNT.libraryKey,
  kind: 'movie',
  positionSec: 2530,
  durationSec: 6120,
  snapshot: { title: 'Film 42' },
  watched: false,
  updatedAt: 1,
};

function answering(of: (id: string) => MovieDetail = (id) => detail(id)): DetailCatalogue {
  const catalogue = detailCatalogue();
  catalogue.movieDetail.mockImplementation((id) => Promise.resolve(cached(of(id))));
  return catalogue;
}

const start = (options: DetailOptions = {}): Promise<Detail> =>
  startDetail({ uiMode: 'tv', catalogue: answering(), ...options });

async function ok(d: Detail): Promise<void> {
  d.press('ok');
  d.press('ok', 'up');
  await settle();
}

/** The keys on the table: their focus IDs in order, and their words. */
const keys = (d: Detail): string[] =>
  [...d.host.querySelectorAll('[data-focus-id$="/actions"] button')].map(
    (each) => each.getAttribute('data-focus-id')?.replace(/^.*\//, '') ?? '',
  );
const sheet = (): HTMLElement | null => document.querySelector('[role="dialog"]');
/** The sheet's rows, without its own Close. */
const rows = (): string[] =>
  [...(sheet()?.querySelectorAll('button') ?? [])]
    .filter((each) => !(each.dataset['focusId'] ?? '').endsWith('.close'))
    .map((each) => each.textContent?.trim() ?? '');
const written = (d: Detail): string | undefined => d.writes[d.writes.length - 1];

describe('the wall (05 §4.8)', () => {
  it('what the list knew at once, then the details; one request', async () => {
    const catalogue = detailCatalogue();
    const pending = deferred<{ data: MovieDetail }>();
    catalogue.movieDetail.mockReturnValue(pending.promise as never);
    const d = await start({ catalogue });
    await d.choose(chosenFilm('42'));
    expect(d.wall()).toContain('Film 42 | 2021, rated 7.2');
    expect(d.focused()).toBe('play');
    pending.resolve(cached(detail('42')));
    await settle();
    expect(d.wall()).toContain('2021, 1 h 42, Drama, Comedy, rated 7.2');
    expect(d.wall()).toContain('A made-up plot about an example family.');
    expect(d.table()).toBe('768');
    expect(catalogue.movieDetail).toHaveBeenCalledTimes(1);
  });

  it('nothing missing is written: no "undefined", no rating of 0', async () => {
    const bare: MovieDetail = { id: '7', genre: 'undefined', plot: 'null', tags: [] };
    const d = await start({ catalogue: answering(() => bare) });
    await d.choose(chosenFilm('7', { rating: 0, year: undefined as never }));
    expect(d.text().toLowerCase()).not.toMatch(/undefined|null|rated/);
    // The plot's line still says what it opens.
    d.press('up');
    expect(d.focused()).toBe('wall/plot');
    expect(d.wall()).toBe(`Film 7 | ${movieEn['movie.about']}`);
  });

  it('OK on the plot opens "About this film": everything, and Back returns to the plot', async () => {
    const d = await start({ catalogue: answering((id) => detail(id, { tags: ['4K'] })) });
    await d.choose(chosenFilm('42', { name: 'FR - Film 42 (2021) 4K' }));
    d.press('up');
    await ok(d);
    expect(d.focused()).toBe('about.text');
    const text = sheet()?.textContent ?? '';
    for (const said of [
      'A made-up plot about an example family.',
      'Drama, Comedy',
      'Example Director',
      'Example Person, Other Example Person',
      '4K',
      'FR - Film 42 (2021) 4K',
    ]) {
      expect(text).toContain(said);
    }
    d.press('back');
    await settle();
    expect(sheet()).toBeNull();
    expect(d.focused()).toBe('wall/plot');
    d.press('down');
    expect(d.focused()).toBe('play');
  });
});

describe('the keys, situation by situation (05 §4.8)', () => {
  it('not begun: Play, More; with a library, Favourite between them', async () => {
    const d = await start();
    await d.choose(chosenFilm('42'));
    expect(keys(d)).toEqual(['play', 'options']);
    stopDetails();
    const kept = await start({ library: testLibrary().service });
    await kept.choose(chosenFilm('42'));
    expect(keys(kept)).toEqual(['play', 'favourite', 'options']);
    kept.press('right');
    await ok(kept);
    expect(kept.button(movieEn['movie.favourite']).getAttribute('aria-pressed')).toBe('true');
    kept.press('left');
    await ok(kept);
    expect(written(kept)).toBe('#/play/movie/42');
    expect(kept.playback.play).toHaveBeenCalledWith(
      expect.objectContaining({ itemKey: FILM, item: chosenFilm('42') }),
    );
    kept.press('back');
    await settle();
    expect(kept.focused()).toBe('play');
  });

  it('begun: Resume at its place, From the start, what is left and when it ends', async () => {
    const d = await start({ library: testLibrary({ progress: [STARTED] }).service });
    await d.choose(chosenFilm('42'));
    expect(keys(d)).toEqual(['play', 'favourite', 'startover', 'options']);
    const resume = d.button('Resume from 42:10');
    expect(resume.textContent?.trim()).toBe(movieEn['movie.resume.short']);
    expect(d.text()).toMatch(/left, ends at \d/);
    await ok(d);
    expect(d.playback.last().startAtSec).toBe(2530);
    d.press('back');
    await settle();
    d.press('right');
    d.press('right');
    expect(d.focused()).toBe('startover');
    await ok(d);
    expect(d.playback.last().startAtSec).toBeUndefined();
  });

  it('More: Remove from Continue watching closes the sheet, and the focus stays on More', async () => {
    const library = testLibrary({ progress: [STARTED] });
    const d = await start({ library: library.service });
    await d.choose(chosenFilm('42'));
    for (let i = 0; i < 3; i += 1) d.press('right');
    expect(d.focused()).toBe('options');
    await ok(d);
    expect(rows()).toEqual([movieEn['movie.about'], movieEn['movie.continue.remove']]);
    d.press('down');
    await ok(d);
    expect(sheet()).toBeNull();
    expect(library.service.resumeAt(FILM)).toBeUndefined();
    expect(keys(d)).toEqual(['play', 'favourite', 'options']);
    expect(d.focused()).toBe('options');
  });

  it('More: About opens its own sheet; Back goes to More', async () => {
    const d = await start();
    await d.choose(chosenFilm('42'));
    d.press('right');
    await ok(d);
    await ok(d);
    expect(d.focused()).toBe('about.text');
    d.press('back');
    await settle();
    expect(d.focused()).toBe('options');
  });

  it('a film that won’t play here: the badge on the wall, and Try here anyway plays it', async () => {
    const d = await start({ playability: routeSelector() });
    await d.choose(chosenFilm('42', { container: 'avi' }));
    expect(d.wall()).toContain(`AVI · ${movieEn['movie.badge.unsupported']}`);
    expect(d.focused()).toBe('play');
    expect(d.button(movieEn['movie.try'])).toBeDefined();
    await ok(d);
    expect(d.playback.play).toHaveBeenCalledTimes(1);
  });

  it('opened by its path: Play waits for the film, then plays it', async () => {
    const catalogue = detailCatalogue();
    const pending = deferred<{ data: MovieDetail }>();
    catalogue.movieDetail.mockReturnValue(pending.promise as never);
    const d = await start({ catalogue });
    await d.open('/movie/42');
    expect(d.focused()).toBe('play');
    await ok(d);
    expect(d.playback.play).not.toHaveBeenCalled();
    pending.resolve(cached(detail('42', { summary: chosenFilm('42') })));
    await settle();
    expect(d.wall()).toContain('Film 42');
    await ok(d);
    expect(d.playback.play).toHaveBeenCalledTimes(1);
  });
});

describe('in the same category (05 §4.8)', () => {
  const FILMS = films(6);
  const at = async (index: number, options: DetailOptions = {}): Promise<Detail> => {
    const d = await start(options);
    const film = FILMS[index];
    if (film === undefined) throw new Error('no film');
    await d.choose(film, listOf(FILMS, index));
    return d;
  };

  it('Down: the next film, the table up and the wall on it; Up: the keys and this film', async () => {
    const d = await at(2);
    expect(d.text()).toContain(movieEn['movie.category']);
    d.press('down');
    expect(d.focused()).toBe('category');
    expect(d.index()).toBe(2);
    expect(d.table()).toBe('376');
    expect(d.wall()).toContain(FILMS[3]?.title ?? '-');
    d.press('left');
    expect(d.wall()).toContain(FILMS[1]?.title ?? '-');
    d.press('up');
    expect(d.focused()).toBe('play');
    expect(d.table()).toBe('768');
    expect(d.wall()).toContain(FILMS[2]?.title ?? '-');
    // Looking at them asked nothing of the provider.
    expect(d.catalogue.movieDetail).toHaveBeenCalledTimes(1);
    expect(d.catalogue.items).not.toHaveBeenCalled();
  });

  it('OK opens its page; Back returns to this one, on the row where it was left', async () => {
    const d = await at(2);
    d.press('down');
    d.press('right');
    await ok(d);
    expect(written(d)).toBe(`#/movie/${FILMS[4]?.id ?? ''}`);
    expect(d.wall()).toContain(FILMS[4]?.title ?? '-');
    expect(d.focused()).toBe('play');
    d.press('back');
    await settle();
    expect(written(d)).toBe(`#/movie/${FILMS[2]?.id ?? ''}`);
    expect(d.focused()).toBe('category');
    expect(d.wall()).toContain(FILMS[4]?.title ?? '-');
  });

  it('the last film enters it on the one before; alone in its list, or without one: no row', async () => {
    const d = await at(5);
    d.press('down');
    expect(d.index()).toBe(4);
    stopDetails();
    const alone = await start();
    await alone.choose(chosenFilm('42'), listOf([chosenFilm('42')]));
    expect(alone.text()).not.toContain(movieEn['movie.category']);
    alone.press('down');
    expect(alone.focused()).toBe('play');
    stopDetails();
    const none = await start();
    await none.choose(chosenFilm('42'));
    expect(none.text()).not.toContain(movieEn['movie.category']);
  });

  it('from the grid: OK on a poster, and Back on it', async () => {
    const catalogue = answering();
    catalogue.categories.mockResolvedValue(cached(categories(2)));
    catalogue.items.mockResolvedValue(cached(films(8)));
    const d = await start({ catalogue });
    d.press('right');
    d.press('right');
    const from = d.index();
    await ok(d);
    expect(d.focused()).toBe('play');
    d.press('back');
    await settle();
    expect(written(d)).toBe('#/movies');
    expect(d.focused()).toMatch(/^grid/);
    expect(d.index()).toBe(from);
  });
});

describe('failures (05 §4.14)', () => {
  it('the details fail: the film stays playable, the panel under the keys loads them again', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockRejectedValueOnce(
      new AppFailure(appError('PROVIDER_DOWN', 'load-detail', { httpStatus: 521 })),
    );
    const d = await start({ catalogue });
    await d.choose(chosenFilm('42'), listOf([chosenFilm('42'), chosenFilm('43')]));
    expect(d.wall()).toContain('Film 42');
    expect(d.text()).toContain(movieEn['movie.failed']);
    expect(d.focused()).toBe('play');
    d.press('down');
    expect(d.focused()).toBe('retry');
    d.press('up');
    expect(d.focused()).toBe('play');
    d.press('down');
    catalogue.movieDetail.mockResolvedValueOnce(cached(detail('42')));
    await ok(d);
    expect(d.text()).not.toContain(movieEn['movie.failed']);
    expect(d.wall()).toContain('A made-up plot');
    expect(d.focused()).toBe('play');
  });

  it('nothing known: the plain stage and the panel; no such film: "No longer available"', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockRejectedValue(
      new AppFailure(appError('PROVIDER_UNREACHABLE', 'load-detail')),
    );
    const d = await start({ catalogue });
    await d.open('/movie/92001');
    expect(d.text()).toContain(movieEn['movie.failed.page']);
    expect(d.table()).toBe('134');
    expect(d.focused()).toBe('retry');
    stopDetails();
    const gone = await start({ catalogue: answering((id) => ({ id, tags: [] })) });
    await gone.open('/movie/404');
    expect(gone.text()).toContain(movieEn['movie.removed']);
    expect(gone.focused()).toBe('back');
    await ok(gone);
    expect(written(gone)).toBe('#/movies');
  });

  it('leaving stops the request', async () => {
    const catalogue = detailCatalogue();
    const d = await start({ catalogue });
    await d.choose(chosenFilm('42'));
    const signal = catalogue.movieDetail.mock.calls[0]?.[1]?.signal;
    d.press('back');
    await settle();
    expect(signal?.aborted).toBe(true);
  });
});

it('French', async () => {
  const d = await start({
    locale: 'fr-FR',
    library: testLibrary({ progress: [STARTED] }).service,
  });
  await d.choose(chosenFilm('42'));
  expect(d.button('Reprendre à 42:10').textContent?.trim()).toBe(movieFr['movie.resume.short']);
  expect(d.button(movieFr['movie.fromstart'])).toBeDefined();
  expect(d.wall()).toContain('7,2');
  sync(() => d.button(movieFr['movie.actions']).click());
  await settle();
  expect(rows()).toEqual([movieFr['movie.about'], movieFr['movie.continue.remove']]);
});
