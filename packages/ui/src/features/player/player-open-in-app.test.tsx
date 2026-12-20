// The player's ⋯ More and the failure panel's "Open in another app" (US-45d; 05 §4.11.1 "⋯ More
// (Open in another app, Copy link, where offered)", §4.11.4, §4.14.2), in the real shell, focus
// engine and kit over the stand-in controller: ⋯ ends a film's button row and a live channel's
// row (TV, desktop) and the phone's top bar, only where the device offers something; its entry
// shows the warning, then hands the item over, the stream let go first (PLY-13), "Playback
// stopped" under the dialog and the panel focused once it has gone; Copy stream link on the
// desktop; the failure panel's button. Placeholder URLs only.
import { appError } from '@salon/core/domain';
import type {
  ExternalKind,
  ExternalOutcome,
  PlaybackSource,
  PlaybackTracks,
} from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { wordsFor } from '../errors/test-support.ts';
import { streamLinkEn } from '../stream-link/messages.en.ts';
import { streamLinkFr } from '../stream-link/messages.fr.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import { CHANNEL, FILM, settle, startPlayer, stopPlayers, type Player } from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const MORE = playerEn['player.more'];
const APP = streamLinkEn['link.app'];
const UNSUPPORTED = appError('FORMAT_UNSUPPORTED', 'play');

const source: PlaybackSource = {
  url: 'http://provider.example:8080/movie/USER/PASS/92002.avi',
  mode: 'vod',
  container: 'avi',
};

/** Two sounds and one subtitle track: the Audio and Subtitles menus (US-44 AC1, AC2). */
const TRACKS: PlaybackTracks = {
  audio: [
    { id: 'audio-0', kind: 'audio', lang: 'fr', label: 'Français', isDefault: true },
    { id: 'audio-1', kind: 'audio', lang: 'ar', label: 'العربية', isDefault: false },
  ],
  text: [{ id: 'text-0', kind: 'text', lang: 'ar' }],
  audioId: 'audio-0',
  textId: null,
  audioBy: 'auto',
  textBy: 'auto',
};

const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const menuItems = (): string[] =>
  [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent ?? '');
const button = (text: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text,
  );
  if (found === undefined) throw new Error(`no "${text}" button`);
  return found;
};
const more = (p: Player): HTMLButtonElement | null =>
  p.host.querySelector<HTMLButtonElement>(`button[aria-label="${MORE}"]`);

/**
 * `item` plays here on a device that offers `external` for it; `answer` is what the controller's
 * `openExternally` gives once it let the stream go.
 */
async function playing(
  options: {
    readonly uiMode?: 'tv' | 'desktop' | 'touch';
    readonly locale?: 'fr-FR';
    readonly item?: typeof FILM;
    readonly external?: readonly ExternalKind[];
    readonly answer?: () => Promise<ExternalOutcome>;
  } = {},
): Promise<Player> {
  const p = await startPlayer({
    uiMode: options.uiMode ?? 'touch',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
  });
  p.playback.externalOptions.mockReturnValue(options.external ?? ['android-intent']);
  const answer = options.answer ?? (() => Promise.resolve<ExternalOutcome>({ result: 'unknown' }));
  p.playback.openExternally.mockImplementation(() => p.playback.stop('external').then(answer));
  await p.open(options.item ?? FILM);
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
  });
  return p;
}

/** Continue on the warning, by the mouse or a finger. */
async function proceed(p: Player): Promise<void> {
  p.act(() => button(streamLinkEn['link.warning.continue']).click());
  await settle();
}

