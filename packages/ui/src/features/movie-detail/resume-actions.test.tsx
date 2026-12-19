// Resume and Start over on the film page (US-40 AC2–AC4; 05 §4.8, §5.4, §5.8) in the real shell,
// focus engine, page and player route, over CORE-11b's real LibraryService and fixture progress
// records (PLY-01b's saved positions): ▶ Resume from 42:10 first, then ☆ Favourite, ↺ Start over
// and ⋯; OK resumes at the saved second, Start over from the start; the progress line; ⋯ More's
// Remove from Continue watching, and its failure; CORE-09a's edges (Play alone); a position saved
// while the page is open; the page opened by its path (a reload); clicks; the phone's Sheet;
// French. Placeholders only.
import { itemKeyOf, type Progress } from '@salon/core/domain';
import type { PlayContext } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import overlayStyles from '../../components/overlays.module.css';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { testLibrary } from '../browse/test-support.tsx';
import { movieEn } from './messages.en.ts';
import { movieFr } from './messages.fr.ts';
import styles from './movie-detail.module.css';
import {
  ACCOUNT,
  cached,
  chosenFilm,
  detail,
  detailCatalogue,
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
  vi.unstubAllGlobals();
  dom.restore();
});

const FILM = itemKeyOf(ACCOUNT.libraryKey, 'movie', '42');

/** Film 42's record as PLY-01b saves it: `positionSec` of `durationSec` (omitted: unknown). */
function played(positionSec: number, durationSec?: number, watched = false): Progress {
  return {
    itemKey: FILM,
    libraryKey: ACCOUNT.libraryKey,
    kind: 'movie',
    positionSec,
    ...(durationSec === undefined ? {} : { durationSec }),
    snapshot: { title: 'Film 42' },
    watched,
    updatedAt: 1,
  };
}

/** 2,530 s of 6,120 s: "Resume from 42:10", "42 min of 1 h 42 min" (41 %). */
const AT_41 = played(2530, 6120);
const RESUME = 'Resume from 42:10';
const LINE = '42 min of 1 h 42 min';

/** A catalogue answering Film 42's details (1 h 42 min) at once. */
function answeringFilm() {
  const catalogue = detailCatalogue();
  catalogue.movieDetail.mockResolvedValue(cached(detail('42')));
  return catalogue;
}

const toast = (): string | null | undefined =>
  document.querySelector('[role="status"]')?.textContent;
const menu = (): HTMLElement | null => document.querySelector('[role="menu"]');
const menuItems = (): string[] =>
  [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent ?? '');
const progressLine = (d: Detail): string | undefined =>
  d.host.querySelector(`.${styles['progress'] ?? 'none'}`)?.textContent ?? undefined;
