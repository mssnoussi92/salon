// The film detail page (US-27; S12, 05 §4.8, §5.4) in the real shell, focus engine, Movies grid and
// player route: what the list knew at once and one request (AC1), the details as they arrive and
// nothing missing shown (AC3), the raw name (AC4), Play (AC2), the plot's More, the focus map, the
// panels (05 §4.14), the page opened by its path (Home, a reload), a revalidation, leaving, and
// Back to the grid's poster.
import { appError, AppFailure, itemKeyOf, type MovieDetail } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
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
  films,
  settle,
  startDetail,
  stopDetails,
  sync,
  type Detail,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopDetails();
  dom.restore();
});

/** The plot's paragraph is cut by its clamp: it is taller than its box. */
function cutPlots(): void {
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLElement): number {
      return this.classList.contains(styles['plot'] ?? 'none') ? 5000 : 0;
    },
  });
}

/** The page's title, its first heading. */
const title = (d: Detail): string | null => d.host.querySelector('h1')?.textContent ?? null;

describe('what the list knew, then the details (AC1, AC3)', () => {
  it('shows the poster, title, year and rating at once, and asks for this film once', async () => {
    const d = await startDetail();
    await d.choose(chosenFilm('42'));
    expect(d.writes[d.writes.length - 1]).toBe('#/movie/42');
    expect(title(d)).toBe('Film 42');
    expect(d.text()).toContain('2021');
    expect(d.text()).toContain('★ 7.2');
    expect(d.text()).toContain('Rated 7.2 out of 10');
    expect(d.host.querySelectorAll('img')).toHaveLength(1);
    expect(d.catalogue.movieDetail).toHaveBeenCalledTimes(1);
    expect(d.catalogue.movieDetail).toHaveBeenCalledWith(
      '42',
      expect.objectContaining({ priority: 'user' }),
    );
    // The plot's place holds a skeleton; Play is ready.
    expect(d.text()).toContain(movieEn['movie.loading']);
    expect(d.button(movieEn['movie.play']).hasAttribute('aria-busy')).toBe(false);
  });

  it('adds the plot, genre, duration, director, cast and backdrop as they arrive', async () => {
    const catalogue = detailCatalogue();
    const pending = deferred<{ data: MovieDetail }>();
    catalogue.movieDetail.mockReturnValue(pending.promise as never);
    const d = await startDetail({ uiMode: 'tv', catalogue });
    await d.choose(chosenFilm('42'));
    pending.resolve(cached(detail('42', { backdrop: 'http://images.example/backdrop/42.jpg' })));
    await settle();
    const text = d.text();
    expect(text).not.toContain(movieEn['movie.loading']);
    expect(text).toContain('A made-up plot about an example family.');
    expect(text).toContain('Drama, Comedy');
    expect(text).toContain('1 h 42 min');
    expect(text).toContain('Example Director');
    expect(text).toContain('Example Person, Other Example Person');
    expect(d.host.querySelectorAll('img')).toHaveLength(2);
    // The meta line in 05 §4.8's order.
    expect(d.host.querySelector('h1 + p')?.textContent).toBe(
      '2021·1 h 42 min·★ 7.2Rated 7.2 out of 10·Drama, Comedy',
    );
  });

  it('never shows "undefined", "null" or a rating of 0; a missing field is left out', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(
      cached({ id: '7', genre: 'undefined', cast: ' null ', director: '', plot: 'null', tags: [] }),
    );
    const d = await startDetail({ catalogue });
    await d.choose(chosenFilm('7', { rating: 0, year: undefined as never }));
    const text = d.text().toLowerCase();
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('null');
    expect(text).not.toContain('★');
    expect(text).not.toContain(movieEn['movie.director'].toLowerCase());
    expect(text).not.toContain(movieEn['movie.cast'].toLowerCase());
    expect(d.host.querySelector('h1 + p')).toBeNull();
  });

  it('shows the provider’s raw name when it differs from the clean title (AC4)', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(cached(detail('8', { tags: ['MULTI', '4K'] })));
    const d = await startDetail({ catalogue });
    await d.choose(chosenFilm('8', { name: 'FR - Film 8 (2021) [MULTI] 4K' }));
    expect(d.text()).toContain(`${movieEn['movie.raw.name']}FR - Film 8 (2021) [MULTI] 4K`);
    expect(d.text()).toContain('MULTI4K');
    stopDetails();
    const same = await startDetail({ catalogue });
    await same.choose(chosenFilm('9'));
    expect(same.text()).not.toContain(movieEn['movie.raw.name']);
  });

  it('swaps in a revalidated detail; another film’s does nothing', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(cached(detail('42')));
    const d = await startDetail({ catalogue });
    await d.choose(chosenFilm('42'));
    d.catalogue.revalidate({ ref: { store: 'movie-detail', id: '43' }, changed: true });
    d.catalogue.revalidate({ ref: { store: 'movie-detail', id: '42' }, changed: false });
    expect(catalogue.movieDetail).toHaveBeenCalledTimes(1);
    catalogue.movieDetail.mockResolvedValueOnce(
      cached(detail('42', { plot: 'A newer made-up plot.' })),
    );
    d.catalogue.revalidate({ ref: { store: 'movie-detail', id: '42' }, changed: true });
    await settle();
    expect(catalogue.movieDetail).toHaveBeenCalledTimes(2);
    expect(d.text()).toContain('A newer made-up plot.');
    expect(d.text()).not.toContain(movieEn['movie.loading']);
  });

  it('a revalidation while the details still load leaves that load to answer', async () => {
    const catalogue = detailCatalogue();
    const pending = deferred<{ data: MovieDetail }>();
    catalogue.movieDetail.mockReturnValue(pending.promise as never);
    const d = await startDetail({ catalogue });
    await d.choose(chosenFilm('42'));
    const signal = catalogue.movieDetail.mock.calls[0]?.[1]?.signal;
    d.catalogue.revalidate({ ref: { store: 'movie-detail', id: '42' }, changed: true });
    await settle();
    expect(catalogue.movieDetail).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(false);
    pending.resolve(cached(detail('42')));
    await settle();
    expect(d.text()).toContain('A made-up plot about an example family.');
  });
});

