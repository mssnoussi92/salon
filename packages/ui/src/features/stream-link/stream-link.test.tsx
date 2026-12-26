// "Copy stream link" (US-45a; PRD US-45 AC3–AC5, SEC-04; 05 §4.8, §4.16) from the film page, in the
// real shell, focus engine and page, over US-43's RouteSelector for desktop Chromium and a stand-in
// controller whose `openExternally` lets the stream go, then answers with a placeholder link: the
// warning first (Continue, Cancel, Back, "Don't show this again"), then the link read-only in a
// field, Select all selecting it all with the focus in it, the link asked for at each open and on
// Try again, nothing of it left after Close; ⋯ More on the desktop only; AVI's row led by Copy
// stream link; keys, the mouse and a finger; French. Placeholder URLs only (provider.example).
import { itemKeyOf } from '@salon/core/domain';
import type { ExternalOutcome, PlaybackSource } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { testLibrary } from '../browse/test-support.tsx';
import { movieEn } from '../movie-detail/messages.en.ts';
import { movieFr } from '../movie-detail/messages.fr.ts';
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
} from '../movie-detail/test-support.tsx';
import { headerEn } from '../../shell/header/messages.en.ts';
import { streamLinkEn } from './messages.en.ts';
import { streamLinkFr } from './messages.fr.ts';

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
const COPY = streamLinkEn['link.copy'];

/** The link as the worker builds it: a placeholder host and account, never a real one. */
const source = (container: string): PlaybackSource => ({
  url: `http://provider.example:8080/movie/USER/PASS/42.${container}`,
  mode: 'vod',
  container,
});

const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const field = (): HTMLTextAreaElement | null => document.querySelector('textarea');
const has = (text: string): boolean =>
  [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === text);
/** The page's buttons, in order, by their words or accessible names. */
const row = (d: Detail): string[] =>
  [...d.host.querySelectorAll('button')].map(
    (b) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '',
  );

/**
 * The film page on desktop Chromium, where the device offers `copy-link`. `answer` is what the
 * controller's `openExternally` gives after it let the stream go (PLY-13).
 */
async function linkPage(
  container: string,
  options: {
    readonly uiMode?: 'tv' | 'desktop' | 'touch';
    readonly locale?: 'fr-FR';
    readonly offered?: boolean;
    readonly answer?: () => Promise<ExternalOutcome>;
  } = {},
): Promise<Detail> {
  const catalogue = detailCatalogue();
  catalogue.movieDetail.mockResolvedValue(cached(detail('42')));
  const d = await startDetail({
    uiMode: options.uiMode ?? 'desktop',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    catalogue,
    playability: routeSelector(),
    // ☆ Favourite in the row (US-39).
    library: testLibrary().service,
  });
  if (options.offered !== false) d.playback.externalOptions.mockReturnValue(['copy-link']);
  const answer =
    options.answer ??
    (() => Promise.resolve<ExternalOutcome>({ result: 'show-link', source: source(container) }));
  d.playback.openExternally.mockImplementation(() => d.playback.stop('external').then(answer));
  await d.choose(chosenFilm('42', { container }));
  return d;
}

const onMore = (d: Detail): boolean => /(^|\/)options$/.test(d.focused() ?? '');

/** ⋯ More, then its Copy stream link: by the mouse, or by keys (Right to ⋯, OK, OK). */
async function copyFromMore(
  d: Detail,
  by: 'mouse' | 'keys' = 'mouse',
  more = movieEn['movie.actions'],
): Promise<void> {
  if (by === 'mouse') {
    sync(() => d.button(more).click());
    await settle();
    sync(() => d.button(COPY).click());
    await settle();
    return;
  }
  // The laptop's keys have the wall's prefix.
  for (let i = 0; i < 8 && !onMore(d); i += 1) d.press('right');
  expect(onMore(d)).toBe(true);
  d.press('ok');
  d.press('ok', 'up');
  await settle();
  // The sheet's first row is "About this film"; the next one is this one's.
  d.press('down');
  d.press('ok');
  d.press('ok', 'up');
  await settle();
}

/** Continue on the warning, by the mouse; the link dialog opens and asks for the link. */
async function proceed(d: Detail, again = false): Promise<void> {
  if (again) sync(() => d.button(streamLinkEn['link.warning.again']).click());
  sync(() => d.button(streamLinkEn['link.warning.continue']).click());
  await settle();
}

