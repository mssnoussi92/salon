// The player's subtitle menu and automatic line (US-44a; PRD US-44 AC1–AC3, AC6, AC7; 05 §4.11.1,
// §4.11.3, §4.11.4, §4.18) in the real shell, focus engine and kit: "Subtitles: Off ▾" at the end of
// the film's transport and in live's bottom row (TV, desktop), an icon in the phone's top bar; the
// menu with Off and the engine's tracks by name, "(automatic)" on the app's own choice; a choice
// goes to the controller; nothing to choose, no menu; the 4-s line. A stand-in PlaybackController.
import type { PlaybackTrack, PlaybackTracks } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { tracksEn } from '../tracks/messages.en.ts';
import {
  CHANNEL,
  FILM,
  NO_TRACKS,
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

const ARABIC: PlaybackTrack = { id: 't0', kind: 'text', lang: 'ara', trackLang: 'ar' };
const OTHER: PlaybackTrack = { id: 't1', kind: 'text', lang: 'ger', label: 'Deutsch' };

/** French sound, two subtitle tracks, subtitles left off by the preferences. */
const TRACKS: PlaybackTracks = {
  audio: [{ id: 'a0', kind: 'audio', lang: 'fr', trackLang: 'fr', isDefault: true }],
  text: [ARABIC, OTHER],
  audioId: 'a0',
  textId: null,
  audioBy: 'engine',
  textBy: 'auto',
};

async function playing(
  uiMode: 'tv' | 'desktop' | 'touch',
  item = FILM,
  tracks: PlaybackTracks = TRACKS,
): Promise<Player> {
  const p = await startPlayer({ uiMode });
  await p.open(item);
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
    p.playback.tracks.set(tracks);
  });
  return p;
}

/** The "Subtitles: … ▾" trigger, if it shows. */
const select = (p: Player): HTMLButtonElement | null =>
  p.host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');

const menu = (): HTMLElement | null => document.querySelector('[role="menu"]');

const options = (): string[] =>
  [...document.querySelectorAll('[role="menuitemradio"]')].map((o) => o.textContent ?? '');

function option(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find(
    (o) => o.textContent?.startsWith(name) === true,
  );
  if (found === undefined) throw new Error(`no "${name}" option`);
  return found;
}

describe('nothing to choose (US-44 AC3)', () => {
  it.each(['tv', 'desktop'] as const)(
    '%s: no Subtitles menu for a film or a channel',
    async (mode) => {
      const film = await playing(mode, FILM, NO_TRACKS);
      expect(select(film)).toBeNull();
      film.stop();
      const live = await playing(mode, CHANNEL, { ...TRACKS, text: [] });
      expect(select(live)).toBeNull();
      // Right on the picture shows the controls but there is no row to go to.
      live.press('right');
      expect(live.focused()).toBe('picture');
    },
  );

  it('touch: no subtitles button in the top bar', async () => {
    const p = await playing('touch', FILM, NO_TRACKS);
    expect(() => p.button('Subtitles: Off')).toThrow();
  });
});