describe('Play and the focus map (AC2; 05 §5.4)', () => {
  it('Play is focused first and hands the film to the player', async () => {
    const d = await startDetail({ uiMode: 'tv' });
    const film = chosenFilm('42');
    await d.choose(film);
    expect(d.focused()).toBe('play');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/play/movie/42');
    expect(d.playback.play).toHaveBeenCalledWith({
      accountId: ACCOUNT.id,
      item: film,
      itemKey: itemKeyOf(ACCOUNT.libraryKey, 'movie', '42'),
    });
    // Back from the player: the page as it was, Play focused.
    d.press('back');
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/movie/42');
    expect(title(d)).toBe('Film 42');
    expect(d.focused()).toBe('play');
  });

  it('Up reaches ‹ Back; Down goes to More only when the plot is cut', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(cached(detail('42')));
    const d = await startDetail({ uiMode: 'tv', catalogue });
    await d.choose(chosenFilm('42'));
    d.press('up');
    expect(d.focused()).toBe('back');
    d.press('down');
    expect(d.focused()).toBe('play');
    d.press('down');
    expect(d.focused()).toBe('play');
    expect(() => d.button(movieEn['movie.more'])).toThrow();
  });

  it('More opens the whole plot; Back closes it, the focus back on More', async () => {
    cutPlots();
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(cached(detail('42')));
    const d = await startDetail({ uiMode: 'tv', catalogue });
    await d.choose(chosenFilm('42'));
    d.press('down');
    expect(d.focused()).toBe('more');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('Film 42');
    expect(dialog?.textContent).toContain('A made-up plot about an example family.');
    d.press('back');
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(d.focused()).toBe('more');
    d.press('up');
    expect(d.focused()).toBe('play');
  });

  it('‹ Back, by a click, returns to the grid', async () => {
    const d = await startDetail();
    await d.choose(chosenFilm('42'));
    sync(() => d.button(movieEn['movie.back']).click());
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/movies');
  });

  it('Back from the page: the grid, on the poster it came from (05 §5.4)', async () => {
    const catalogue = detailCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(2)));
    catalogue.items.mockResolvedValue(cached(films(8)));
    catalogue.movieDetail.mockResolvedValue(cached(detail('3')));
    const d = await startDetail({ uiMode: 'tv', catalogue });
    d.press('ok');
    await settle();
    d.press('right');
    d.press('right');
    expect(d.index()).toBe(2);
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/movie/3');
    expect(title(d)).toBe('Film 3');
    expect(d.focused()).toBe('play');
    d.press('back');
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/movies');
    expect(d.focused()).toBe('grid-100-provider');
    expect(d.index()).toBe(2);
  });
});

