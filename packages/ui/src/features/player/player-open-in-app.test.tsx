// The player's ⋯ More and the failure panel's "Open in another app" (US-45d; 05 §4.11.1 "⋯ More
// (Open in another app, Copy link, where offered)", §4.11.4, §4.14.2), in the real shell, focus
// engine and kit over the stand-in controller: ⋯ ends a film's button row and a live channel's
// row (TV, desktop) and the phone's top bar, only where the device offers something; its entry
// shows the warning, then hands the item over, the stream let go first (PLY-13), "Playback
// stopped" under the dialog and the panel focused once it has gone; Copy stream link on the
// desktop; a channel handed over while it played still zaps from "Playback stopped", by CH±, ▲ ▼,
// Last channel and the swipe (BUG-PLY-13; the swipe in player-gestures.test.tsx); the failure
// panel's button. Placeholder URLs only.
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
import styles from './player.module.css';
import {
  CHANNEL,
  FILM,
  handOver,
  HOME_TITLE,
  liveChannels,
  settle,
  haltOf,
  moreRows,
  startPlayer,
  stopPlayers,
  zapContextOf,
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
  p.playback.openExternally.mockImplementation((_kind, ctx) =>
    handOver(p.playback, ctx).then(answer),
  );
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
    expect(trigger?.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(trigger?.closest('[class*="top"]')).not.toBeNull();
    p.act(() => trigger?.click());
    await settle();
    expect(moreRows()).toEqual([APP]);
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
    expect(moreRows()).toEqual([]);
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
    expect(moreRows()).toEqual([APP]);
    p.press('back');
    await settle();
    expect(p.focused()).toBe('more');
    p.press('back');
    expect(p.focused()).toBe('picture');
  });

  it.each([['tv', 'android-intent']] as const)(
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
    expect(moreRows()).toEqual([streamLinkEn['link.copy']]);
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

describe('a channel handed over while it played: it still zaps (BUG-PLY-13; DESIGN.md §8.1)', () => {
  const LIST = liveChannels(6);
  const byClass = (p: Player, name: string): HTMLElement | null =>
    p.host.querySelector<HTMLElement>(`.${styles[name] ?? 'none'}`);
  const heading = (p: Player): string => p.host.querySelector('h1')?.textContent ?? '';

  /** Channel 13, then Channel 14, playing; ⋯ More's `kind` pressed and its dialog closed. */
  async function handedOver(
    uiMode: 'tv' | 'desktop' | 'touch',
    kind: 'android-intent' | 'copy-link',
    locale?: 'fr-FR',
  ): Promise<Player> {
    const p = await startPlayer({ uiMode, ...(locale === undefined ? {} : { locale }) });
    const link = locale === undefined ? streamLinkEn : streamLinkFr;
    const words = locale === undefined ? playerEn : playerFr;
    p.playback.externalOptions.mockReturnValue([kind]);
    p.playback.openExternally.mockImplementation((_kind, ctx) =>
      handOver(p.playback, ctx).then((): ExternalOutcome =>
        kind === 'copy-link' ? { result: 'show-link', source } : { result: 'opened' },
      ),
    );
    await p.openContext(zapContextOf(LIST, 2));
    p.act(() => p.playback.playing());
    p.press('channelUp');
    p.clock.advance(400);
    p.act(() => p.playback.playing());
    p.act(() => button(words['player.more']).click());
    await settle();
    p.act(() => button(link[kind === 'copy-link' ? 'link.copy' : 'link.app']).click());
    await settle();
    p.act(() => button(link['link.warning.continue']).click());
    await settle();
    if (kind === 'copy-link') {
      p.act(() => button(link['link.close']).click());
      await settle();
    }
    expect(dialog()).toBeNull();
    expect(p.playback.stop.mock.calls).toEqual([['external']]);
    p.playback.tuned.length = 0;
    p.playback.play.mockClear();
    return p;
  }

  /** The channel zapped to: named by the banner at once, tuned 400 ms later, the panel gone. */
  function expectZapped(p: Player, title: string): void {
    expect(p.banner()).toContain(title);
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    p.clock.advance(400);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual([title]);
    p.act(() => p.playback.playing());
    expect(heading(p)).toContain(title);
    expect(p.focused()).toBe('picture');
  }

  const devices = [
    ['tv', 'android-intent'],
    ['desktop', 'copy-link'],
  ] as const;

  it('the laptop: the wall says "Playback stopped"; Play again and Back on one line with the channel’s keys (UI-18)', async () => {
    const p = await handedOver('desktop', 'copy-link');
    expect(p.text()).toContain(playerEn['player.stopped']);
    expect(p.focused()).toBe('again');
    expect(haltOf(p)?.keys).toEqual([playerEn['player.again'], playerEn['player.back']]);
    expect(p.banner()).toBeNull();
    expect(more(p)).toBeNull();
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
  });

  it.each([['tv', 'android-intent']] as const)(
    '%s (%s): "Playback stopped" sits over the row, the focus on Play again; ⋯ More is gone',
    async (uiMode, kind) => {
      const p = await handedOver(uiMode, kind);
      expect(p.text()).toContain(playerEn['player.stopped']);
      expect(p.focused()).toBe('again');
      expect(p.shown()).toBe(true);
      expect(byClass(p, 'panel')).toBeNull();
      expect(byClass(p, 'failure')?.textContent).toContain(playerEn['player.stopped']);
      expect(heading(p)).toContain('Channel 14');
      expect(p.banner()).toBeNull();
      expect(more(p)).toBeNull();
      // By keys: the row under the panel and back, the top bar over it; Back leaves.
      p.press('down');
      expect(byClass(p, 'liveRow')?.contains(document.activeElement)).toBe(true);
      p.press('down');
      expect(byClass(p, 'liveRow')?.contains(document.activeElement)).toBe(true);
      p.press('back');
      expect(p.focused()).toBe('again');
      p.press('up');
      expect(p.focused()).toBe('close');
      p.press('down');
      expect(p.playback.zap).toHaveBeenCalledTimes(1); // The CH+ that brought Channel 14.
      p.press('back');
      await settle();
      expect(p.text()).toContain(HOME_TITLE);
    },
  );

  it.each(devices)('%s (%s): CH+ and CH− step from it', async (uiMode, kind) => {
    const up = await handedOver(uiMode, kind);
    expect(up.press('channelUp')).toBe(true);
    expectZapped(up, 'Channel 15');
    expect(more(up)).not.toBeNull();
    stopPlayers();
    const down = await handedOver(uiMode, kind);
    expect(down.press('channelDown')).toBe(true);
    expectZapped(down, 'Channel 13');
  });

  it.each(devices)('%s (%s): ▲ and Last channel in the row too', async (uiMode, kind) => {
    const up = await handedOver(uiMode, kind);
    up.act(() => up.host.querySelector<HTMLElement>('[data-focus-id$="channel-up"]')?.click());
    expectZapped(up, 'Channel 15');
    stopPlayers();
    const last = await handedOver(uiMode, kind);
    last.act(() =>
      last.host.querySelector<HTMLElement>('[data-focus-id$="last-channel"]')?.click(),
    );
    expect(last.playback.previousChannel).toHaveBeenCalledOnce();
    expectZapped(last, 'Channel 13');
  });

  it('Play again starts the same channel; Space on the laptop presses it, as on any button', async () => {
    const p = await handedOver('desktop', 'copy-link');
    // Not consumed: the browser clicks the focused button on Space, and the app takes no pause.
    expect(p.press('playPause')).toBe(false);
    expect(p.playback.togglePause).not.toHaveBeenCalled();
    p.press('ok');
    expect(p.playback.last().item.title).toBe('Channel 14');
    expect(p.text()).not.toContain(playerEn['player.stopped']);
  });

  it('touch, in French: its row and its words', async () => {
    const p = await handedOver('touch', 'android-intent', 'fr-FR');
    expect(p.text()).toContain(playerFr['player.stopped']);
    p.act(() => p.button(playerFr['player.channel.down']).click());
    expect(p.banner()).toContain('Channel 13');
    p.clock.advance(400);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 13']);
  });

  it('a press not settled when the page goes: the channel that played is named again, and the one to step from', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.openContext(zapContextOf(LIST, 2));
    p.act(() => p.playback.playing());
    p.press('channelUp');
    expect(heading(p)).toContain('Channel 14');
    p.act(() => void p.playback.stop('hidden'));
    expect(p.text()).toContain(playerEn['player.stopped']);
    expect(heading(p)).toContain('Channel 13');
    p.press('channelDown');
    expect(p.banner()).toContain('Channel 12');
  });

  it('a film stopped keeps its panel in place of the picture, with nothing to zap', async () => {
    const p = await playing({ uiMode: 'tv' });
    p.act(() => void p.playback.stop('hidden'));
    expect(byClass(p, 'panel')?.textContent).toContain(playerEn['player.stopped']);
    expect(byClass(p, 'controls')).toBeNull();
    p.press('channelUp');
    expect(p.playback.zap).not.toHaveBeenCalled();
  });
});

describe('the failure panel (05 §4.14.2)', () => {
  it('Open in another app in Copy stream link’s place; a failure says so and the panel stays', async () => {
    const p = await startPlayer({ uiMode: 'touch' });
    const ctx = await p.open({ ...FILM, container: 'avi' });
    p.playback.openExternally.mockImplementation((_kind, failed) =>
      handOver(p.playback, failed).then((): ExternalOutcome => ({ result: 'failed' })),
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
    // The controller keeps the failure (BUG-PLY-12): nothing to stop, the panel the controller's.
    expect(p.playback.stop).not.toHaveBeenCalled();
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
    expect(moreRows()).toEqual([streamLinkFr['link.app']]);
  });
});
