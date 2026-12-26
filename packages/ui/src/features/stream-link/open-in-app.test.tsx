// "Open in another app" (US-45d; PRD US-45 AC1, AC2, AC4, AC5, SEC-04; 05 §4.8, §4.16) from the
// film page on an Android phone or tablet, in the real shell, focus engine and page, over US-43's
// RouteSelector for the `android-browser` family and a stand-in controller whose `openExternally`
// lets the stream go, then answers as the platform would (`opened`, `unknown`, `failed`): AVI's
// row led by Open in another app, MP4's in ⋯ More; the warning Copy stream link shows, once; the
// other app asked for at Continue and at each Try again; the hint after the platform's wait; the
// dialog gone when the other app came to the front; keys, the mouse and a finger; French. The
// stream's address never reaches the page.
import { itemKeyOf } from '@salon/core/domain';
import type { ExternalOutcome } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { testLibrary } from '../browse/test-support.tsx';
import { movieEn } from '../movie-detail/messages.en.ts';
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
import { headerFr } from '../../shell/header/messages.fr.ts';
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
const APP = streamLinkEn['link.app'];

const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const has = (text: string): boolean =>
  [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === text);
const row = (d: Detail): string[] =>
  [...d.host.querySelectorAll('button')].map(
    (b) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '',
  );
const statusText = (): string | null | undefined =>
  dialog()?.querySelector('[role="status"]')?.textContent;

/**
 * The film page on an Android phone or tablet, where the device offers `android-intent`. `answer`
 * is what the controller's `openExternally` gives after it let the stream go (PLY-13).
 */
async function appPage(
  container: string,
  options: {
    readonly uiMode?: 'tv' | 'desktop' | 'touch';
    readonly locale?: 'fr-FR';
    readonly answer?: () => Promise<ExternalOutcome>;
  } = {},
): Promise<Detail> {
  const catalogue = detailCatalogue();
  catalogue.movieDetail.mockResolvedValue(cached(detail('42')));
  const d = await startDetail({
    uiMode: options.uiMode ?? 'touch',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    catalogue,
    playability: routeSelector('android-browser'),
    library: testLibrary().service,
  });
  d.playback.externalOptions.mockReturnValue(['android-intent']);
  const answer = options.answer ?? (() => Promise.resolve<ExternalOutcome>({ result: 'unknown' }));
  d.playback.openExternally.mockImplementation(() => d.playback.stop('external').then(answer));
  await d.choose(chosenFilm('42', { container }));
  return d;
}

/** The title line's ⋯ on touch, then its Open in another app; `more` is the TV's last key. */
async function fromMore(d: Detail, more = headerEn['header.more'], app = APP): Promise<void> {
  sync(() => d.button(more).click());
  await settle();
  sync(() => d.button(app).click());
  await settle();
}

/** Continue on the warning (ticking "Don't show this again" first when asked). */
async function proceed(d: Detail, again = false): Promise<void> {
  if (again) sync(() => d.button(streamLinkEn['link.warning.again']).click());
  sync(() => d.button(streamLinkEn['link.warning.continue']).click());
  await settle();
}

describe('where it shows on an Android phone or tablet (05 §4.8)', () => {
  it('AVI: Open in another app leads the row, focused; Try here anyway after ☆ Favourite', async () => {
    const d = await appPage('avi', { uiMode: 'tv' });
    const names = row(d);
    const first = names.indexOf(APP);
    const favourite = names.findIndex((name) => name.includes(movieEn['movie.favourite']));
    const tryHere = names.indexOf(movieEn['movie.try']);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(favourite);
    expect(favourite).toBeLessThan(tryHere);
    expect(d.focused()).toBe('external');
    expect(d.button(APP).getAttribute('aria-haspopup')).toBe('dialog');
    // The badge says where it plays (US-28 AC1).
    expect(d.host.textContent).toContain(movieEn['movie.badge.app']);
    // Not in ⋯ More as well: no ⋯ at all without a resume point.
    expect(has(movieEn['movie.actions'])).toBe(false);
  });

  it('MP4: Play first; ⋯ holds Open in another app', async () => {
    const d = await appPage('mp4');
    expect(row(d).some((name) => name.startsWith(movieEn['movie.play']))).toBe(true);
    expect(has(APP)).toBe(false);
    sync(() => d.button(headerEn['header.more']).click());
    await settle();
    // The sheet's rows: About this film, then this one.
    const rows = [...(dialog()?.querySelectorAll('button') ?? [])].map((b) => b.textContent);
    expect(rows.indexOf(APP)).toBeGreaterThan(rows.indexOf(movieEn['movie.about']));
    expect(has(streamLinkEn['link.copy'])).toBe(false);
  });
});

