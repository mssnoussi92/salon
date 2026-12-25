// ☆ Favourite on the film page (S12) and the series page (S13) (US-39 AC1; 05 §4.8, §4.9, §5.9,
// §7.3) in the real shell, focus engine and pages, over the real LibraryService (CORE-11b) and a
// store in memory: second in the action row, so Right · OK from the first action (two presses);
// the star and `aria-pressed` say its state, a toast what a press did; a click and a tap; a failed
// save; a page opened by its path; the series page with no episode to play; French. Placeholders
// only.
import { itemKeyOf, type MovieDetail } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { favouriteOf, testLibrary } from '../browse/test-support.tsx';
import {
  chosenShow,
  season,
  showCatalogue,
  showDetail,
  startShow,
  stopShows,
} from '../series-detail/test-support.tsx';
import { movieEn } from './messages.en.ts';
import styles from './movie-detail.module.css';
import {
  ACCOUNT,
  cached,
  categories,
  chosenFilm,
  deferred,
  detail,
  detailCatalogue,
  settle,
  startDetail,
  stopDetails,
  sync,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopDetails();
  stopShows();
  vi.unstubAllGlobals();
  dom.restore();
});

const FILM = itemKeyOf(ACCOUNT.libraryKey, 'movie', '42');
const SERIES = itemKeyOf(ACCOUNT.libraryKey, 'series', '42');

/** The Favourite button: its words, whether it is on, and its star. */
function favourite(): { readonly button: HTMLButtonElement; readonly star: string | undefined } {
  const button = [...document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === movieEn['movie.favourite'],
  );
  if (button === undefined) throw new Error('no Favourite button');
  const star = button.querySelector('use')?.getAttribute('href')?.split('#')[1];
  return { button, star };
}

const pressed = (): string | null => favourite().button.getAttribute('aria-pressed');
const toast = (): string | null | undefined =>
  document.querySelector('[role="status"]')?.textContent;

/** A film page over `catalogue` answering the film's details at once. */
function answeringFilm() {
  const catalogue = detailCatalogue();
  catalogue.movieDetail.mockResolvedValue(cached(detail('42')));
  return catalogue;
}

