// The player screen (US-42; 05 §4.11, S15 and S16) in the real shell and focus engine, in each input
// mode: the one `<video>`, the controls that show and hide, the seek bar, −10/+10 and play/pause by
// keys, the mouse and the finger, live's overlay, the state chip, the panels, and Back. A manual
// Clock and a stand-in PlaybackController; never a stream URL in the page.
import { appError } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor, wordsFor } from '../errors/test-support.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import {
  CHANNEL,
  contextOf,
  fakeFullscreen,
  FILM,
  HOME_TITLE,
  ROUTE,
  settle,
  startPlayer,
  stopPlayers,
  type FakeFullscreen,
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

/** A film playing at 10:00 of 1:40:00, its controls shown on the seek bar. */
async function playingFilm(uiMode: 'tv' | 'desktop' | 'touch' = 'tv'): Promise<Player> {
  const p = await startPlayer({ uiMode });
  await p.open(FILM);
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
  });
  return p;
}

/** A pointer event of the given kind, as Preact listens for it. */
function pointer(type: string, target: Element, init: PointerEventInit): void {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, ...init }));
}

describe('opening the player', () => {
  it('plays the handed-over film in the one <video>, on top of Home, with its title', async () => {
    const p = await startPlayer();
    const ctx = await p.open(FILM);
    expect(p.playback.play).toHaveBeenCalledExactlyOnceWith(ctx);
    expect(p.writes[p.writes.length - 1]).toBe('#/play/movie/92002');
    expect(p.video.isConnected).toBe(true);
    expect(p.host.querySelectorAll('video')).toHaveLength(1);
    expect(p.host.querySelector('h1')?.textContent).toContain('Film 92002');
    expect(p.text()).toContain(playerEn['player.starting']);
    // While it starts the focus stays on the picture; nothing to seek yet.
    expect(p.focused()).toBe('picture');
    expect(p.slider()).toBeNull();
  });

  it('with no item handed over (an address typed in): Back only, and nothing plays', async () => {
    const p = await startPlayer();
    p.act(() => void p.shell.context.navigation.navigate('/play/movie/1'));
    await settle();
    expect(p.playback.play).not.toHaveBeenCalled();
    // UNKNOWN names what failed (03 §6.1): "Couldn’t play this".
    expect(p.text()).toContain(wordsFor(appError('UNKNOWN', 'play')).title);
    expect(() => p.button(labelFor('retry'))).toThrow();
    expect(p.focused()).toBe('back');
    p.act(() => p.button(labelFor('back')).click());
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
  });
});

