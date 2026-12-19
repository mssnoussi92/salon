// The playability badge and "Try here anyway" on the film page (US-28 AC1–AC4; 05 §2.3, §4.8,
// §5.4) in the real shell, focus engine, page and player route, over US-43's real RouteSelector and
// the app's capability table for desktop Chromium: the badge at the end of the tags line, an icon
// and words, never a focus stop; "Try here anyway" first, focused and still playing the film; a
// codec badge once the details fill the codecs; a format failure learned while the player shows
// gives the badge after Back, and a play that works takes it away; French; touch. Placeholders only.
import { itemKeyOf, type Progress } from '@salon/core/domain';
import type { PlaybackSource } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import badgeStyles from '../../components/badges.module.css';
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
  routeSelector,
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
const TRY = movieEn['movie.try'];

/** The badge on the page: its words, or undefined when there is none. */
const badge = (d: Detail): HTMLElement | null =>
  d.host.querySelector(`.${styles['badge'] ?? 'none'}`);
const has = (d: Detail, text: string): boolean =>
  [...d.host.querySelectorAll('button')].some((b) => b.textContent?.trim() === text);

/** A source as the player resolves it: a placeholder URL the selector never keeps. */
const source = (container: string): PlaybackSource => ({
  url: `http://provider.example:8080/movie/USER/PASS/42.${container}`,
  mode: 'vod',
  container,
});

async function filmPage(
  container: string,
  options: {
    readonly uiMode?: 'tv' | 'desktop' | 'touch';
    readonly locale?: 'fr-FR';
    readonly codecs?: { readonly audio?: string };
    readonly progress?: readonly Progress[];
    readonly selector?: ReturnType<typeof routeSelector>;
  } = {},
) {
  const selector = options.selector ?? routeSelector();
  const catalogue = detailCatalogue();
  catalogue.movieDetail.mockResolvedValue(
    cached(
      detail('42', {
        tags: ['MULTI'],
        ...(options.codecs === undefined ? {} : { codecs: options.codecs }),
      }),
    ),
  );
  const d = await startDetail({
    uiMode: options.uiMode ?? 'tv',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    catalogue,
    playability: selector,
    ...(options.progress === undefined
      ? {}
      : { library: testLibrary({ progress: options.progress }).service }),
  });
  await d.choose(chosenFilm('42', { container }));
  return { d, selector };
}

describe('a film the table says won’t play here (AVI on desktop Chromium)', () => {
  it('TV: the badge after the tags, an icon and words; Try here anyway first, focused, and it plays', async () => {
    const { d } = await filmPage('avi');
    const shown = badge(d);
    expect(shown?.textContent).toBe(`AVI · ${movieEn['movie.badge.unsupported']}`);
    // Never colour alone: a shape and words (05 §2.3); never a focus stop (05 §4.18).
    expect(shown?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(shown?.querySelector(`.${badgeStyles['warn'] ?? 'none'}`)).not.toBeNull();
    expect(shown?.querySelector('button, [tabindex]')).toBeNull();
    // It ends the tags line, after MULTI.
    expect(shown?.parentElement?.textContent).toBe(
      `MULTIAVI · ${movieEn['movie.badge.unsupported']}`,
    );
    expect(d.focused()).toBe('play');
    expect(has(d, TRY)).toBe(true);
    expect(has(d, movieEn['movie.play'])).toBe(false);
    // AC4: never blocking. OK plays the film in the app, as Play does.
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/play/movie/42');
    expect(d.playback.play).toHaveBeenCalledWith({
      accountId: ACCOUNT.id,
      item: chosenFilm('42', { container: 'avi' }),
      itemKey: FILM,
    });
  });

  it('with a resume point: Try here anyway resumes there; Start over stays', async () => {
    const { d } = await filmPage('avi', {
      progress: [
        {
          itemKey: FILM,
          libraryKey: ACCOUNT.libraryKey,
          kind: 'movie',
          positionSec: 2530,
          durationSec: 6120,
          snapshot: { title: 'Film 42' },
          watched: false,
          updatedAt: 1,
        },
      ],
    });
    expect(d.focused()).toBe('play');
    expect(has(d, TRY)).toBe(true);
    expect(has(d, movieEn['movie.startover'])).toBe(true);
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.playback.play).toHaveBeenCalledWith(expect.objectContaining({ startAtSec: 2530 }));
  });

  it('French: « Essayer ici quand même » and the badge’s words', async () => {
    const { d } = await filmPage('avi', { locale: 'fr-FR' });
    expect(badge(d)?.textContent).toBe(`AVI · ${movieFr['movie.badge.unsupported']}`);
    expect(has(d, movieFr['movie.try'])).toBe(true);
  });

  it('a phone: the badge in the tags line, Try here anyway across the page; a tap plays', async () => {
    // A narrow window: the compact layout (05 §4.8 phone).
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const { d } = await filmPage('avi', { uiMode: 'touch' });
    expect(badge(d)?.textContent).toContain('AVI');
    const first = d.button(TRY);
    expect(first.classList.contains(styles['actionWide'] ?? 'none')).toBe(true);
    sync(() => first.click());
    await settle();
    expect(d.playback.play).toHaveBeenCalledTimes(1);
  });
});

describe('films that play', () => {
  it('MP4: no badge, Play', async () => {
    const { d } = await filmPage('mp4');
    expect(badge(d)).toBeNull();
    expect(has(d, movieEn['movie.play'])).toBe(true);
    expect(has(d, TRY)).toBe(false);
  });

  it('AC-3 sound, once the details fill the codecs (AC2): "Likely no sound: AC-3", Play stays', async () => {
    const { d } = await filmPage('mp4', { codecs: { audio: 'ac3' } });
    expect(badge(d)?.textContent).toBe('Likely no sound: AC-3');
    expect(has(d, movieEn['movie.play'])).toBe(true);
  });
});

describe('a format failure learned (AC3)', () => {
  it('fails in the player: after Back the badge and Try here anyway show; a play that works takes them away', async () => {
    const { d, selector } = await filmPage('mkv', { uiMode: 'desktop' });
    expect(badge(d)).toBeNull();
    sync(() => d.button(movieEn['movie.play']).click());
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/play/movie/42');
    // The controller remembers a format failure (US-43); the page is covered meanwhile.
    await selector.rememberFailure(source('mkv'), 'html5');
    d.press('back');
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/movie/42');
    expect(badge(d)?.textContent).toBe(`MKV · ${movieEn['movie.badge.failed']}`);
    expect(has(d, TRY)).toBe(true);
    // Try here anyway played it: the first frame forgets the failure, the page follows at once.
    await selector.forgetFailure(source('mkv'), 'html5');
    await settle();
    expect(badge(d)).toBeNull();
    expect(has(d, movieEn['movie.play'])).toBe(true);
  });

  it('a failure learned while the page shows (another film of the same container) redraws it', async () => {
    const { d, selector } = await filmPage('mkv');
    await selector.rememberFailure(source('mkv'), 'html5');
    await settle();
    expect(badge(d)?.textContent).toBe(`MKV · ${movieEn['movie.badge.failed']}`);
    expect(d.focused()).toBe('play');
  });
});
