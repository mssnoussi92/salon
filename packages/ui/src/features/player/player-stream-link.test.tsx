// "Copy stream link" from the player's failure panel (US-45a; 05 §4.14.2 "Format not supported":
// "Open in VLC / Open in another app / Copy link (per device) · Back"), in the real shell and focus
// engine over the stand-in controller: shown where the table offers another app and the device
// offers `copy-link`, first and focused; the warning, then the link asked for at the press, the
// failure kept by the controller (PLY-13, BUG-PLY-12) and its panel with it; Try here anyway
// (US-51b) and Back after it.
// Placeholder URLs only.
import { appError } from '@salon/core/domain';
import type { ExternalKind, PlaybackSource } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor, wordsFor } from '../errors/test-support.ts';
import { streamLinkEn } from '../stream-link/messages.en.ts';
import { streamLinkFr } from '../stream-link/messages.fr.ts';
import { playerEn } from './messages.en.ts';
import {
  FILM,
  handOver,
  HOME_TITLE,
  settle,
  startPlayer,
  stopPlayers,
  type Player,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const UNSUPPORTED = appError('FORMAT_UNSUPPORTED', 'play');
const COPY = streamLinkEn['link.copy'];

const source: PlaybackSource = {
  url: 'http://provider.example:8080/movie/USER/PASS/92002.mkv',
  mode: 'vod',
  container: 'mkv',
};

const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const field = (): HTMLTextAreaElement | null => document.querySelector('textarea');
const button = (text: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === text,
  );
  if (found === undefined) throw new Error(`no "${text}" button`);
  return found;
};

/** The film failed here with `code`; the device offers `external` (the route list's kinds). */
async function failedFilm(
  options: {
    readonly uiMode?: 'tv' | 'desktop' | 'touch';
    readonly locale?: 'fr-FR';
    readonly code?: 'FORMAT_UNSUPPORTED' | 'STREAM_FAILED';
    readonly external?: readonly ExternalKind[];
  } = {},
): Promise<Player> {
  const p = await startPlayer({
    uiMode: options.uiMode ?? 'desktop',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
  });
  const ctx = await p.open({ ...FILM, container: 'mkv' });
  p.playback.openExternally.mockImplementation((_kind, failed) =>
    handOver(p.playback, failed).then(() => ({ result: 'show-link' as const, source })),
  );
  p.act(() =>
    p.playback.state.set({
      s: 'failed',
      ctx,
      error: options.code === undefined ? UNSUPPORTED : appError(options.code, 'play'),
      external: options.external ?? ['copy-link'],
    }),
  );
  return p;
}

describe('the format panel on the desktop (05 §4.14.2)', () => {
  it('Copy stream link first and focused, on the TV too, which needs no Back; the warning, then the link; the panel stays', async () => {
    const p = await failedFilm({ uiMode: 'tv' });
    const title = wordsFor(UNSUPPORTED).title;
    expect(p.text()).toContain(title);
    expect(p.focused()).toBe('open-external');
    expect(p.button(COPY).textContent).toBe(COPY);
    expect(() => p.button(labelFor('back'))).toThrow();
    p.press('ok');
    p.press('ok', 'up');
    await settle();
    expect(document.getElementById('link-warning-title')?.textContent).toBe(
      streamLinkEn['link.warning.title'],
    );
    // Nothing asked for, nothing let go, before Continue.
    expect(p.playback.openExternally).not.toHaveBeenCalled();
    p.press('ok');
    p.press('ok', 'up');
    await settle();
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith(
      'copy-link',
      p.playback.last(),
    );
    // From its failure nothing is held in-app: the controller keeps the failure (BUG-PLY-12).
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(field()?.value).toBe(source.url);
    expect(dialog()?.textContent).toContain('Film 92002');
    // Never "Playback stopped": the format panel stays under the dialog.
    expect(p.text()).toContain(title);
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    p.press('back');
    await settle();
    expect(dialog()).toBeNull();
    expect(p.text()).toContain(title);
    expect(p.focused()).toBe('open-external');
    // Copy stream link again: asked for again, from the same item.
    p.press('ok');
    p.press('ok', 'up');
    await settle();
    p.press('ok');
    p.press('ok', 'up');
    await settle();
    expect(p.playback.openExternally).toHaveBeenCalledTimes(2);
    expect(p.playback.openExternally).toHaveBeenLastCalledWith('copy-link', p.playback.last());
    p.press('back');
    await settle();
    // Try here anyway (US-28 AC4, US-51b), then Back, which leaves the player.
    p.press('right');
    expect(p.focused()).toBe('retry');
    p.press('right');
    expect(p.focused()).toBe('back');
    p.press('ok');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
  });

  it('by the mouse: the link dialog’s Select all selects the link in its field', async () => {
    const p = await failedFilm();
    p.act(() => p.button(COPY).click());
    await settle();
    p.act(() => button(streamLinkEn['link.warning.continue']).click());
    await settle();
    p.act(() => button(streamLinkEn['link.select']).click());
    expect(document.activeElement).toBe(field());
    expect(field()?.selectionEnd).toBe(source.url.length);
  });

  it('a device without it (the TVs): Try here anyway, then Back', async () => {
    const p = await failedFilm({ uiMode: 'tv', external: [] });
    expect(() => p.button(COPY)).toThrow();
    expect(p.focused()).toBe('retry');
  });

  it('a stream that failed (not a format): no Copy stream link, as the error table says', async () => {
    const p = await failedFilm({ code: 'STREAM_FAILED' });
    expect(() => p.button(COPY)).toThrow();
    expect(p.focused()).toBe('retry');
  });

  it('the panel stays until something starts again, then the view follows the controller', async () => {
    const p = await failedFilm({ code: 'FORMAT_UNSUPPORTED' });
    p.act(() => p.button(COPY).click());
    await settle();
    p.act(() => button(streamLinkEn['link.warning.continue']).click());
    await settle();
    p.act(() => button(streamLinkEn['link.close']).click());
    await settle();
    expect(p.text()).toContain(wordsFor(UNSUPPORTED).title);
    // It plays again (as a new start would): the view follows the controller again.
    p.act(() => p.playback.playing());
    expect(p.text()).not.toContain(wordsFor(UNSUPPORTED).title);
  });

  it('in French', async () => {
    const p = await failedFilm({ locale: 'fr-FR' });
    expect(p.button(streamLinkFr['link.copy']).textContent).toBe(streamLinkFr['link.copy']);
  });
});