describe('opened by its path alone (Home’s favourites, a reload)', () => {
  it('shows placeholders and a waiting Play, then the detail’s own summary', async () => {
    const catalogue = detailCatalogue();
    const pending = deferred<{ data: MovieDetail }>();
    catalogue.movieDetail.mockReturnValue(pending.promise as never);
    const d = await startDetail({ uiMode: 'tv', catalogue });
    await d.open('/movie/92001');
    expect(title(d)).toBeNull();
    const play = d.button(movieEn['movie.play']);
    expect(play.getAttribute('aria-busy')).toBe('true');
    expect(d.focused()).toBe('play');
    d.press('ok');
    expect(d.playback.play).not.toHaveBeenCalled();
    const summary = chosenFilm('92001', { title: 'Example Film One', rating: undefined as never });
    pending.resolve(cached(detail('92001', { summary })));
    await settle();
    expect(title(d)).toBe('Example Film One');
    expect(play.hasAttribute('aria-busy')).toBe(false);
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.playback.play).toHaveBeenCalledWith(expect.objectContaining({ item: summary }));
  });

  it('the list’s fields win; the detail fills what the list lacked, its title with its year', async () => {
    const catalogue = detailCatalogue();
    // No year field in the list: its title still ends in it. The details know it: once is enough.
    const listed = 'Umbrella Court 2021';
    const summary = chosenFilm('5', { name: listed, title: 'Umbrella Court', rating: 6 });
    catalogue.movieDetail.mockResolvedValue(cached(detail('5', { summary })));
    const d = await startDetail({ catalogue });
    await d.choose(
      chosenFilm('5', {
        name: listed,
        title: listed,
        year: undefined as never,
      }),
    );
    expect(title(d)).toBe('Umbrella Court');
    // Once in the facts, once in the provider's own name at the end.
    expect(d.text().split('2021')).toHaveLength(3);
    expect(d.text()).toContain(`${movieEn['movie.raw.name']}${listed}`);
    expect(d.text()).toContain('★ 7.2');
  });

  it('a later visit by its path starts from the detail, not from an older hand-over', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockReturnValue(new Promise<never>(() => undefined));
    const d = await startDetail({ catalogue });
    await d.choose(chosenFilm('7'));
    expect(title(d)).toBe('Film 7');
    d.press('back');
    await settle();
    await d.open('/movie/7');
    expect(title(d)).toBeNull();
    expect(d.button(movieEn['movie.play']).getAttribute('aria-busy')).toBe('true');
  });

  it('after another film was opened, Back brings this one back as the list gave it', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockImplementation((id) => Promise.resolve(cached(detail(id))));
    const d = await startDetail({ catalogue });
    await d.choose(chosenFilm('1'));
    await d.choose(chosenFilm('2'));
    expect(title(d)).toBe('Film 2');
    d.press('back');
    await settle();
    expect(title(d)).toBe('Film 1');
  });
});