describe('⋯ More on the phone (05 §4.11.4)', () => {
  it('in the top bar; the Sheet holds Open in another app; the warning, then the other app; Playback stopped once it has gone', async () => {
    const p = await playing();
    const trigger = more(p);
    expect(trigger?.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(trigger?.closest('[class*="top"]')).not.toBeNull();
    p.act(() => trigger?.click());
    await settle();
    expect(menuItems()).toEqual([APP]);
    expect(more(p)?.getAttribute('aria-expanded')).toBe('true');
    p.act(() => button(APP).click());
    await settle();
    expect(document.getElementById('link-warning-title')).not.toBeNull();
    // Nothing asked for, nothing let go, before Continue.
    expect(p.playback.openExternally).not.toHaveBeenCalled();
    expect(p.playback.stop).not.toHaveBeenCalled();
    await proceed(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('android-intent');
    expect(p.playback.stop).toHaveBeenCalledWith('external');
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('open-app-title');
    expect(dialog()?.textContent).toContain('Film 92002');
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe(
      streamLinkEn['link.app.hint'],
    );
    // The stream stopped under the dialog: "Playback stopped" with Play again.
    expect(p.text()).toContain(playerEn['player.stopped']);
    p.act(() => button(streamLinkEn['link.close']).click());
    await settle();
    expect(dialog()).toBeNull();
    expect(p.focused()).toBe('again');
    expect(p.text()).not.toContain('provider.example');
  });

  it('nothing offered (the iPhone, the LG): no ⋯ in the top bar', async () => {
    const p = await playing({ external: [] });
    expect(more(p)).toBeNull();
  });
});

describe('⋯ More on TV and the desktop (05 §4.11.1)', () => {
  it('TV: at the end of the film’s button row; OK opens the menu, Back closes it; the other app came to the front, the panel takes the focus', async () => {
    let give: (outcome: ExternalOutcome) => void = () => undefined;
    const p = await playing({
      uiMode: 'tv',
      answer: () =>
        new Promise<ExternalOutcome>((resolve) => {
          give = resolve;
        }),
    });
    expect(p.focused()).toBe('seek');
    p.press('down');
    for (let i = 0; i < 8 && p.focused() !== 'more'; i++) p.press('right');
    expect(p.focused()).toBe('more');
    p.press('ok');
    await settle();
    expect(p.focused()).toBe('player-more.app');
    p.press('back');
    await settle();
    expect(menuItems()).toEqual([]);
    expect(p.focused()).toBe('more');
    expect(p.playback.stop).not.toHaveBeenCalled();
    p.press('ok');
    await settle();
    p.press('ok');
    p.press('ok', 'up');
    await settle();
    expect(document.getElementById('link-warning-title')).not.toBeNull();
    p.press('ok');
    p.press('ok', 'up');
    await settle();
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('android-intent');
    expect(dialog()?.querySelector('[aria-busy="true"]')).not.toBeNull();
    p.act(() => give({ result: 'opened' }));
    await settle();
    expect(dialog()).toBeNull();
    expect(p.text()).toContain(playerEn['player.stopped']);
    expect(p.focused()).toBe('again');
  });

  it('a live channel: Right on the picture reaches ⋯ in the bottom row; Back gives the picture back', async () => {
    const p = await playing({ uiMode: 'tv', item: CHANNEL });
    expect(p.focused()).toBe('picture');
    p.press('right');
    expect(p.focused()).toBe('more');
    p.press('ok');
    await settle();
    expect(menuItems()).toEqual([APP]);
    p.press('back');
    await settle();
    expect(p.focused()).toBe('more');
    p.press('back');
    expect(p.focused()).toBe('picture');
  });

  it.each([
    ['tv', 'android-intent'],
    ['desktop', 'copy-link'],
  ] as const)(
    '%s: a live channel whose tracks come after ⋯: ⋯ stays at the end of the row, after Audio and Subtitles',
    async (uiMode, kind) => {
      const p = await playing({ uiMode, item: CHANNEL, external: [kind] });
      // The engine reports the tracks once the stream plays: the menus register after ⋯.
      p.act(() => p.playback.tracks.set(TRACKS));
      p.press('right');
      expect(p.focused()).toBe('audio');
      p.press('right');
      expect(p.focused()).toBe('subtitles');
      p.press('right');
      expect(p.focused()).toBe('more');
      p.press('right');
      expect(p.focused()).toBe('more');
      p.press('left');
      expect(p.focused()).toBe('subtitles');
      p.press('left');
      expect(p.focused()).toBe('audio');
    },
  );

  it('a film whose Audio menu comes after ⋯: Right walks the row in the order drawn, ⋯ last', async () => {
    const p = await playing({ uiMode: 'tv' });
    p.act(() => p.playback.tracks.set(TRACKS));
    p.press('down');
    expect(p.focused()).toBe('toggle');
    const walked: (string | undefined)[] = [];
    for (let i = 0; i < 5; i++) {
      p.press('right');
      walked.push(p.focused());
    }
    expect(walked).toEqual(['forward10', 'audio', 'subtitles', 'more', 'more']);
    p.press('left');
    expect(p.focused()).toBe('subtitles');
  });

  it('the desktop: ⋯ holds Copy stream link; the warning, then the link', async () => {
    const p = await playing({
      uiMode: 'desktop',
      external: ['copy-link'],
      answer: () => Promise.resolve<ExternalOutcome>({ result: 'show-link', source }),
    });
    p.act(() => more(p)?.click());
    await settle();
    expect(menuItems()).toEqual([streamLinkEn['link.copy']]);
    p.act(() => button(streamLinkEn['link.copy']).click());
    await settle();
    await proceed(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('copy-link');
    expect(document.querySelector('textarea')?.value).toBe(source.url);
  });

  it.each(['tv', 'desktop'] as const)('%s: nothing offered, no ⋯', async (uiMode) => {
    const p = await playing({ uiMode, external: [] });
    expect(more(p)).toBeNull();
  });
});

describe('the failure panel (05 §4.14.2)', () => {
  it('Open in another app in Copy stream link’s place; a failure says so and the panel stays', async () => {
    const p = await startPlayer({ uiMode: 'touch' });
    const ctx = await p.open({ ...FILM, container: 'avi' });
    p.playback.openExternally.mockImplementation(() =>
      p.playback.stop('external').then((): ExternalOutcome => ({ result: 'failed' })),
    );
    p.act(() =>
      p.playback.state.set({ s: 'failed', ctx, error: UNSUPPORTED, external: ['android-intent'] }),
    );
    const title = wordsFor(UNSUPPORTED).title;
    expect(p.text()).toContain(title);
    expect(p.button(APP).textContent).toBe(APP);
    expect(() => p.button(streamLinkEn['link.copy'])).toThrow();
    p.act(() => p.button(APP).click());
    await settle();
    await proceed(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith(
      'android-intent',
      p.playback.last(),
    );
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
      streamLinkEn['link.app.failed'],
    );
    expect(p.text()).toContain(title);
    expect(p.text()).not.toContain(playerEn['player.stopped']);
  });
});

describe('in French', () => {
  it('⋯ is “Plus d’actions”; its entry “Ouvrir dans une autre app”', async () => {
    const p = await playing({ locale: 'fr-FR' });
    const trigger = p.host.querySelector<HTMLButtonElement>(
      `button[aria-label="${playerFr['player.more']}"]`,
    );
    p.act(() => trigger?.click());
    await settle();
    expect(menuItems()).toEqual([streamLinkFr['link.app']]);
  });
});