const has = (d: Detail, text: string): boolean =>
  [...d.host.querySelectorAll('button')].some(
    (b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text,
  );
/** The last context the player was handed. */
const lastPlay = (d: Detail): PlayContext | undefined =>
  d.playback.play.mock.calls[d.playback.play.mock.calls.length - 1]?.[0];

async function filmPage(
  progress: readonly Progress[],
  options: { readonly uiMode?: 'tv' | 'desktop' | 'touch'; readonly locale?: 'fr-FR' } = {},
) {
  const library = testLibrary({ progress });
  const d = await startDetail({
    uiMode: options.uiMode ?? 'tv',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    catalogue: answeringFilm(),
    library: library.service,
  });
  await d.choose(chosenFilm('42'));
  return { d, library };
}

describe('a film with a resume point (AC2, AC3)', () => {
  it('TV: Resume from 42:10 first, Favourite, Start over, ⋯; OK resumes at the saved second', async () => {
    const { d } = await filmPage([AT_41]);
    expect(d.focused()).toBe('play');
    expect(has(d, movieEn['movie.play'])).toBe(false);
    expect(progressLine(d)).toBe(LINE);
    // The bar draws 41 % (2,530 of 6,120 s).
    expect(d.host.querySelector('[style*="scaleX(0.41"]')).not.toBeNull();
    // 05 §5.9: Favourite stays Right · OK from the first action; Start over and ⋯ follow.
    d.press('right');
    expect(d.focused()).toBe('favourite');
    d.press('right');
    expect(d.focused()).toBe('startover');
    d.press('right');
    expect(d.focused()).toBe('options');
    expect(d.button(movieEn['movie.actions']).getAttribute('aria-haspopup')).toBe('menu');
    d.press('left');
    d.press('left');
    d.press('left');
    expect(d.focused()).toBe('play');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/play/movie/42');
    expect(d.playback.play).toHaveBeenCalledWith({
      accountId: ACCOUNT.id,
      item: chosenFilm('42'),
      itemKey: FILM,
      startAtSec: 2530,
    });
    // Back from the player: the page as it was, Resume focused.
    d.press('back');
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/movie/42');
    expect(d.focused()).toBe('play');
    expect(has(d, RESUME)).toBe(true);
  });

  it('↺ Start over plays from the start (Right · Right · OK)', async () => {
    const { d, library } = await filmPage([AT_41]);
    d.press('right');
    d.press('right');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/play/movie/42');
    expect(lastPlay(d)).toEqual({ accountId: ACCOUNT.id, item: chosenFilm('42'), itemKey: FILM });
    // The point stays until the player saves a new one.
    expect(library.service.resumeAt(FILM)).toBe(2530);
  });

  it('desktop: a click on Resume, on Start over', async () => {
    const { d } = await filmPage([AT_41], { uiMode: 'desktop' });
    sync(() => d.button(movieEn['movie.startover']).click());
    await settle();
    expect(lastPlay(d)?.startAtSec).toBeUndefined();
    d.press('back');
    await settle();
    sync(() => d.button(RESUME).click());
    await settle();
    expect(lastPlay(d)?.startAtSec).toBe(2530);
  });

  it('a position saved while the page is open changes the button and the line at once', async () => {
    const { d, library } = await filmPage([]);
    expect(has(d, movieEn['movie.play'])).toBe(true);
    expect(has(d, movieEn['movie.startover'])).toBe(false);
    const input = {
      itemKey: FILM,
      libraryKey: ACCOUNT.libraryKey,
      kind: 'movie' as const,
      positionSec: 2530,
      durationSec: 6120,
      snapshot: { title: 'Film 42' },
    };
    sync(() => library.service.recordProgress(input));
    await settle();
    expect(has(d, RESUME)).toBe(true);
    expect(progressLine(d)).toBe(LINE);
    sync(() => library.service.recordProgress({ ...input, positionSec: 6120 }, { ended: true }));
    await settle();
    expect(has(d, movieEn['movie.play'])).toBe(true);
    expect(progressLine(d)).toBeUndefined();
  });

  it('no duration known: the button says where it resumes, with no line', async () => {
    const { d } = await filmPage([played(900)]);
    expect(has(d, 'Resume from 15:00')).toBe(true);
    expect(has(d, movieEn['movie.startover'])).toBe(true);
    expect(progressLine(d)).toBeUndefined();
  });
});

describe('no resume point: Play alone (CORE-09a)', () => {
  it.each([
    ['no record', []],
    ['60 s: not started', [played(60, 6120)]],
    ['95 %: watched', [played(5814, 6120)]],
    ['the end reached', [played(300, 6120, true)]],
  ] as const)('%s', async (_name, progress) => {
    const { d } = await filmPage(progress);
    expect(has(d, movieEn['movie.play'])).toBe(true);
    expect(has(d, movieEn['movie.startover'])).toBe(false);
    expect(has(d, movieEn['movie.actions'])).toBe(false);
    expect(progressLine(d)).toBeUndefined();
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(lastPlay(d)?.startAtSec).toBeUndefined();
  });

  it('no library (it failed to open): Play alone', async () => {
    const d = await startDetail({ uiMode: 'tv', catalogue: answeringFilm() });
    await d.choose(chosenFilm('42'));
    expect(has(d, movieEn['movie.play'])).toBe(true);
    expect(has(d, movieEn['movie.startover'])).toBe(false);
  });
});

describe('⋯ More: Remove from Continue watching (AC4)', () => {
  it('TV: the menu’s one entry takes the point away; Play comes back with the focus', async () => {
    const { d, library } = await filmPage([AT_41]);
    d.press('right');
    d.press('right');
    d.press('right');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(menu()).not.toBeNull();
    expect(document.getElementById('movie-more-title')?.textContent).toBe('Film 42');
    expect(menuItems()).toEqual([movieEn['movie.continue.remove']]);
    expect(d.button(movieEn['movie.actions']).getAttribute('aria-expanded')).toBe('true');
    expect(d.focused()).toBe('movie-more.remove');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(menu()).toBeNull();
    expect(toast()).toBe(movieEn['movie.continue.removed']);
    expect(library.service.resumeAt(FILM)).toBeUndefined();
    expect(library.service.continueWatching.get()).toEqual([]);
    expect(has(d, movieEn['movie.play'])).toBe(true);
    expect(has(d, movieEn['movie.startover'])).toBe(false);
    expect(has(d, movieEn['movie.actions'])).toBe(false);
    expect(progressLine(d)).toBeUndefined();
    expect(d.focused()).toBe('play');
  });

  it('Back closes the menu and the focus goes back to ⋯', async () => {
    const { d } = await filmPage([AT_41]);
    d.press('right');
    d.press('right');
    d.press('right');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    d.press('back');
    await settle();
    expect(menu()).toBeNull();
    expect(d.focused()).toBe('options');
    expect(d.button(movieEn['movie.actions']).getAttribute('aria-expanded')).toBe('false');
    expect(has(d, RESUME)).toBe(true);
  });

  it('a removal that fails keeps the point, and a toast says so (desktop clicks)', async () => {
    const { d, library } = await filmPage([AT_41], { uiMode: 'desktop' });
    library.failWrites(true);
    sync(() => d.button(movieEn['movie.actions']).click());
    await settle();
    expect(document.querySelector(`.${overlayStyles['sheet'] ?? 'none'}`)).toBeNull();
    sync(() => d.button(movieEn['movie.continue.remove']).click());
    await settle();
    expect(toast()).toBe(movieEn['movie.continue.failed']);
    expect(library.service.resumeAt(FILM)).toBe(2530);
    expect(has(d, RESUME)).toBe(true);
  });
});

describe('opened by its path alone (a reload, Home’s Continue watching)', () => {
  it('Play until the library has read its records, then Resume; OK resumes there', async () => {
    const library = testLibrary({ progress: [AT_41], hold: true });
    const catalogue = detailCatalogue();
    catalogue.movieDetail.mockResolvedValue(cached(detail('42', { summary: chosenFilm('42') })));
    const d = await startDetail({ uiMode: 'tv', catalogue, library: library.service });
    await d.open('/movie/42');
    expect(has(d, movieEn['movie.play'])).toBe(true);
    await library.release();
    expect(has(d, RESUME)).toBe(true);
    expect(d.focused()).toBe('play');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(lastPlay(d)?.startAtSec).toBe(2530);
  });
});

describe('the phone layout (05 §4.8 phone, §5.8)', () => {
  it('a narrow desktop window: Up to ‹ Back, Right to ⋯; Remove brings the focus to Play', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const { d, library } = await filmPage([AT_41], { uiMode: 'desktop' });
    expect(d.focused()).toBe('play');
    d.press('up');
    expect(d.focused()).toBe('back');
    d.press('right');
    expect(d.focused()).toBe('options');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(document.querySelector(`.${overlayStyles['sheet'] ?? 'none'}`)).toBeNull();
    expect(d.focused()).toBe('movie-more.remove');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(library.service.resumeAt(FILM)).toBeUndefined();
    expect(has(d, movieEn['movie.actions'])).toBe(false);
    expect(d.focused()).toBe('play');
    // Down from ‹ Back still reaches the actions.
    d.press('up');
    expect(d.focused()).toBe('back');
    d.press('down');
    expect(d.focused()).toBe('play');
  });

  it('Resume spans the page, Favourite and Start over under it, ⋯ on ‹ Back’s line; the Sheet', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const { d, library } = await filmPage([AT_41], { uiMode: 'touch' });
    const resume = d.button(RESUME);
    expect(resume.classList.contains(styles['actionWide'] ?? 'none')).toBe(true);
    const favourite = resume.nextElementSibling;
    expect(favourite?.textContent?.trim()).toBe(movieEn['movie.favourite']);
    expect(favourite?.nextElementSibling).toBe(d.button(movieEn['movie.startover']));
    expect(favourite?.nextElementSibling?.nextElementSibling).toBeNull();
    // 05 §4.8 phone: "‹ Back … ⋯", the row under Resume having no room for a third button.
    expect(d.button(movieEn['movie.back']).nextElementSibling).toBe(
      d.button(movieEn['movie.actions']),
    );
    expect(progressLine(d)).toBe(LINE);
    sync(() => d.button(movieEn['movie.actions']).click());
    await settle();
    expect(document.querySelector(`.${overlayStyles['sheet'] ?? 'none'}`)).not.toBeNull();
    expect(menuItems()).toEqual([movieEn['movie.continue.remove']]);
    sync(() => d.button(movieEn['movie.continue.remove']).click());
    await settle();
    expect(document.querySelector(`.${overlayStyles['sheet'] ?? 'none'}`)).toBeNull();
    expect(library.service.resumeAt(FILM)).toBeUndefined();
    expect(has(d, movieEn['movie.play'])).toBe(true);
  });
});

describe('French', () => {
  it('Reprendre à 42:10, Recommencer, the line and the menu', async () => {
    const { d } = await filmPage([AT_41], { locale: 'fr-FR' });
    expect(has(d, 'Reprendre à 42:10')).toBe(true);
    expect(has(d, movieFr['movie.startover'])).toBe(true);
    expect(has(d, movieFr['movie.actions'])).toBe(true);
    expect(progressLine(d)).toBe('42 min sur 1 h 42 min');
    d.press('right');
    d.press('right');
    d.press('right');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(menuItems()).toEqual([movieFr['movie.continue.remove']]);
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(toast()).toBe(movieFr['movie.continue.removed']);
  });
});