describe('failures (05 §4.14)', () => {
  it('a panel in place of the plot; the rest stays usable; Try again loads it again', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockRejectedValueOnce(
      new AppFailure(appError('PROVIDER_DOWN', 'load-detail', { httpStatus: 521 })),
    );
    const d = await startDetail({ uiMode: 'tv', catalogue });
    await d.choose(chosenFilm('42'));
    expect(d.text()).toContain(movieEn['movie.failed']);
    expect(title(d)).toBe('Film 42');
    // The focus stays on Play (05 §5.3 rule 8); Down reaches the panel.
    expect(d.focused()).toBe('play');
    d.press('down');
    expect(d.focused()).toBe('retry');
    sync(() => d.button('Details').click());
    expect(d.text()).toContain('PROVIDER_DOWN · load-detail · HTTP 521');
    catalogue.movieDetail.mockResolvedValueOnce(cached(detail('42')));
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(catalogue.movieDetail).toHaveBeenCalledTimes(2);
    expect(d.text()).toContain('A made-up plot about an example family.');
    expect(d.text()).not.toContain(movieEn['movie.failed']);
  });

  it('nothing known and no details: the page is the panel, its Try again focused', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockRejectedValue(
      new AppFailure(appError('PROVIDER_UNREACHABLE', 'load-detail')),
    );
    const d = await startDetail({ uiMode: 'tv', catalogue });
    await d.open('/movie/92001');
    expect(d.text()).toContain(movieEn['movie.failed.page']);
    expect(d.text()).toContain('The provider didn’t answer in time.');
    expect(d.focused()).toBe('retry');
    expect(() => d.button(movieEn['movie.play'])).toThrow();
  });

  it('a film the provider doesn’t know: "No longer available" and Back', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(cached({ id: '404', tags: [] }));
    const d = await startDetail({ uiMode: 'tv', catalogue });
    await d.open('/movie/404');
    expect(d.text()).toContain(movieEn['movie.removed']);
    expect(d.text()).toContain(movieEn['movie.removed.sentence']);
    expect(d.focused()).toBe('back');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/movies');
  });

  it('leaving the page stops its request', async () => {
    const d = await startDetail();
    await d.choose(chosenFilm('42'));
    const signal = d.catalogue.movieDetail.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    d.press('back');
    await settle();
    expect(signal?.aborted).toBe(true);
  });
});