describe('a film (TV and desktop)', () => {
  it('desktop: "Subtitles: Off" opens the menu; Off carries (automatic); a click picks', async () => {
    const p = await playing('desktop');
    const trigger = select(p);
    expect(trigger?.textContent).toBe('Subtitles:Off');
    p.act(() => trigger?.click());
    expect(menu()).not.toBeNull();
    expect(options()).toEqual([`Off${tracksEn['tracks.automatic']}`, 'العربية', 'German']);
    expect(document.querySelector('[role="menuitemradio"][aria-checked="true"]')?.textContent).toBe(
      `Off${tracksEn['tracks.automatic']}`,
    );
    expect(option('العربية').querySelector('[lang="ar"]')).not.toBeNull();
    p.act(() => option('العربية').click());
    expect(p.playback.selectText).toHaveBeenCalledExactlyOnceWith('t0');
    expect(menu()).toBeNull();
    // The controller credits the user; the trigger follows, without "(automatic)".
    p.act(() => p.playback.tracks.set({ ...TRACKS, textId: 't0', textBy: 'user' }));
    expect(select(p)?.textContent).toBe('Subtitles:العربية');
    p.act(() => select(p)?.click());
    expect(options()).toEqual(['Off', 'العربية', 'German']);
  });

  it('TV: from the seek bar, Down then Right to the menu; OK opens it on the chosen option; Back closes it', async () => {
    const p = await playing('tv');
    expect(p.focused()).toBe('seek');
    p.press('down');
    expect(p.focused()).toBe('toggle');
    p.press('right');
    p.press('right');
    expect(p.focused()).toBe('subtitles');
    p.press('ok');
    expect(menu()).not.toBeNull();
    expect(p.focused()).toBe('subtitles-menu.off');
    // The controls stay while the menu covers them.
    p.clock.advance(10_000);
    expect(p.shown()).toBe(true);
    p.press('back');
    expect(menu()).toBeNull();
    expect(p.focused()).toBe('subtitles');
    expect(p.playback.stop).not.toHaveBeenCalled();
    p.press('ok');
    p.press('down');
    p.press('down');
    p.press('ok');
    expect(p.playback.selectText).toHaveBeenCalledExactlyOnceWith('t1');
    expect(p.focused()).toBe('subtitles');
  });

  it('Off turns the subtitles off', async () => {
    const p = await playing('desktop', FILM, { ...TRACKS, textId: 't1', textBy: 'user' });
    p.act(() => select(p)?.click());
    p.act(() => option('Off').click());
    expect(p.playback.selectText).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('the open menu follows the tracks, and closes when nothing is left', async () => {
    const p = await playing('desktop');
    p.act(() => select(p)?.click());
    p.act(() => p.playback.tracks.set({ ...TRACKS, text: [ARABIC] }));
    expect(options()).toEqual([`Off${tracksEn['tracks.automatic']}`, 'العربية']);
    p.act(() => p.playback.tracks.set(NO_TRACKS));
    expect(menu()).toBeNull();
  });

  it('a click outside the menu closes it', async () => {
    const p = await playing('desktop');
    p.act(() => select(p)?.click());
    const layer = menu()?.closest('[class*="layer"]');
    expect(layer).not.toBeNull();
    p.act(() => (layer as HTMLElement).click());
    expect(menu()).toBeNull();
    expect(p.playback.selectText).not.toHaveBeenCalled();
  });
});

describe('a live channel (TV and desktop)', () => {
  it('Right on the picture goes to the bottom row’s Subtitles; Back gives the picture back', async () => {
    const p = await playing('tv', CHANNEL);
    expect(p.focused()).toBe('picture');
    p.press('right');
    expect(p.shown()).toBe(true);
    expect(p.focused()).toBe('subtitles');
    p.press('ok');
    expect(menu()).not.toBeNull();
    p.press('back');
    expect(p.focused()).toBe('subtitles');
    p.press('back');
    expect(p.focused()).toBe('picture');
    expect(p.playback.stop).not.toHaveBeenCalled();
  });
});

describe('the finger (touch)', () => {
  it('an icon in the top bar, named with what is on; a tap opens the sheet and picks', async () => {
    const p = await playing('touch');
    expect(select(p)).toBeNull();
    const button = p.button(tracksEn['tracks.subtitles.now']('Off'));
    p.act(() => button.click());
    expect(menu()?.closest('[class*="sheet"]')).not.toBeNull();
    p.act(() => option('German').click());
    expect(p.playback.selectText).toHaveBeenCalledExactlyOnceWith('t1');
  });
});

describe('the automatic line (05 §4.18)', () => {
  it('says the subtitles the preferences turned on, for 4 s, without taking the focus', async () => {
    const p = await playing('tv', FILM, { ...TRACKS, textBy: 'engine' });
    const focused = p.focused();
    p.act(() => p.playback.tracks.set({ ...TRACKS, textId: 't0', textBy: 'auto' }));
    expect(p.text()).toContain(tracksEn['tracks.auto.subtitles']('العربية'));
    expect(p.focused()).toBe(focused);
    p.clock.advance(4000);
    expect(p.text()).not.toContain(tracksEn['tracks.auto.subtitles']('العربية'));
  });

  it('the menu then shows the choice with (automatic)', async () => {
    const p = await playing('desktop', FILM, { ...TRACKS, textId: 't0', textBy: 'auto' });
    expect(select(p)?.textContent).toBe('Subtitles:العربية');
    p.act(() => select(p)?.click());
    expect(options()).toEqual(['Off', `العربية${tracksEn['tracks.automatic']}`, 'German']);
  });
});
