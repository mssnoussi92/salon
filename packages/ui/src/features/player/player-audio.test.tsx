// The player's Audio menu (US-44b; PRD US-44 AC1, AC3, AC7; 05 §4.11.1, §4.11.3, §4.11.4, §4.18)
// in the real shell, focus engine and kit, beside US-44a's Subtitles menu and sharing its code:
// "Audio: Français ▾" first in the film's button row and in live's bottom row (TV, desktop), an icon
// first in the phone's top bar; the engine's audio tracks by name, "(automatic)" on the app's own
// choice, no Off; a pick goes to the controller (which remembers it for the item: PLY-01f's policy,
// proven on the synthetic media in platform-web's controller-hlsjs test); one track or none, no
// menu. The tracks are the ones hls.js reports for the mock provider's synthetic media (QA-02:
// `master.m3u8`, renditions `fr` "Français" and `ar` "العربية", one Arabic WebVTT track).
import type { PlaybackTrack, PlaybackTracks } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { tracksEn } from '../tracks/messages.en.ts';
import { tracksFr } from '../tracks/messages.fr.ts';
import {
  CHANNEL,
  FILM,
  NO_TRACKS,
  settle,
  startPlayer,
  stopPlayers,
  trackKeys,
  trackOptions,
  wordsOf,
  type Player,
  type PlayerOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const FRENCH: PlaybackTrack = {
  id: 'audio-0',
  kind: 'audio',
  lang: 'fr',
  label: 'Français',
  trackLang: 'fr',
  isDefault: true,
};
const ARABIC: PlaybackTrack = {
  id: 'audio-1',
  kind: 'audio',
  lang: 'ar',
  label: 'العربية',
  trackLang: 'ar',
  isDefault: false,
};
const CUES: PlaybackTrack = { id: 'text-0', kind: 'text', lang: 'ar', trackLang: 'ar' };

/** The synthetic media once the preferences ran: French sound (the order's first), no subtitles. */
const TWO: PlaybackTracks = {
  audio: [FRENCH, ARABIC],
  text: [CUES],
  audioId: 'audio-0',
  textId: null,
  audioBy: 'auto',
  textBy: 'auto',
};

/** One audio rendition only: nothing to choose (US-44 AC1). */
const ONE: PlaybackTracks = { ...TWO, audio: [FRENCH] };

async function playing(
  uiMode: NonNullable<PlayerOptions['uiMode']>,
  item = FILM,
  tracks: PlaybackTracks = TWO,
  locale: PlayerOptions['locale'] = 'en-GB',
): Promise<Player> {
  const p = await startPlayer({ uiMode, locale });
  await p.open(item);
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
    p.playback.tracks.set(tracks);
  });
  return p;
}

/** The menus' triggers (TV, desktop), in the page's order, as their text. */
const triggers = (p: Player): string[] => trackKeys(p).map(wordsOf);

function trigger(p: Player, label: string): HTMLButtonElement {
  const found = trackKeys(p).find((b) => wordsOf(b).startsWith(label));
  if (found === undefined) throw new Error(`no "${label}" menu`);
  return found;
}

const menu = (): HTMLElement | null => document.querySelector('[role="menu"]');
const title = (): string | null | undefined =>
  document.getElementById('tracks-title')?.textContent ??
  menu()?.closest('[class*="panel"]')?.querySelector('h2')?.textContent;
const options = (): string[] => (trackOptions('audio') ?? []).map((o) => o.textContent ?? '');
const checked = (): string | null | undefined =>
  (trackOptions('audio') ?? []).find((o) => o.getAttribute('aria-checked') === 'true')?.textContent;

function option(name: string): HTMLButtonElement {
  const found = trackOptions('audio')?.find((o) => o.textContent?.startsWith(name) === true);
  if (found === undefined) throw new Error(`no "${name}" option`);
  return found;
}

const AUTOMATIC = tracksEn['tracks.automatic'];