describe('a film by keys (TV and desktop)', () => {
  it('the controls show on the seek bar with the times, and hide 5 s later', async () => {
    const p = await playingFilm();
    expect(p.shown()).toBe(true);
    expect(p.focused()).toBe('seek');
    const slider = p.slider();
    expect(slider?.getAttribute('aria-valuenow')).toBe('600');
    expect(slider?.getAttribute('aria-valuemax')).toBe('6000');
    expect(p.text()).toContain('10:00');
    expect(p.text()).toMatch(/1\sh 30\smin left/);
    p.clock.advance(5_000);
    expect(p.shown()).toBe(false);
    expect(p.focused()).toBe('picture');
  });

  it('any key shows them again, on the seek bar, Down too when the table has no key; OK on the picture pauses', async () => {
    const p = await playingFilm();
    p.clock.advance(5_000);
    expect(p.press('down')).toBe(true);
    expect(p.shown()).toBe(true);
    expect(p.focused()).toBe('seek');
    p.clock.advance(5_000);
    expect(p.press('ok')).toBe(true);
    expect(p.playback.togglePause).toHaveBeenCalledOnce();
    expect(p.shown()).toBe(true);
  });

  it('paused: the controls stay; Play/Pause plays again', async () => {
    const p = await playingFilm('desktop');
    p.act(() => p.playback.playing({ paused: true }));
    p.clock.advance(30_000);
    expect(p.shown()).toBe(true);
    expect(p.button(playerEn['player.play'])).toBeDefined();
    expect(p.press('playPause')).toBe(true);
    expect(p.playback.togglePause).toHaveBeenCalledOnce();
  });

  it('Right on the hidden controls: +10 s at once, the seek 500 ms after the last press', async () => {
    const p = await playingFilm();
    p.clock.advance(5_000);
    p.press('right');
    expect(p.shown()).toBe(true);
    expect(p.focused()).toBe('seek');
    expect(p.slider()?.getAttribute('aria-valuenow')).toBe('610');
    p.press('right', 'up');
    p.press('right');
    p.press('right', 'repeat', 1_200);
    expect(p.slider()?.getAttribute('aria-valuenow')).toBe('650');
    p.press('right', 'up', 1_300);
    p.clock.advance(499);
    expect(p.playback.seekTo).not.toHaveBeenCalled();
    p.clock.advance(1);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(650);
  });

  it('the transport: Down to play/pause, −10 s and +10 s by OK; Up from the top bar stays', async () => {
    const p = await playingFilm('desktop');
    p.press('down');
    expect(p.focused()).toBe('toggle');
    p.press('ok');
    expect(p.playback.togglePause).toHaveBeenCalledOnce();
    p.press('left');
    expect(p.focused()).toBe('back10');
    p.press('ok');
    expect(p.slider()?.getAttribute('aria-valuenow')).toBe('590');
    p.press('right');
    p.press('right');
    expect(p.focused()).toBe('forward10');
    p.press('ok');
    p.press('ok');
    expect(p.slider()?.getAttribute('aria-valuenow')).toBe('610');
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(610);
    p.press('up');
    p.press('up');
    expect(p.focused()).toBe('close');
    p.press('up');
    expect(p.focused()).toBe('close');
  });

  it('FF and RW jump 30 s; Stop leaves', async () => {
    const p = await playingFilm();
    p.press('fastForward');
    p.press('fastForward');
    p.press('rewind');
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(630);
    p.press('stop');
    await settle();
    expect(p.playback.stop).toHaveBeenCalledExactlyOnceWith('back');
    expect(p.text()).toContain(HOME_TITLE);
  });

  it('Back hides the controls first, then leaves and releases the stream', async () => {
    const p = await playingFilm();
    expect(p.press('back')).toBe(true);
    expect(p.shown()).toBe(false);
    expect(p.focused()).toBe('picture');
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(p.press('back')).toBe(true);
    await settle();
    expect(p.playback.stop).toHaveBeenCalledExactlyOnceWith('back');
    expect(p.video.isConnected).toBe(false);
    expect(p.text()).toContain(HOME_TITLE);
  });

  it('Close and Play/Pause are for a pointer: on the TV they come with one, and go with the table', async () => {
    const p = await playingFilm();
    expect(() => p.button(playerEn['player.close'])).toThrow();
    expect(() => p.button(playerEn['player.pause'])).toThrow();
    p.act(() => pointer('pointermove', p.picture(), { pointerType: 'mouse' }));
    expect(p.button(playerEn['player.pause'])).toBeDefined();
    expect(p.button(playerEn['player.close'])).toBeDefined();
    p.clock.advance(5_000);
    p.press('ok');
    expect(p.shown()).toBe(true);
    expect(() => p.button(playerEn['player.close'])).toThrow();
  });

  it('Close in the top bar leaves', async () => {
    const p = await playingFilm('desktop');
    p.act(() => p.button(playerEn['player.close']).click());
    await settle();
    expect(p.playback.stop).toHaveBeenCalledExactlyOnceWith('back');
    expect(p.text()).toContain(HOME_TITLE);
  });
});

describe('the sound after a muted start (US-20b)', () => {
  it.each([
    ['tv', playerEn['player.sound.tv']],
    ['desktop', playerEn['player.sound.desktop']],
    ['touch', playerEn['player.sound.touch']],
  ] as const)('%s: the prompt names the gesture', async (uiMode, prompt) => {
    const p = await startPlayer({ uiMode });
    await p.open(FILM);
    p.act(() => p.playback.playing({ muted: true }));
    expect(p.host.querySelector('[role="status"]')?.textContent).toBe(prompt);
    expect(p.picture().getAttribute('aria-label')).toBe(playerEn['player.picture.sound']);
  });

  it('OK turns the sound on and doesn’t pause; the prompt goes', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.open(FILM);
    p.act(() => p.playback.playing({ muted: true }));
    p.clock.advance(5_000);
    p.press('ok');
    expect(p.playback.unmute).toHaveBeenCalledOnce();
    expect(p.playback.togglePause).not.toHaveBeenCalled();
    p.act(() => p.playback.playing());
    expect(p.host.querySelector('[role="status"]')?.textContent).toBe('');
  });

  it.each(['touch', 'desktop'] as const)('%s: a tap or a click turns it on', async (uiMode) => {
    const p = await startPlayer({ uiMode });
    await p.open(FILM);
    p.act(() => p.playback.playing({ muted: true }));
    p.act(() => p.picture().click());
    expect(p.playback.unmute).toHaveBeenCalledOnce();
    expect(p.shown()).toBe(true);
  });
});