describe('the warning, then the other app (SEC-04; US-45 AC1, AC4)', () => {
  it('the warning first; Continue hands the film over at once and says it is opening it', async () => {
    let give: (outcome: ExternalOutcome) => void = () => undefined;
    const d = await appPage('mp4', {
      answer: () =>
        new Promise<ExternalOutcome>((resolve) => {
          give = resolve;
        }),
    });
    await fromMore(d);
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('link-warning-title');
    expect(dialog()?.textContent).toContain(streamLinkEn['link.warning.sentence']);
    expect(d.playback.openExternally).not.toHaveBeenCalled();
    await proceed(d);
    expect(d.playback.openExternally).toHaveBeenCalledExactlyOnceWith('android-intent', {
      accountId: ACCOUNT.id,
      item: chosenFilm('42', { container: 'mp4' }),
      itemKey: FILM,
    });
    // PLY-13: the account's stream went first.
    expect(d.playback.stop).toHaveBeenCalledWith('external');
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('open-app-title');
    expect(document.getElementById('open-app-title')?.textContent).toBe(APP);
    expect(dialog()?.textContent).toContain('Film 42');
    expect(statusText()).toBe(streamLinkEn['link.app.opening']);
    expect(dialog()?.querySelector('[aria-busy="true"]')).not.toBeNull();
    // AC5: another app doesn't move the resume point.
    expect(dialog()?.textContent).toContain(streamLinkEn['link.resume']);
    // The focus on Close, the safe action; Try again waits while it opens.
    expect(d.focused()).toBe('open-app.close');
    sync(() => d.button(streamLinkEn['link.retry']).click());
    await settle();
    expect(d.playback.openExternally).toHaveBeenCalledOnce();
    sync(() => give({ result: 'unknown' }));
    await settle();
    expect(statusText()).toBe(streamLinkEn['link.app.hint']);
    expect(dialog()?.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('nothing seen (unknown): the hint, then Try again asks again, from that press', async () => {
    const d = await appPage('mp4');
    await fromMore(d);
    await proceed(d);
    expect(statusText()).toBe(streamLinkEn['link.app.hint']);
    expect(has(streamLinkEn['link.retry'])).toBe(true);
    sync(() => d.button(streamLinkEn['link.retry']).click());
    await settle();
    expect(d.playback.openExternally).toHaveBeenCalledTimes(2);
    expect(statusText()).toBe(streamLinkEn['link.app.hint']);
  });

  it('the other app came to the front (opened): the dialog goes by itself, the focus back on ⋯', async () => {
    let give: (outcome: ExternalOutcome) => void = () => undefined;
    const d = await appPage('mp4', {
      uiMode: 'tv',
      answer: () =>
        new Promise<ExternalOutcome>((resolve) => {
          give = resolve;
        }),
    });
    while (d.focused() !== 'options') d.press('right');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    // The sheet's first row is "About this film"; the next one is this one's.
    d.press('down');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    await proceed(d);
    expect(statusText()).toBe(streamLinkEn['link.app.opening']);
    sync(() => give({ result: 'opened' }));
    await settle();
    expect(dialog()).toBeNull();
    expect(d.focused()).toBe('options');
  });

  it('the platform couldn’t (failed): the reason in an alert, Try again focusable', async () => {
    let fail = true;
    const d = await appPage('mp4', {
      uiMode: 'tv',
      answer: () => Promise.resolve<ExternalOutcome>({ result: fail ? 'failed' : 'opened' }),
    });
    await fromMore(d, movieEn['movie.actions']);
    await proceed(d);
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
      streamLinkEn['link.app.failed'],
    );
    d.press('left');
    expect(d.focused()).toBe('open-app.retry');
    fail = false;
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(dialog()).toBeNull();
  });

  it('a controller that throws reads as failed', async () => {
    const d = await appPage('mp4', { answer: () => Promise.reject(new Error('gone')) });
    await fromMore(d);
    await proceed(d);
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
      streamLinkEn['link.app.failed'],
    );
  });

  it('ticked "Don’t show this again": the next time goes straight to the other app', async () => {
    const d = await appPage('mp4');
    await fromMore(d);
    await proceed(d, true);
    sync(() => d.button(streamLinkEn['link.close']).click());
    await settle();
    expect(dialog()).toBeNull();
    await fromMore(d);
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('open-app-title');
    expect(d.playback.openExternally).toHaveBeenCalledTimes(2);
  });

  it('Cancel on the warning: nothing handed over; the warning again next time', async () => {
    const d = await appPage('mp4');
    await fromMore(d);
    sync(() => d.button(streamLinkEn['link.warning.cancel']).click());
    await settle();
    expect(dialog()).toBeNull();
    expect(d.playback.openExternally).not.toHaveBeenCalled();
    await fromMore(d);
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('link-warning-title');
  });

  it('by keys on the AVI row: OK on Open in another app, OK on Continue; Back closes, the focus back on it', async () => {
    const d = await appPage('avi', { uiMode: 'tv' });
    expect(d.focused()).toBe('external');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.focused()).toBe('link-warning.continue');
    d.press('ok');
    d.press('ok', 'up');
    await settle();
    expect(d.playback.openExternally).toHaveBeenCalledOnce();
    expect(statusText()).toBe(streamLinkEn['link.app.hint']);
    d.press('back');
    await settle();
    expect(dialog()).toBeNull();
    expect(d.focused()).toBe('external');
  });

  it('the stream’s address is never in the page (the platform hands it to the browser alone)', async () => {
    const d = await appPage('avi');
    sync(() => d.button(APP).click());
    await settle();
    await proceed(d);
    expect(document.body.innerHTML).not.toContain('provider.example');
    expect(document.body.innerHTML).not.toContain('PASS');
    expect(d.writes.join(' ')).not.toContain('provider.example');
  });
});

describe('in French', () => {
  it('the action, the warning, the wait and the hint', async () => {
    const d = await appPage('mp4', { locale: 'fr-FR' });
    await fromMore(d, headerFr['header.more'], streamLinkFr['link.app']);
    expect(document.getElementById('link-warning-title')?.textContent).toBe(
      streamLinkFr['link.warning.title'],
    );
    sync(() => d.button(streamLinkFr['link.warning.continue']).click());
    await settle();
    expect(document.getElementById('open-app-title')?.textContent).toBe(streamLinkFr['link.app']);
    expect(statusText()).toBe(streamLinkFr['link.app.hint']);
    expect(dialog()?.textContent).toContain(streamLinkFr['link.resume']);
    expect(has(streamLinkFr['link.retry'])).toBe(true);
    expect(has(streamLinkFr['link.close'])).toBe(true);
  });
});