describe('one audio track or none: no Audio menu (US-44 AC1, AC3)', () => {
  it.each(['tv', 'desktop'] as const)('%s: a film shows Subtitles only', async (mode) => {
    const film = await playing(mode, FILM, ONE);
    expect(triggers(film)).toEqual(['Subtitles:Off']);
    film.stop();
    // A channel has them in its options sheet: below, and live-table.browser.test.tsx (UI-18).
    const none = await playing(mode, FILM, NO_TRACKS);
    expect(triggers(none)).toEqual([]);
  });

  it('a live channel with one sound and no subtitles: Right finds no row, no dead end', async () => {
    const p = await playing('tv', CHANNEL, { ...ONE, text: [] });
    p.press('right');
    expect(p.shown()).toBe(true);
    expect(p.focused()).toBe('picture');
  });

  it('touch: no audio button in the top bar', async () => {
    const p = await playing('touch', FILM, ONE);
    expect(() => p.button(tracksEn['tracks.audio.now']('Français'))).toThrow();
    expect(p.button(tracksEn['tracks.subtitles.now']('Off'))).toBeDefined();
  });

  it('the audio button leaves when the list drops to one track, and comes back with two', async () => {
    const p = await playing('desktop');
    expect(triggers(p)).toEqual(['Audio:Français', 'Subtitles:Off']);
    p.act(() => p.playback.tracks.set(ONE));
    expect(triggers(p)).toEqual(['Subtitles:Off']);
    p.act(() => p.playback.tracks.set(TWO));
    expect(triggers(p)).toEqual(['Audio:Français', 'Subtitles:Off']);
  });
});

describe('a film (TV and desktop)', () => {
  it('desktop: "Audio: Français" before Subtitles; the menu names the renditions, the automatic one marked; a click picks', async () => {
    const p = await playing('desktop');
    expect(triggers(p)).toEqual(['Audio:Français', 'Subtitles:Off']);
    p.act(() => trigger(p, 'Audio').click());
    // One sheet for both; it opens on the sound's choice (J18).
    expect(title()).toBe(tracksEn['tracks.settings.title']);
    expect(p.focused()).toBe('tracks.audio0');
    // No Off: a sound is always on (05 §4.18: only Subtitles starts with Off).
    expect(options()).toEqual([`Français${AUTOMATIC}`, 'العربية']);
    expect(checked()).toBe(`Français${AUTOMATIC}`);
    // Each language's own name carries its language (05 §7.6).
    expect(option('Français').querySelector('[lang="fr"]')).not.toBeNull();
    expect(option('العربية').querySelector('[lang="ar"]')).not.toBeNull();
    p.act(() => option('العربية').click());
    expect(p.playback.selectAudio).toHaveBeenCalledExactlyOnceWith('audio-1');
    expect(p.playback.selectText).not.toHaveBeenCalled();
    // The controller credits the user: the key follows, the sheet, open still, no longer says "(automatic)".
    p.act(() => p.playback.tracks.set({ ...TWO, audioId: 'audio-1', audioBy: 'user' }));
    expect(triggers(p)).toEqual(['Audio:العربية', 'Subtitles:Off']);
    expect(options()).toEqual(['Français', 'العربية']);
    expect(checked()).toBe('العربية');
  });

  it('the engine’s own sound carries no "(automatic)"', async () => {
    const p = await playing('desktop', FILM, { ...TWO, audioBy: 'engine' });
    p.act(() => trigger(p, 'Audio').click());
    expect(options()).toEqual(['Français', 'العربية']);
    expect(checked()).toBe('Français');
  });

  it('an unnamed rendition is "Track 2"; two of the same name are told apart', async () => {
    const plain: PlaybackTrack = { id: 'audio-1', kind: 'audio', isDefault: false };
    const p = await playing('desktop', FILM, { ...TWO, audio: [FRENCH, plain] });
    p.act(() => trigger(p, 'Audio').click());
    expect(options()).toEqual([`Français${AUTOMATIC}`, 'Track 2']);
    p.act(() => option('Track 2').click());
    p.act(() => p.playback.tracks.set({ ...TWO, audio: [FRENCH, { ...FRENCH, id: 'audio-1' }] }));
    expect(options()).toEqual([`Français · Track 1${AUTOMATIC}`, 'Français · Track 2']);
  });

  it('TV: Down to the buttons, Right to Audio then Subtitles; OK opens on the chosen sound; Down and OK pick; Back closes', async () => {
    const p = await playing('tv');
    expect(p.focused()).toBe('seek');
    p.press('down');
    expect(p.focused()).toBe('toggle');
    p.press('right');
    p.press('right');
    expect(p.focused()).toBe('audio');
    p.press('right');
    expect(p.focused()).toBe('subtitles');
    p.press('left');
    expect(p.focused()).toBe('audio');
    p.press('ok');
    expect(title()).toBe('Audio');
    expect(p.focused()).toBe('audio-menu.track0');
    // The controls stay while the menu covers them.
    p.clock.advance(10_000);
    expect(p.shown()).toBe(true);
    p.press('back');
    expect(menu()).toBeNull();
    expect(p.focused()).toBe('audio');
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(p.playback.selectAudio).not.toHaveBeenCalled();
    p.press('ok');
    p.press('down');
    expect(p.focused()).toBe('audio-menu.track1');
    p.press('ok');
    expect(p.playback.selectAudio).toHaveBeenCalledExactlyOnceWith('audio-1');
    expect(menu()).toBeNull();
    expect(p.focused()).toBe('audio');
  });

  it('the open sheet follows the tracks; the sound goes from it when one is left', async () => {
    const p = await playing('desktop');
    p.act(() => trigger(p, 'Audio').click());
    p.act(() => p.playback.tracks.set({ ...TWO, audioId: 'audio-1', audioBy: 'engine' }));
    expect(checked()).toBe('العربية');
    p.act(() => p.playback.tracks.set(ONE));
    expect(trackOptions('audio')).toBeNull();
    expect(trackOptions('text')).toHaveLength(2);
    expect(p.playback.selectAudio).not.toHaveBeenCalled();
  });
});