describe('a channel the platform paused, whose line breaks (AND-04)', () => {
  it.each(['tv', 'desktop', 'touch'] as const)(
    '%s: its Play stays while it reconnects, and goes once pressed',
    async (uiMode) => {
      const p = await startPlayer({ uiMode });
      const ctx = contextOf(CHANNEL);
      await p.open(CHANNEL);
      p.act(() => p.playback.playing({ paused: true }));
      const play = () => p.host.querySelector(`[aria-label="${playerEn['player.play']}"]`);
      expect(play()).not.toBeNull();
      p.act(() => p.playback.state.set({ s: 'recovering', ctx, attempt: 1 }));
      expect(play()).not.toBeNull();
      p.act(() => p.button(playerEn['player.play']).click());
      expect(p.playback.togglePause).toHaveBeenCalledOnce();
      expect(play()).toBeNull();
      expect(p.text()).toContain('Reconnecting');
    },
  );
});

describe('the mouse (desktop) and the LG pointer', () => {
  it('moving shows the controls; a click on the picture shows or hides them (05 §5.6)', async () => {
    const p = await playingFilm('desktop');
    p.clock.advance(5_000);
    p.act(() => pointer('pointermove', p.picture(), { pointerType: 'mouse' }));
    expect(p.shown()).toBe(true);
    expect(p.picture().getAttribute('aria-label')).toBe(playerEn['player.picture.hide']);
    p.act(() => p.picture().click());
    expect(p.shown()).toBe(false);
    expect(p.picture().getAttribute('aria-label')).toBe(playerEn['player.picture.show']);
    p.act(() => p.picture().click());
    expect(p.shown()).toBe(true);
    expect(p.playback.togglePause).not.toHaveBeenCalled();
    // Every key action has a button (05 §5.6).
    p.act(() => p.button(playerEn['player.pause']).click());
    expect(p.playback.togglePause).toHaveBeenCalledOnce();
    p.act(() => p.button(playerEn['player.forward10']).click());
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(610);
  });

  it('no Full screen on the TV', async () => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    try {
      const p = await playingFilm('tv');
      expect(() => p.button(playerEn['player.fullscreen'])).toThrow();
    } finally {
      Reflect.deleteProperty(document, 'fullscreenEnabled');
    }
  });
});

