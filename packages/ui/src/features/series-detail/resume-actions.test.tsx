// Resume and Start over for a series' episode (US-40 AC2–AC4; 05 §4.9, §5.4) in the real shell,
// focus engine, page and player route, over CORE-11b's real LibraryService and fixture progress
// records: the main button resumes the episode under way, ↺ Start over plays it from its start,
// ⋯ More's Remove from Continue watching takes every started episode out of the row; a series with
// none started has neither; the phone's Sheet; French. Placeholders only.
import { itemKeyOf, type Progress } from '@salon/core/domain';
import type { PlayContext } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import overlayStyles from '../../components/overlays.module.css';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { testLibrary } from '../browse/test-support.tsx';
import { movieEn } from '../movie-detail/messages.en.ts';
import { movieFr } from '../movie-detail/messages.fr.ts';
import { showEn } from './messages.en.ts';
import {
  ACCOUNT,
  cached,
  chosenShow,
  episode,
  season,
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

const keyOf = (s: number, n: number) => itemKeyOf(ACCOUNT.libraryKey, 'episode', episode(s, n).id);

/** An episode of Series 42 as PLY-01b saves it: `positionSec` of its 40 minutes. */
function played(
  s: number,
  n: number,
  positionSec: number,
  extra: Partial<Progress> = {},
): Progress {
  return {
    itemKey: keyOf(s, n),
    libraryKey: ACCOUNT.libraryKey,
    kind: 'episode',
    positionSec,
    durationSec: 2400,
    seriesId: '42',
    snapshot: { title: `Series 42 · S0${String(s)}E0${String(n)}`, seriesId: '42' },
    watched: false,
    updatedAt: 1,
    ...extra,
  };
}

/** Seasons 1 and 2 (4 and 10 episodes). */
function answering() {
  const catalogue = showCatalogue();
  catalogue.seriesDetail.mockResolvedValue(
    cached(showDetail('42', [...season(1, 4), ...season(2, 10)])),
  );
  return catalogue;
}

const toast = (): string | null | undefined =>
  document.querySelector('[role="status"]')?.textContent;
const menuItems = (): string[] =>
  [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent ?? '');
const has = (s: Show, text: string): boolean =>
  [...s.host.querySelectorAll('button')].some(
    (b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text,
  );
const lastPlay = (s: Show): PlayContext | undefined =>
  s.playback.play.mock.calls[s.playback.play.mock.calls.length - 1]?.[0];

async function seriesPage(
  progress: readonly Progress[],
  options: { readonly uiMode?: 'tv' | 'desktop' | 'touch'; readonly locale?: 'fr-FR' } = {},
) {
  const library = testLibrary({ progress });
  const s = await startShow({
    uiMode: options.uiMode ?? 'tv',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    catalogue: answering(),
    library: library.service,
  });
  await s.choose(chosenShow('42'));
  return { s, library };
}

/** S02E04 at 12:30 (the newest) and S01E03 at 5:00. */
const TWO_STARTED = [played(2, 4, 750, { updatedAt: 9 }), played(1, 3, 300, { updatedAt: 1 })];

describe('an episode under way (AC2, AC3)', () => {
  it('TV: Resume S02E04 at 12:30, Favourite, Start over, ⋯; Start over plays it from its start', async () => {
    const { s } = await seriesPage(TWO_STARTED);
    expect(s.focused()).toBe('main');
    expect(has(s, 'Resume S02E04 at 12:30')).toBe(true);
    s.press('right');
    expect(s.focused()).toBe('favourite');
    s.press('right');
    expect(s.focused()).toBe('startover');
    s.press('right');
    expect(s.focused()).toBe('options');
    s.press('left');
    await s.ok();
    const four = episode(2, 4);
    expect(s.writes[s.writes.length - 1]).toBe(`#/play/episode/${four.id}`);
    expect(lastPlay(s)).toMatchObject({ itemKey: keyOf(2, 4), seriesId: '42' });
    expect(lastPlay(s)?.startAtSec).toBeUndefined();
    s.press('back');
    await settle();
    expect(s.focused()).toBe('startover');
    // The main button still resumes at the saved second.
    s.press('left');
    s.press('left');
    await s.ok();
    expect(lastPlay(s)).toMatchObject({ itemKey: keyOf(2, 4), seriesId: '42', startAtSec: 750 });
  });

  it('nothing started, or only watched episodes: the main button alone, no Start over or ⋯', async () => {
    const { s } = await seriesPage([played(1, 4, 2400, { watched: true })]);
    expect(has(s, 'Play S02E01')).toBe(true);
    expect(has(s, movieEn['movie.startover'])).toBe(false);
    expect(has(s, movieEn['movie.actions'])).toBe(false);
  });

  it('desktop: a click on Start over', async () => {
    const { s } = await seriesPage(TWO_STARTED, { uiMode: 'desktop' });
    sync(() => s.button(movieEn['movie.startover']).click());
    await settle();
    expect(lastPlay(s)).toMatchObject({ itemKey: keyOf(2, 4) });
    expect(lastPlay(s)?.startAtSec).toBeUndefined();
  });
});

describe('⋯ More: Remove from Continue watching (AC4)', () => {
  it('TV: every started episode leaves the row; Play S01E01 comes back with the focus', async () => {
    const { s, library } = await seriesPage(TWO_STARTED);
    expect(library.service.continueWatching.get()).toHaveLength(2);
    s.press('right');
    s.press('right');
    s.press('right');
    await s.ok();
    expect(document.getElementById('show-more-title')?.textContent).toBe('Series 42');
    expect(menuItems()).toEqual([movieEn['movie.continue.remove']]);
    await s.ok();
    expect(toast()).toBe(movieEn['movie.continue.removed']);
    expect(library.service.continueWatching.get()).toEqual([]);
    expect(library.service.resumeAt(keyOf(2, 4))).toBeUndefined();
    expect(library.service.resumeAt(keyOf(1, 3))).toBeUndefined();
    expect(has(s, 'Play S01E01')).toBe(true);
    expect(has(s, movieEn['movie.startover'])).toBe(false);
    expect(has(s, movieEn['movie.actions'])).toBe(false);
    expect(s.focused()).toBe('main');
  });

  it('a removal that fails keeps them, and a toast says so', async () => {
    const { s, library } = await seriesPage(TWO_STARTED, { uiMode: 'desktop' });
    library.failWrites(true);
    sync(() => s.button(movieEn['movie.actions']).click());
    await settle();
    sync(() => s.button(movieEn['movie.continue.remove']).click());
    await settle();
    expect(toast()).toBe(movieEn['movie.continue.failed']);
    expect(library.service.continueWatching.get()).toHaveLength(2);
    expect(has(s, 'Resume S02E04 at 12:30')).toBe(true);
  });

  it('the phone: ⋯ on ‹ Back’s line (05 §4.9 phone) opens the Sheet', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const { s, library } = await seriesPage(TWO_STARTED, { uiMode: 'touch' });
    expect(s.button(showEn['show.back']).nextElementSibling).toBe(
      s.button(movieEn['movie.actions']),
    );
    expect(s.button(movieEn['movie.startover']).nextElementSibling).toBeNull();
    sync(() => s.button(movieEn['movie.actions']).click());
    await settle();
    expect(document.querySelector(`.${overlayStyles['sheet'] ?? 'none'}`)).not.toBeNull();
    sync(() => s.button(movieEn['movie.continue.remove']).click());
    await settle();
    expect(library.service.continueWatching.get()).toEqual([]);
  });
});

describe('French', () => {
  it('Recommencer, Plus d’actions, the menu', async () => {
    const { s } = await seriesPage(TWO_STARTED, { locale: 'fr-FR' });
    expect(has(s, movieFr['movie.startover'])).toBe(true);
    expect(has(s, movieFr['movie.actions'])).toBe(true);
    sync(() => s.button(movieFr['movie.actions']).click());
    await settle();
    expect(menuItems()).toEqual([movieFr['movie.continue.remove']]);
  });
});