describe('a live channel on the TV (UI-18; 05 §4.11.3)', () => {
  const TRACKS_ROW = 'player-options.tracks';
  const row = (): HTMLElement | null =>
    document.querySelector<HTMLElement>(`[data-focus-id$="${TRACKS_ROW}"]`);

  it('Right opens its options, one row for the sound and the subtitles; a pick plays; Back gives the picture back', async () => {
    const p = await playing('tv', CHANNEL);
    expect(p.focused()).toBe('picture');
    p.press('right');
    await settle();
    expect(row()?.textContent).toContain('Français');
    expect(p.focused()).toBe(TRACKS_ROW);
    p.press('ok');
    await settle();
    expect(title()).toBe(tracksEn['tracks.settings.title']);
    p.press('down');
    p.press('ok');
    expect(p.playback.selectAudio).toHaveBeenCalledExactlyOnceWith('audio-1');
    // Open still: the subtitles are a press away (J18).
    expect(trackOptions('text')).not.toBeNull();
    p.press('back');
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(p.focused()).toBe('picture');
    expect(p.playback.stop).not.toHaveBeenCalled();
  });

  it('one sound: the row says the subtitles; nothing to choose: Right leads nowhere', async () => {
    const p = await playing('tv', CHANNEL, ONE);
    p.press('right');
    await settle();
    expect(row()?.textContent).toContain('Off');
    p.stop();
    const none = await playing('tv', CHANNEL, NO_TRACKS);
    none.press('right');
    await settle();
    expect(row()).toBeNull();
    expect(none.focused()).toBe('picture');
  });
});

describe('the finger (touch)', () => {
  it('an audio icon first in the top bar, named with the sound; a tap opens the sheet and picks', async () => {
    const p = await playing('touch');
    expect(triggers(p)).toEqual([]);
    const audio = p.button(tracksEn['tracks.audio.now']('Français'));
    const subtitles = p.button(tracksEn['tracks.subtitles.now']('Off'));
    // Audio, then Subtitles (05 §4.11.4: "Audio   Subtitles   ⋯").
    expect(
      audio.compareDocumentPosition(subtitles) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    p.act(() => audio.click());
    expect(title()).toBe(tracksEn['tracks.settings.title']);
    expect(options()).toEqual([`Français${AUTOMATIC}`, 'العربية']);
    p.act(() => option('العربية').click());
    expect(p.playback.selectAudio).toHaveBeenCalledExactlyOnceWith('audio-1');
    // Open still: the subtitles are a press away (J18).
    expect(trackOptions('text')).toHaveLength(2);
    p.press('back');
    expect(trackOptions('text')).toBeNull();
  });
});

describe('the automatic line (05 §4.18)', () => {
  it('"Sound: Français · automatic" when the preferences switched from the engine’s sound', async () => {
    const started = { ...TWO, audioId: 'audio-1', audioBy: 'engine' } as const;
    const p = await playing('tv', FILM, started);
    const focused = p.focused();
    p.act(() => p.playback.tracks.set(TWO));
    expect(p.text()).toContain(tracksEn['tracks.auto.audio']('Français'));
    expect(p.focused()).toBe(focused);
    p.clock.advance(4000);
    expect(p.text()).not.toContain(tracksEn['tracks.auto.audio']('Français'));
  });
});

describe('in French', () => {
  it('the trigger, the menu and the automatic note', async () => {
    const p = await playing('desktop', FILM, TWO, 'fr-FR');
    const audio = trigger(p, tracksFr['tracks.audio']);
    expect(audio.textContent).toContain('Français');
    p.act(() => audio.click());
    expect(title()).toBe(tracksFr['tracks.settings.title']);
    expect(options()).toEqual([`Français${tracksFr['tracks.automatic']}`, 'العربية']);
  });
});