describe('Full screen is a button over the video (CHORE-UI-9; 05 §4.11.4 "⤢")', () => {
  let fullscreen: FakeFullscreen;
  beforeEach(() => {
    fullscreen = fakeFullscreen();
  });
  afterEach(() => {
    stopPlayers();
    fullscreen.restore();
  });

  /** The key named `name`, with its icon: on the table under the picture, never over the video (UI-18). */
  function fullKey(p: Player, name: string): HTMLButtonElement {
    const button = p.button(name);
    expect(button.querySelector('use')?.getAttribute('href')).toMatch(/#fullscreen(-exit)?$/);
    return button;
  }

  it('the desktop: the last key of the table, named for what it does now', async () => {
    const p = await playingFilm('desktop');
    const button = fullKey(p, playerEn['player.fullscreen']);
    expect(button.closest(`.${styles.top ?? 'none'}`)).toBeNull();
    expect([...p.host.querySelectorAll('button')].pop()).toBe(button);
    expect(button.querySelector('use')?.getAttribute('href')).toMatch(/#fullscreen$/);
    p.act(() => button.click());
    const exit = fullKey(p, playerEn['player.fullscreen.exit']);
    expect(exit.querySelector('use')?.getAttribute('href')).toMatch(/#fullscreen-exit$/);
    p.act(() => exit.click());
    expect(fullscreen.element()).toBeNull();
    expect(fullKey(p, playerEn['player.fullscreen'])).toBeDefined();
  });

  it('the whole page goes full screen: a menu, a dialog and a toast show in it (US-35 AC3)', async () => {
    const p = await playingFilm('touch');
    p.act(() => p.button(playerEn['player.fullscreen']).click());
    expect(fullscreen.asked).toEqual([document.documentElement]);
    p.act(() => {
      p.shell.context.overlays.openDialog({
        labelledBy: 'title',
        render: () => <h2 id="title">Dialog</h2>,
      });
    });
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(fullscreen.element()?.contains(dialog)).toBe(true);
  });

  it('closing the player leaves full screen, also when it is granted after', async () => {
    const p = await playingFilm('desktop');
    p.act(() => p.button(playerEn['player.fullscreen']).click());
    await settle();
    expect(fullscreen.element()).toBe(document.documentElement);
    p.act(() => void p.shell.context.navigation.back());
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
    expect(fullscreen.element()).toBeNull();
    stopPlayers();

    fullscreen.hold();
    const late = await playingFilm('desktop');
    late.act(() => late.button(playerEn['player.fullscreen']).click());
    late.act(() => void late.shell.context.navigation.back());
    await settle();
    fullscreen.grant();
    await settle();
    expect(fullscreen.asked).toHaveLength(2);
    expect(fullscreen.element()).toBeNull();
  });

  it('full screen locks landscape where the browser lets a page, and lets it go after (UI-06b)', async () => {
    const lock = vi.fn(() => Promise.resolve());
    const unlock = vi.fn();
    Object.defineProperty(screen, 'orientation', { configurable: true, value: { lock, unlock } });
    try {
      const p = await playingFilm('touch');
      expect(lock).not.toHaveBeenCalled();
      p.act(() => p.button(playerEn['player.fullscreen']).click());
      expect(lock).toHaveBeenCalledExactlyOnceWith('landscape');
      fullscreen.leave();
      expect(unlock).toHaveBeenCalledOnce();
      expect(lock).toHaveBeenCalledOnce();
    } finally {
      Reflect.deleteProperty(screen, 'orientation');
    }
  });

  it('a refused lock, or none to call (iOS Safari 16): full screen as before', async () => {
    const lock = vi.fn(() => Promise.reject(new Error('NotSupportedError')));
    Object.defineProperty(screen, 'orientation', { configurable: true, value: { lock } });
    try {
      const p = await playingFilm('touch');
      p.act(() => p.button(playerEn['player.fullscreen']).click());
      await settle();
      expect(lock).toHaveBeenCalledOnce();
      expect(fullKey(p, playerEn['player.fullscreen.exit'])).toBeDefined();
      // Leaving: no unlock to call, nothing thrown.
      fullscreen.leave();
      expect(fullKey(p, playerEn['player.fullscreen'])).toBeDefined();
    } finally {
      Reflect.deleteProperty(screen, 'orientation');
    }
  });

  it('the phone: a film’s and a channel’s at the end of the table’s last line', async () => {
    const film = await playingFilm('touch');
    const button = fullKey(film, playerEn['player.fullscreen']);
    expect([...film.host.querySelectorAll('button')].pop()).toBe(button);
    expect(button.closest(`.${styles.top ?? 'none'}`)).toBeNull();
    stopPlayers();

    const live = await startPlayer({ uiMode: 'touch' });
    await live.open(CHANNEL);
    live.act(() => live.playback.playing());
    live.act(() => live.picture().click());
    // A key of the live table, its icon alone where the table lies under the picture (UI-18).
    const full = live.button(playerEn['player.fullscreen']);
    expect(full.querySelector('use')?.getAttribute('href')).toMatch(/#fullscreen$/);
    expect(full.closest(`.${styles.liveRow ?? 'none'}`)).not.toBeNull();
    expect(full.closest(`.${styles.top ?? 'none'}`)).toBeNull();
  });

  it('in French', async () => {
    const p = await startPlayer({ uiMode: 'touch', locale: 'fr-FR' });
    await p.open(FILM);
    p.act(() => p.playback.playing());
    expect(fullKey(p, playerFr['player.fullscreen'])).toBeDefined();
  });
});

describe('the finger (touch)', () => {
  it('a tap shows or hides the controls and never pauses; the buttons are big', async () => {
    const p = await playingFilm('touch');
    const tap = () => p.act(() => p.picture().click());
    tap();
    expect(p.shown()).toBe(false);
    tap();
    expect(p.shown()).toBe(true);
    expect(p.playback.togglePause).not.toHaveBeenCalled();
    // A finger moving over the picture is not a mouse: it shows nothing.
    tap();
    p.act(() => pointer('pointermove', p.picture(), { pointerType: 'touch' }));
    expect(p.shown()).toBe(false);
    tap();
    p.act(() => p.button(playerEn['player.pause']).click());
    expect(p.playback.togglePause).toHaveBeenCalledOnce();
    p.act(() => p.button(playerEn['player.back10']).click());
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(590);
  });

  it('dragging the seek bar moves the head and seeks once, on lifting', async () => {
    const p = await playingFilm('touch');
    const slider = p.slider();
    if (slider === null) throw new Error('no seek bar');
    const track = slider.firstElementChild as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 100, width: 1000 }) as DOMRect;
    slider.setPointerCapture = vi.fn();
    p.act(() =>
      pointer('pointerdown', slider, { pointerType: 'touch', pointerId: 4, clientX: 200 }),
    );
    expect(slider.getAttribute('aria-valuenow')).toBe('600');
    p.act(() =>
      pointer('pointermove', slider, { pointerType: 'touch', pointerId: 4, clientX: 350 }),
    );
    expect(slider.getAttribute('aria-valuenow')).toBe('1500');
    p.clock.advance(10_000);
    expect(p.shown()).toBe(true);
    expect(p.playback.seekTo).not.toHaveBeenCalled();
    p.act(() => pointer('pointerup', slider, { pointerType: 'touch', pointerId: 4, clientX: 400 }));
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(1800);
  });
});

describe('live (S16)', () => {
  it('the channel’s number and name; no seek bar and no pause; Back leaves at once', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.open(CHANNEL);
    p.act(() => p.playback.playing());
    const title = p.host.querySelector('h1')?.textContent ?? '';
    expect(title).toContain('7');
    expect(title).toContain('Channel 501');
    // Nothing is said of a programme that nobody knows (05 §4.11.3).
    expect(p.text()).not.toContain(playerEn['player.live']);
    expect(p.slider()).toBeNull();
    expect(() => p.button(playerEn['player.pause'])).toThrow();
    // The overlay never takes the focus: the picture keeps every key.
    expect(p.focused()).toBe('picture');
    expect(p.press('ok')).toBe(true);
    expect(p.press('left')).toBe(true);
    expect(p.press('playPause')).toBe(true);
    expect(p.playback.togglePause).not.toHaveBeenCalled();
    expect(p.playback.seekTo).not.toHaveBeenCalled();
    expect(p.press('back')).toBe(true);
    await settle();
    expect(p.playback.stop).toHaveBeenCalledExactlyOnceWith('back');
    expect(p.text()).toContain(HOME_TITLE);
  });

  it('paused by the platform: Play resumes', async () => {
    const p = await startPlayer({ uiMode: 'touch' });
    await p.open(CHANNEL);
    p.act(() => p.playback.playing({ paused: true }));
    p.act(() => p.button(playerEn['player.play']).click());
    expect(p.playback.togglePause).toHaveBeenCalledOnce();
  });
});

describe('the state chip and the panels (05 §4.11.6, §4.14.1)', () => {
  it('reconnecting says which attempt', async () => {
    const p = await startPlayer();
    const ctx = await p.open(FILM);
    p.act(() => p.playback.state.set({ s: 'recovering', ctx, attempt: 2 }));
    expect(p.text()).toContain('Reconnecting… (2 of 3)');
  });

  it('a failure: its words, Try again and Back, the focus on Try again; Try again plays again', async () => {
    const p = await startPlayer();
    const ctx = await p.open(FILM);
    p.act(() =>
      p.playback.state.set({
        s: 'failed',
        ctx,
        error: appError('ACCOUNT_BUSY', 'play'),
        external: [],
      }),
    );
    const busy = wordsFor(appError('ACCOUNT_BUSY', 'play'));
    expect(p.text()).toContain(busy.title);
    expect(p.text()).toContain(busy.sentence);
    // The controls stay, the panel in them (US-51c; OD-14 item 3).
    expect(p.shown()).toBe(true);
    expect(p.focused()).toBe('retry');
    p.act(() => p.button(labelFor('retry')).click());
    expect(p.playback.play).toHaveBeenCalledTimes(2);
    expect(p.text()).toContain(playerEn['player.starting']);
    expect(p.focused()).toBe('picture');
  });

  it('the stream opening again at a place (BUG-SEEK-1): the controls stay, the seek bar busy', async () => {
    const p = await playingFilm();
    const ctx = p.playback.last();
    p.act(() => {
      p.playback.state.set({ s: 'starting', ctx, route: ROUTE, since: 0 });
      p.playback.position.set({ current: 2700, duration: 6000 });
    });
    expect(p.text()).not.toContain(playerEn['player.starting']);
    expect(p.shown()).toBe(true);
    expect(p.slider()?.getAttribute('aria-busy')).toBe('true');
    expect(p.slider()?.getAttribute('aria-valuenow')).toBe('2700');
    p.act(() => p.playback.playing());
    expect(p.slider()?.getAttribute('aria-busy')).toBeNull();
  });

  it('a film that stopped after its first frame: "stopped" words, in English and French; Try again from the place', async () => {
    for (const locale of ['en-GB', 'fr-FR'] as const) {
      const words = locale === 'fr-FR' ? playerFr : playerEn;
      const language = locale === 'fr-FR' ? 'fr' : 'en';
      const failed = appError('STREAM_FAILED', 'play');
      const p = await startPlayer({ uiMode: 'touch', locale });
      const ctx = await p.open(FILM);
      p.act(() => {
        p.playback.position.set({ current: 1500, duration: 6000 });
        p.playback.playing();
        p.playback.state.set({ s: 'recovering', ctx, attempt: 3 });
        p.playback.state.set({ s: 'releasing', reason: 'error' });
      });
      expect(p.text()).not.toContain(words['player.stopped']);
      p.act(() =>
        p.playback.state.set({
          s: 'failed',
          ctx,
          error: appError('STREAM_FAILED', 'play'),
          external: [],
        }),
      );
      const stopped = wordsFor(failed, { afterPlay: true }, language);
      // The wall names the film (UI-18).
      expect(p.text()).toContain(words['player.fail.stopped']('Film 92002'));
      expect(p.text()).toContain(stopped.sentence);
      expect(p.text()).not.toContain(wordsFor(failed, {}, language).title);
      p.act(() => p.button(labelFor('retry', language)).click());
      expect(p.playback.play).toHaveBeenLastCalledWith({ ...contextOf(FILM), startAtSec: 1500 });
      stopPlayers();
    }
  });

  it('a format the device can’t play, and no other app here: Try here anyway, Back, no stream URL', async () => {
    const p = await startPlayer();
    const ctx = await p.open(FILM);
    // Copy stream link where the device offers it: player-stream-link.test.tsx (US-45a). The
    // panel's words and Try here anyway (US-28 AC4, US-51b): player-errors.test.tsx.
    p.act(() =>
      p.playback.state.set({
        s: 'failed',
        ctx,
        error: appError('FORMAT_UNSUPPORTED', 'play'),
        external: [],
      }),
    );
    expect(p.text()).toContain(wordsFor(appError('FORMAT_UNSUPPORTED', 'play')).title);
    expect(() => p.button(labelFor('retry'))).toThrow();
    expect(p.focused()).toBe('retry');
    expect(p.host.innerHTML).not.toMatch(/https?:\/\//);
    p.press('right');
    expect(p.focused()).toBe('back');
    p.press('ok');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
  });

  it('stopped from elsewhere: Playback stopped; Play again starts the film where it was', async () => {
    const p = await playingFilm();
    p.act(() => p.playback.position.set({ current: 1234, duration: 6000 }));
    p.act(() => p.playback.state.set({ s: 'idle' }));
    expect(p.text()).toContain(playerEn['player.stopped']);
    expect(p.focused()).toBe('again');
    p.press('ok');
    expect(p.playback.play).toHaveBeenLastCalledWith({ ...contextOf(FILM), startAtSec: 1234 });
  });

  it('in French', async () => {
    const p = await startPlayer({ uiMode: 'tv', locale: 'fr-FR' });
    await p.open(FILM);
    p.act(() => p.playback.playing({ muted: true }));
    expect(p.text()).toContain(playerFr['player.sound.tv']);
    expect(p.slider()?.getAttribute('aria-label')).toBe(playerFr['player.seek']);
  });
});