describe('on the film page (05 §4.8)', () => {
  it('follows Play: Right · OK adds the film, the star fills, a toast says so', async () => {
    const library = testLibrary();
    const d = await startDetail({
      uiMode: 'desktop',
      catalogue: answeringFilm(),
      library: library.service,
    });
    await d.choose(chosenFilm('42'));
    expect(d.focused()).toBe('play');
    expect(pressed()).toBe('false');
    expect(favourite().star).toBe('star');
    d.press('right');
    expect(d.focused()).toBe('favourite');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(pressed()).toBe('true');
    expect(favourite().star).toBe('star-filled');
    expect(favourite().button.textContent?.trim()).toBe('Favourite');
    expect(toast()).toBe(movieEn['movie.favourite.added']);
    expect(library.service.favourites.movie.get().map((record) => record.itemKey)).toEqual([FILM]);
    expect(library.stored.get(FILM)?.snapshot).toMatchObject({
      title: 'Film 42',
      year: 2021,
      image: 'http://images.example/poster/42.jpg',
      durationSec: 6120,
    });
    // The focus stays on it, so OK again takes it back.
    expect(d.focused()).toBe('favourite');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(pressed()).toBe('false');
    expect(library.service.favourites.movie.get()).toEqual([]);
    expect(library.stored.has(FILM)).toBe(false);
    expect(toast()).toBe(movieEn['movie.favourite.removed']);
    // Up from it reaches ‹ Back, Left goes back to Play.
    d.press('left');
    expect(d.focused()).toBe('play');
  });

  it('shows a favourite as one, and a click takes it out (desktop)', async () => {
    const library = testLibrary({ favourites: [favouriteOf(chosenFilm('42'), 1)] });
    const d = await startDetail({ catalogue: answeringFilm(), library: library.service });
    await d.choose(chosenFilm('42'));
    expect(pressed()).toBe('true');
    sync(() => favourite().button.click());
    await settle();
    expect(pressed()).toBe('false');
    expect(library.service.isFavourite(FILM)).toBe(false);
  });

  it('the phone: a tap, the button on the line under the full-width Play', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const library = testLibrary();
    const d = await startDetail({
      uiMode: 'touch',
      catalogue: answeringFilm(),
      library: library.service,
    });
    await d.choose(chosenFilm('42'));
    const play = d.button(movieEn['movie.play']);
    expect(play.classList.contains(styles['actionWide'] ?? 'none')).toBe(true);
    expect(play.nextElementSibling).toBe(favourite().button);
    sync(() => favourite().button.click());
    await settle();
    expect(pressed()).toBe('true');
  });

  it('a page opened by its path: presses wait until the film is known', async () => {
    const library = testLibrary();
    const catalogue = detailCatalogue();
    const pending = deferred<{ data: MovieDetail }>();
    catalogue.movieDetail.mockReturnValue(pending.promise as never);
    const d = await startDetail({ uiMode: 'desktop', catalogue, library: library.service });
    await d.open('/movie/42');
    d.press('right');
    expect(d.focused()).toBe('favourite');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(library.service.isFavourite(FILM)).toBe(false);
    pending.resolve(cached(detail('42', { summary: chosenFilm('42') })));
    await settle();
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(library.service.isFavourite(FILM)).toBe(true);
  });

  it('a film handed over from Favourites gets its raw name from the details (US-27 AC4)', async () => {
    const catalogue = detailCatalogue();
    const summary = chosenFilm('42', { name: 'FR - Film 42 (2021) [MULTI]' });
    catalogue.movieDetail.mockResolvedValue(cached(detail('42', { summary })));
    const d = await startDetail({ catalogue, library: testLibrary().service });
    // What the library saved: the clean title only, as Favourites hands it over.
    await d.choose(chosenFilm('42', { name: 'Film 42', rating: undefined as never }));
    expect(d.text()).toContain(`${movieEn['movie.raw.name']}FR - Film 42 (2021) [MULTI]`);
    expect(d.host.querySelector('h1')?.textContent).toBe('Film 42');
  });

  it('saves the list’s name when the details’ says less, so Favourites shows its chips (US-29b)', async () => {
    const raw = 'Film 42 [مترجم] MULTI';
    const library = testLibrary();
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(cached(detail('42', { summary: chosenFilm('42') })));
    const [category] = categories(1);
    catalogue.categories.mockResolvedValue(cached([{ ...category!, langTags: ['fr'] }]));
    const d = await startDetail({ catalogue, library: library.service });
    await d.choose(chosenFilm('42', { name: raw }));
    sync(() => favourite().button.click());
    await settle();
    expect(library.stored.get(FILM)?.snapshot).toMatchObject({
      title: 'Film 42',
      name: raw,
      langTags: ['fr', 'sub'],
    });
    d.press('back');
    await settle();
    sync(() => d.button('Favourites').click());
    await settle();
    expect(d.text()).toContain('French, Subtitled');
  });

  it('a save that fails puts the star back and says so', async () => {
    const library = testLibrary();
    library.failWrites(true);
    const d = await startDetail({ catalogue: answeringFilm(), library: library.service });
    await d.choose(chosenFilm('42'));
    sync(() => favourite().button.click());
    await settle();
    expect(pressed()).toBe('false');
    expect(toast()).toBe(movieEn['movie.favourite.failed']);
  });

  it('French words', async () => {
    const library = testLibrary();
    const d = await startDetail({
      catalogue: answeringFilm(),
      library: library.service,
      locale: 'fr-FR',
    });
    await d.choose(chosenFilm('42'));
    sync(() => d.button('Favori').click());
    await settle();
    expect(toast()).toBe('Ajouté aux favoris');
  });

  it('without a library there is no button, and Right from Play stays', async () => {
    const d = await startDetail({ uiMode: 'desktop', catalogue: answeringFilm() });
    await d.choose(chosenFilm('42'));
    expect(favourite).toThrow();
    d.press('right');
    expect(d.focused()).toBe('play');
  });
});

describe('on the series page (05 §4.9)', () => {
  function answeringShow(fail = false) {
    const catalogue = showCatalogue();
    if (fail) catalogue.seriesDetail.mockRejectedValue(new Error('made-up failure'));
    else catalogue.seriesDetail.mockResolvedValue(cached(showDetail('42', season(1, 4))));
    return catalogue;
  }

  it('follows the main button: Right · OK adds the series', async () => {
    const library = testLibrary();
    const s = await startShow({
      uiMode: 'desktop',
      catalogue: answeringShow(),
      library: library.service,
    });
    await s.choose(chosenShow('42'));
    expect(s.focused()).toBe('main');
    s.press('right');
    expect(s.focused()).toBe('favourite');
    await s.ok();
    expect(pressed()).toBe('true');
    expect(library.service.favourites.series.get().map((record) => record.itemKey)).toEqual([
      SERIES,
    ]);
    expect(library.stored.get(SERIES)?.snapshot).toMatchObject({ title: 'Series 42', year: 2016 });
    expect(toast()).toBe(movieEn['movie.favourite.added']);
  });

  it('stays when the details fail: the panel in the lists’ place, Favourite above it', async () => {
    const library = testLibrary();
    const s = await startShow({
      uiMode: 'desktop',
      catalogue: answeringShow(true),
      library: library.service,
    });
    await s.choose(chosenShow('42'));
    expect(s.focused()).toBe('retry');
    expect(() => s.button('Play S01E01')).toThrow();
    s.press('up');
    expect(s.focused()).toBe('favourite');
    await s.ok();
    expect(library.service.isFavourite(SERIES)).toBe(true);
  });
});
