// Resume and Start over for a series' episode (US-40 AC2–AC4; 05 §4.9, §5.4) in the real shell,
// focus engine, page and player route, over CORE-11b's real LibraryService and fixture progress
// records: the main button resumes the episode under way, ↺ Start over plays it from its start,
// ⋯ More's Remove from Continue watching takes every started episode out of the row; a series with
// none started has neither; the phone's Sheet; French. Placeholders only.
import { itemKeyOf, type Progress } from '@salon/core/domain';
import type { PlayContext } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { testLibrary } from '../browse/test-support.tsx';
import { headerEn } from '../../shell/header/messages.en.ts';
import { movieEn } from '../movie-detail/messages.en.ts';
import { movieFr } from '../movie-detail/messages.fr.ts';
import { showEn } from './messages.en.ts';
import {
  ACCOUNT,
  cached,
  chosenShow,
  episode,
  phone,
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
  [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')]
    .filter((each) => !(each.dataset['focusId'] ?? '').endsWith('.close'))
    .map((each) => each.textContent?.trim() ?? '');
const has = (s: Show, text: string): boolean =>
  [...s.host.querySelectorAll('button')].some(
    (b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text,
  );
const lastPlay = (s: Show): PlayContext | undefined =>
  s.playback.play.mock.calls[s.playback.play.mock.calls.length - 1]?.[0];

async function seriesPage(
  progress: readonly Progress[],
  options: { readonly uiMode?: 'desktop' | 'touch'; readonly locale?: 'fr-FR' } = {},
) {
  const library = testLibrary({ progress });
  const s = await startShow({
    uiMode: options.uiMode ?? 'desktop',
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
  it('Resume S2 E4 at 12:30, Favourite, More; From the start is in More', async () => {
    const { s } = await seriesPage(TWO_STARTED);
    expect(s.focused()).toBe('wall/main');
    expect(has(s, 'Resume S2 E4 at 12:30')).toBe(true);
    s.press('right');
    expect(s.focused()).toBe('wall/favourite');
    s.press('right');
    expect(s.focused()).toBe('wall/options');
    await s.ok();
    expect(menuItems()).toEqual([
      showEn['show.about.episode'],
      showEn['show.about'],
      movieEn['movie.fromstart'],
      movieEn['movie.continue.remove'],
    ]);
    s.press('down');
    s.press('down');
    await s.ok();
    expect(s.writes[s.writes.length - 1]).toBe(`#/play/episode/${episode(2, 4).id}`);
    expect(lastPlay(s)).toMatchObject({ itemKey: keyOf(2, 4), seriesId: '42' });
    expect(lastPlay(s)?.startAtSec).toBeUndefined();
    s.press('back');
    await settle();
    expect(s.focused()).toBe('wall/options');
  });

  it('OK on the main key resumes at the saved second', async () => {
    const { s } = await seriesPage(TWO_STARTED);
    await s.ok();
    expect(lastPlay(s)).toMatchObject({ itemKey: keyOf(2, 4), seriesId: '42', startAtSec: 750 });
  });

  it('nothing started, or only watched episodes: nothing to start again or to remove', async () => {
    const { s } = await seriesPage([played(1, 4, 2400, { watched: true })]);
    expect(has(s, 'Play S2 E1')).toBe(true);
    sync(() => s.button(movieEn['movie.actions']).click());
    await settle();
    expect(menuItems()).toEqual([showEn['show.about.episode'], showEn['show.about']]);
  });

  it('desktop: a click on From the start', async () => {
    const { s } = await seriesPage(TWO_STARTED, { uiMode: 'desktop' });
    sync(() => s.button(movieEn['movie.actions']).click());
    await settle();
    sync(() => s.button(movieEn['movie.fromstart']).click());
    await settle();
    expect(lastPlay(s)).toMatchObject({ itemKey: keyOf(2, 4) });
    expect(lastPlay(s)?.startAtSec).toBeUndefined();
  });
});

describe('⋯ More: Remove from Continue watching (AC4)', () => {
  it('every started episode leaves the row; Play S1 E1 comes back, the focus on More', async () => {
    const { s, library } = await seriesPage(TWO_STARTED);
    expect(library.service.continueWatching.get()).toHaveLength(2);
    s.press('right');
    s.press('right');
    await s.ok();
    expect(document.getElementById('show-more-title')?.textContent).toBe('Series 42');
    s.press('down');
    s.press('down');
    s.press('down');
    await s.ok();
    expect(toast()).toBe(movieEn['movie.continue.removed']);
    expect(library.service.continueWatching.get()).toEqual([]);
    expect(library.service.resumeAt(keyOf(2, 4))).toBeUndefined();
    expect(library.service.resumeAt(keyOf(1, 3))).toBeUndefined();
    expect(has(s, 'Play S1 E1')).toBe(true);
    expect(s.focused()).toBe('wall/options');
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
    expect(has(s, 'Resume S2 E4 at 12:30')).toBe(true);
  });

  it('the phone: ⋯ at the top opens the same sheet', async () => {
    phone();
    const { s, library } = await seriesPage(TWO_STARTED, { uiMode: 'touch' });
    sync(() => s.button(headerEn['header.more']).click());
    await settle();
    sync(() => s.button(movieEn['movie.continue.remove']).click());
    await settle();
    expect(library.service.continueWatching.get()).toEqual([]);
  });
});

describe('French', () => {
  it('Plus d’actions, the sheet', async () => {
    const { s } = await seriesPage(TWO_STARTED, { locale: 'fr-FR' });
    expect(has(s, movieFr['movie.actions'])).toBe(true);
    sync(() => s.button(movieFr['movie.actions']).click());
    await settle();
    expect(menuItems()).toContain(movieFr['movie.fromstart']);
    expect(menuItems()).toContain(movieFr['movie.continue.remove']);
  });
});