describe('the warning, the first time on the device (SEC-04; US-45 AC4; 05 §4.16)', () => {
  it('says what the link holds; Continue focused; Continue shows the link, asked for now', async () => {
    const d = await linkPage('mp4');
    await copyFromMore(d);
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('link-warning-title');
    expect(document.getElementById('link-warning-title')?.textContent).toBe(
      streamLinkEn['link.warning.title'],
    );
    expect(dialog()?.textContent).toContain(streamLinkEn['link.warning.sentence']);
    expect(d.focused()).toBe('link-warning.continue');
    const box = d.button(streamLinkEn['link.warning.again']);
    expect(box.getAttribute('role')).toBe('checkbox');
    expect(box.getAttribute('aria-checked')).toBe('false');
    // Nothing asked for before Continue: no link, no stop.
    expect(d.playback.openExternally).not.toHaveBeenCalled();
    expect(document.body.innerHTML).not.toContain('provider.example');
    await proceed(d);
    expect(d.playback.openExternally).toHaveBeenCalledExactlyOnceWith('copy-link', {
      accountId: ACCOUNT.id,
      item: chosenFilm('42', { container: 'mp4' }),
      itemKey: FILM,
    });
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('stream-link-title');
    expect(field()?.value).toBe(source('mp4').url);
  });

  it('Cancel and Back close it: no link asked for, the focus back on ⋯; it comes again next time', async () => {
    const d = await linkPage('mp4', { uiMode: 'tv' });
    await copyFromMore(d, 'keys');
    expect(d.focused()).toBe('link-warning.continue');
    d.press('right');
    expect(d.focused()).toBe('link-warning.cancel');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(dialog()).toBeNull();
    expect(d.focused()).toBe('options');
    await copyFromMore(d, 'keys');
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('link-warning-title');
    d.press('back');
    await settle();
    expect(dialog()).toBeNull();
    expect(d.focused()).toBe('options');
    expect(d.playback.openExternally).not.toHaveBeenCalled();
  });

  it('ticked "Don’t show this again" (by keys): the next Copy stream link goes straight to the link', async () => {
    const d = await linkPage('mp4', { uiMode: 'tv' });
    await copyFromMore(d, 'keys');
    // Up from the actions reaches the check box; OK ticks it.
    d.press('up');
    expect(d.focused()).toBe('link-warning.again');
    d.press('ok');
    d.press('ok', 'up');
    expect(d.button(streamLinkEn['link.warning.again']).getAttribute('aria-checked')).toBe('true');
    d.press('down');
    expect(d.focused()).toBe('link-warning.continue');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(field()?.value).toBe(source('mp4').url);
    d.press('back');
    await settle();
    await copyFromMore(d);
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('stream-link-title');
    expect(d.playback.openExternally).toHaveBeenCalledTimes(2);
  });

  it('not ticked: the warning again the next time', async () => {
    const d = await linkPage('mp4');
    await copyFromMore(d);
    await proceed(d);
    sync(() => d.button(streamLinkEn['link.close']).click());
    await settle();
    await copyFromMore(d);
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('link-warning-title');
  });
});