describe('the layouts (05 §4.8)', () => {
  /** The class's elements under `root`. */
  const all = (root: ParentNode | null | undefined, name: string): Element[] => [
    ...(root?.querySelectorAll(`.${styles[name] ?? 'none'}`) ?? []),
  ];
  /** The backdrop's layer on wide layouts, and whether its image has loaded (`.shown`). */
  const backdrop = (d: Detail): Element | undefined => all(d.host, 'backdrop')[0];
  const shown = (layer: Element | undefined): boolean =>
    layer?.classList.contains(styles['shown'] ?? 'none') === true;
  /** The `<img>` fires `load` or `error`, as the browser would (happy-dom loads no image). */
  const fire = (layer: Element | undefined, type: 'load' | 'error'): void =>
    sync(() => layer?.querySelector('img')?.dispatchEvent(new Event(type)));
  /** A narrow window: the compact layout. */
  const narrow = (): void => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  };

  it('TV: the poster beside the words, the backdrop behind the page once loaded', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(
      cached(detail('42', { backdrop: 'http://images.example/backdrop/42.jpg' })),
    );
    const d = await startDetail({ uiMode: 'tv', catalogue });
    await d.choose(chosenFilm('42'));
    expect(all(d.host, 'columns')).toHaveLength(1);
    expect(all(d.host, 'hero')).toHaveLength(0);
    // Loading: the layer and its art box are there but hidden, scrim and initials tile included.
    expect(backdrop(d)?.querySelector('img')).not.toBeNull();
    expect(all(backdrop(d), 'backdropArt')).toHaveLength(1);
    expect(shown(backdrop(d))).toBe(false);
    fire(backdrop(d), 'load');
    await settle();
    expect(shown(backdrop(d))).toBe(true);
  });

  it('TV: a backdrop that fails leaves the plain page', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(
      cached(detail('42', { backdrop: 'http://images.example/backdrop/42-gone.jpg' })),
    );
    const d = await startDetail({ uiMode: 'tv', catalogue });
    await d.choose(chosenFilm('42'));
    expect(shown(backdrop(d))).toBe(false);
    fire(backdrop(d), 'error');
    await settle();
    expect(backdrop(d)).toBeUndefined();
    expect(title(d)).toBe('Film 42');
  });

  it('the laptop: no backdrop behind the page, which is the table there (UI-13b)', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(
      cached(detail('42', { backdrop: 'http://images.example/backdrop/42.jpg' })),
    );
    const d = await startDetail({ uiMode: 'desktop', catalogue });
    await d.choose(chosenFilm('42'));
    expect(all(d.host, 'columns')).toHaveLength(1);
    expect(backdrop(d)).toBeUndefined();
  });

  it('the phone: ‹ Back, the poster centred at the top, the backdrop over it once loaded', async () => {
    narrow();
    const catalogue = detailCatalogue();
    const pending = deferred<{ data: MovieDetail }>();
    catalogue.movieDetail.mockReturnValue(pending.promise as never);
    const d = await startDetail({ uiMode: 'touch', catalogue });
    await d.choose(chosenFilm('42'));
    const hero = all(d.host, 'hero')[0];
    expect(hero).toBeDefined();
    expect(all(hero, 'heroPoster')).toHaveLength(1);
    expect(backdrop(d)).toBeUndefined();
    expect(d.button(movieEn['movie.play']).classList.contains(styles['actionWide'] ?? 'none')).toBe(
      true,
    );
    pending.resolve(cached(detail('42', { backdrop: 'http://images.example/backdrop/42.jpg' })));
    await settle();
    // The backdrop is known but its image hasn't loaded: the poster stays, the layer hidden.
    const layer = all(hero, 'heroBackdrop')[0];
    expect(all(hero, 'heroPoster')).toHaveLength(1);
    expect(layer?.querySelector('img')).not.toBeNull();
    expect(shown(layer)).toBe(false);
    expect(backdrop(d)).toBeUndefined();
    fire(layer, 'load');
    await settle();
    expect(shown(all(hero, 'heroBackdrop')[0])).toBe(true);
  });

  it('the phone: a backdrop that fails keeps the poster, with no initials tile of its own', async () => {
    narrow();
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(
      cached(detail('42', { backdrop: 'http://images.example/backdrop/42-broken.jpg' })),
    );
    const d = await startDetail({ uiMode: 'touch', catalogue });
    await d.choose(chosenFilm('42'));
    const hero = all(d.host, 'hero')[0];
    const layer = all(hero, 'heroBackdrop')[0];
    expect(shown(layer)).toBe(false);
    fire(layer, 'error');
    await settle();
    expect(all(hero, 'heroBackdrop')).toHaveLength(0);
    expect(all(hero, 'heroPoster')).toHaveLength(1);
    // What is left in the hero is the poster's art alone: one image, one tile under it.
    expect(hero?.querySelectorAll('img')).toHaveLength(1);
    expect(all(hero, 'backdropArt')).toHaveLength(0);
  });

  it('French words', async () => {
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(cached(detail('42')));
    const d = await startDetail({ catalogue, locale: 'fr-FR' });
    await d.choose(chosenFilm('42'));
    expect(d.text()).toContain('Réalisation');
    expect(d.text()).toContain('Note de 7,2 sur 10');
    expect(d.button('Lecture')).toBeDefined();
  });
});
