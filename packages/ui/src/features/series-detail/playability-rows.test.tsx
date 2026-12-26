// The playability badge on episode rows (US-28 AC2–AC4; 05 §2.3, §4.9) in the real shell, focus
// engine, series page and player route, over US-43's real RouteSelector for desktop Chromium: each
// row's badge after its duration (an icon and words, inside the row, never a focus stop), none for
// an episode that plays; the row still plays it; a format failure learned while the page shows
// redraws the rows; the phone's brief badge ("AVI", the words for screen readers); French; keys.
// Placeholders only.
import type { PlaybackSource } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import badgeStyles from '../../components/badges.module.css';
import rowStyles from '../../components/rows.module.css';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { movieEn } from '../movie-detail/messages.en.ts';
import { movieFr } from '../movie-detail/messages.fr.ts';
import { routeSelector } from '../movie-detail/test-support.tsx';
import {
  cached,
  chosenShow,
  episode,
  settle,
  showCatalogue,
  showDetail,
  startShow,
  stopShows,
  sync,
  type Show,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopShows();
  vi.unstubAllGlobals();
  dom.restore();
});

/** Season 1: an AVI episode, an MKV one, an MP4 one with AC-3 sound. */
const EPISODES = [
  episode(1, 1, { container: 'avi' }),
  episode(1, 2, { container: 'mkv' }),
  episode(1, 3, { container: 'mp4', codecs: { video: 'h264', audio: 'ac3' } }),
];

/** The episode rows, in order. */
const rows = (s: Show): HTMLElement[] =>
  [
    ...s.host.querySelectorAll<HTMLElement>('[data-focus-id$="/episodes-1"] [data-focus-index]'),
  ].sort((a, b) => Number(a.dataset['focusIndex']) - Number(b.dataset['focusIndex']));
/** A row's badge, or null. */
const flag = (row: HTMLElement | undefined): HTMLElement | null =>
  row?.querySelector<HTMLElement>(`.${rowStyles['flag'] ?? 'none'}`) ?? null;

const source = (container: string): PlaybackSource => ({
  url: `http://provider.example:8080/series/USER/PASS/102.${container}`,
  mode: 'vod',
  container,
});

async function showPage(
  options: { readonly uiMode?: 'desktop' | 'touch'; readonly locale?: 'fr-FR' } = {},
) {
  const selector = routeSelector();
  const catalogue = showCatalogue();
  catalogue.seriesDetail.mockResolvedValue(cached(showDetail('42', EPISODES)));
  const s = await startShow({
    uiMode: options.uiMode ?? 'desktop',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    catalogue,
    playability: selector,
  });
  await s.choose(chosenShow('42'));
  return { s, selector };
}

describe('episode rows (desktop Chromium)', () => {
  it('each row’s badge after its duration; none for the MKV that plays', async () => {
    const { s } = await showPage();
    const [avi, mkv, ac3] = rows(s);
    expect(flag(avi)?.textContent).toBe(`AVI · ${movieEn['movie.badge.unsupported']}`);
    expect(flag(avi)?.previousElementSibling?.textContent).toMatch(/40\smin/);
    expect(flag(avi)?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(flag(avi)?.querySelector(`.${badgeStyles['warn'] ?? 'none'}`)).not.toBeNull();
    expect(flag(mkv)).toBeNull();
    expect(flag(ac3)?.textContent).toBe('Likely no sound: AC-3');
    // The badge is part of the row's name, one control (05 §7.3).
    expect(avi?.textContent).toContain(movieEn['movie.badge.unsupported']);
    expect(flag(avi)?.querySelector('button, [tabindex]')).toBeNull();
  });

  it('a row with a badge still plays its episode (AC4)', async () => {
    const { s } = await showPage();
    sync(() => rows(s)[0]?.click());
    await settle();
    expect(s.playback.last().item).toMatchObject({ id: episode(1, 1).id, container: 'avi' });
  });

  it('a format failure learned while the page shows marks the MKV rows', async () => {
    const { s, selector } = await showPage();
    expect(flag(rows(s)[1])).toBeNull();
    await selector.rememberFailure(source('mkv'), 'html5');
    await settle();
    expect(flag(rows(s)[1])?.textContent).toBe(`MKV · ${movieEn['movie.badge.failed']}`);
    await selector.forgetFailure(source('mkv'), 'html5');
    await settle();
    expect(flag(rows(s)[1])).toBeNull();
  });

  it('French', async () => {
    const { s } = await showPage({ locale: 'fr-FR' });
    expect(flag(rows(s)[0])?.textContent).toBe(`AVI · ${movieFr['movie.badge.unsupported']}`);
    expect(flag(rows(s)[2])?.textContent).toBe('Son probablement absent : AC-3');
  });
});

describe('with the keys', () => {
  it('the rows carry their badge; the focus moves over rows, OK plays the AVI one', async () => {
    const { s } = await showPage({ uiMode: 'desktop' });
    s.press('down');
    expect(s.focused()).toBe('episodes-1');
    expect(s.index()).toBe(0);
    expect(flag(rows(s)[0])?.textContent).toContain('AVI');
    await s.ok();
    expect(s.playback.last().item.id).toBe(episode(1, 1).id);
  });
});

describe('the phone (05 §4.9 compact)', () => {
  it('brief: the icon and the format show, the words stay for screen readers', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const { s } = await showPage({ uiMode: 'touch' });
    const badge = flag(rows(s)[0]);
    expect(badge?.textContent).toBe(`AVI ${movieEn['movie.badge.unsupported']}`);
    const hidden = badge?.querySelector(`.${UTILITY_CLASSES.visuallyHidden}`);
    expect(hidden?.textContent).toBe(movieEn['movie.badge.unsupported']);
    // AC-3: the codec shows.
    const ac3 = flag(rows(s)[2]);
    expect(ac3?.textContent).toBe('AC-3 Likely no sound: AC-3');
  });
});