describe('the link (US-45 AC3: a field to select, no Clipboard API)', () => {
  it('read-only, left to right; Select all selects it all with the focus in it; the words say Ctrl+C', async () => {
    const d = await linkPage('mp4');
    await copyFromMore(d);
    await proceed(d);
    const text = field();
    expect(text?.readOnly).toBe(true);
    expect(text?.getAttribute('dir')).toBe('ltr');
    expect(text?.getAttribute('aria-label')).toBe(streamLinkEn['link.title']);
    expect(dialog()?.textContent).toContain('Film 42');
    expect(dialog()?.textContent).toContain(streamLinkEn['link.how']);
    // AC5 until a Help page exists: another app doesn't move the resume point.
    expect(dialog()?.textContent).toContain(streamLinkEn['link.resume']);
    expect(d.focused()).toBe('stream-link.main');
    sync(() => d.button(streamLinkEn['link.select']).click());
    expect(document.activeElement).toBe(text);
    expect(text?.selectionStart).toBe(0);
    expect(text?.selectionEnd).toBe(source('mp4').url.length);
    expect(d.focused()).toBe('stream-link.field');
    expect(dialog()?.textContent).toContain(streamLinkEn['link.selected']);
  });

  it('by keys: OK on Select all, then Up/Down between the field and the actions; OK on the field selects again', async () => {
    const d = await linkPage('mp4', { uiMode: 'tv' });
    await copyFromMore(d);
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.focused()).toBe('stream-link.main');
    d.press('ok');
    d.press('ok', 'up');
    expect(d.focused()).toBe('stream-link.field');
    expect(document.activeElement).toBe(field());
    d.press('down');
    expect(d.focused()).toBe('stream-link.main');
    d.press('right');
    expect(d.focused()).toBe('stream-link.close');
    d.press('up');
    expect(d.focused()).toBe('stream-link.field');
    d.press('ok');
    expect(field()?.selectionEnd).toBe(source('mp4').url.length);
  });

  it('a click or a tap in the field selects it all', async () => {
    const d = await linkPage('mp4', { uiMode: 'touch' });
    await copyFromMore(d, 'mouse', headerEn['header.more']);
    await proceed(d);
    const text = field();
    sync(() => text?.click());
    expect(document.activeElement).toBe(text);
    expect(text?.selectionStart).toBe(0);
    expect(text?.selectionEnd).toBe(source('mp4').url.length);
  });

  it('a skeleton holds its place while the link comes; then the field', async () => {
    let give: (outcome: ExternalOutcome) => void = () => undefined;
    const d = await linkPage('mp4', {
      answer: () =>
        new Promise<ExternalOutcome>((resolve) => {
          give = resolve;
        }),
    });
    await copyFromMore(d);
    await proceed(d);
    expect(field()).toBeNull();
    expect(dialog()?.querySelector('[aria-busy="true"]')).not.toBeNull();
    // Select all waits: nothing to select yet.
    sync(() => d.button(streamLinkEn['link.select']).click());
    sync(() => give({ result: 'show-link', source: source('mp4') }));
    await settle();
    expect(field()?.value).toBe(source('mp4').url);
    expect(dialog()?.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('a link that couldn’t come: the reason and Try again, which asks again', async () => {
    let fail = true;
    const d = await linkPage('mp4', {
      answer: () =>
        Promise.resolve<ExternalOutcome>(
          fail ? { result: 'failed' } : { result: 'show-link', source: source('mp4') },
        ),
    });
    await copyFromMore(d);
    await proceed(d);
    expect(field()).toBeNull();
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
      streamLinkEn['link.failed'],
    );
    expect(d.focused()).toBe('stream-link.main');
    fail = false;
    sync(() => d.button(streamLinkEn['link.retry']).click());
    await settle();
    expect(d.playback.openExternally).toHaveBeenCalledTimes(2);
    expect(field()?.value).toBe(source('mp4').url);
  });

  it('Close: nothing of the link left in the page; the next open asks for it again', async () => {
    const d = await linkPage('mp4');
    await copyFromMore(d, 'keys');
    await proceed(d, true);
    // In the field's value only, never in an attribute.
    expect(field()?.value).toBe(source('mp4').url);
    expect(document.body.innerHTML).not.toContain('provider.example');
    sync(() => d.button(streamLinkEn['link.close']).click());
    await settle();
    expect(dialog()).toBeNull();
    expect(field()).toBeNull();
    expect(d.writes.join(' ')).not.toContain('provider.example');
    expect(onMore(d)).toBe(true);
    await copyFromMore(d, 'keys');
    expect(d.playback.openExternally).toHaveBeenCalledTimes(2);
  });

  it('PLY-13: the account’s stream is let go before the link is asked for', async () => {
    const d = await linkPage('mp4');
    await copyFromMore(d);
    await proceed(d);
    expect(d.playback.stop).toHaveBeenCalledWith('external');
  });
});

describe('where it shows (05 §4.8)', () => {
  it('desktop MP4: in ⋯ More', async () => {
    const d = await linkPage('mp4');
    sync(() => d.button(movieEn['movie.actions']).click());
    await settle();
    // The sheet's rows: About this film, then this one.
    const rows = [...(dialog()?.querySelectorAll('button') ?? [])].map((b) => b.textContent);
    expect(rows.indexOf(COPY)).toBeGreaterThan(rows.indexOf(movieEn['movie.about']));
  });

  it('a device that doesn’t offer it (the TVs, the iPhone): not in ⋯ More', async () => {
    const d = await linkPage('mp4', { offered: false });
    sync(() => d.button(movieEn['movie.actions']).click());
    await settle();
    expect(dialog()?.textContent).toContain(movieEn['movie.about']);
    expect(has(COPY)).toBe(false);
  });

  it('desktop AVI: Copy stream link leads the row, focused; Try here anyway after ☆ Favourite, still playing it', async () => {
    const d = await linkPage('avi', { uiMode: 'tv' });
    const names = row(d);
    const first = names.indexOf(COPY);
    const favourite = names.findIndex((name) => name.includes(movieEn['movie.favourite']));
    const tryHere = names.indexOf(movieEn['movie.try']);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(favourite);
    expect(favourite).toBeLessThan(tryHere);
    // Not in ⋯ More as well: there is no ⋯ at all without a resume point.
    expect(has(movieEn['movie.actions'])).toBe(false);
    expect(d.focused()).toBe('external');
    expect(d.button(COPY).getAttribute('aria-haspopup')).toBe('dialog');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('link-warning-title');
    d.press('back');
    await settle();
    expect(d.focused()).toBe('external');
    sync(() => d.button(movieEn['movie.try']).click());
    await settle();
    expect(d.writes[d.writes.length - 1]).toBe('#/play/movie/42');
  });
});

describe('in French', () => {
  it('the warning and the link dialog', async () => {
    const d = await linkPage('mp4', { locale: 'fr-FR' });
    sync(() => d.button(movieFr['movie.actions']).click());
    await settle();
    sync(() => d.button(streamLinkFr['link.copy']).click());
    await settle();
    expect(document.getElementById('link-warning-title')?.textContent).toBe(
      streamLinkFr['link.warning.title'],
    );
    expect(dialog()?.textContent).toContain(streamLinkFr['link.warning.sentence']);
    sync(() => d.button(streamLinkFr['link.warning.continue']).click());
    await settle();
    expect(dialog()?.textContent).toContain(streamLinkFr['link.how']);
    expect(has(streamLinkFr['link.select'])).toBe(true);
    expect(has(streamLinkFr['link.close'])).toBe(true);
  });
});
