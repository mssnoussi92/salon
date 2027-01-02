// A film or a channel without its sound, in words (AND-05b; 05 §4.18), in the Android app alone: 8 s from the
// picture, then with the controls, in French and in English, never with the focus. Placeholders only.
import type { ItemSummary } from '@salon/core/domain';
import type { PlaybackTracks } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { tracksEn } from '../tracks/messages.en.ts';
import { playerAppEn } from './app-messages.en.ts';
import { playerAppFr } from './app-messages.fr.ts';
import {
  CHANNEL,
  contextOf,
  FILM,
  liveChannels,
  NO_TRACKS,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type Player,
  type PlayerOptions,
} from './test-support.tsx';

// Read as the catalogues load, so before them.
vi.hoisted(() => void vi.stubEnv('SALON_ANDROID', '1'));

/** As the controller's lists are with a sound that this device has no decoder for (`SoundLost`). */
const LOST: PlaybackTracks & { readonly soundLost: true } = { ...NO_TRACKS, soundLost: true };
const EPISODE: ItemSummary = { ...FILM, kind: 'episode', id: 'e4', title: 'Example · S02E04' };
const [FILM_WORDS, EPISODE_WORDS, LIVE_WORDS] = Object.values(playerAppEn) as [
  string,
  string,
  string,
];

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

async function playing(item: ItemSummary, options: PlayerOptions = {}): Promise<Player> {
  const p = await startPlayer({ uiMode: 'tv', ...options });
  await p.open(item);
  p.act(() => p.playback.tracks.set(LOST));
  return p;
}

describe('a sound that this device can’t play', () => {
  it('is said from the picture on, for 8 s, then whenever the controls show', async () => {
    const p = await playing(FILM);
    expect(p.text()).not.toContain(FILM_WORDS);
    p.act(() => p.playback.playing());
    expect(p.text()).toContain(FILM_WORDS);
    // The film's controls go after 5 s, its words after 8.
    p.act(() => p.clock.advance(7_999));
    expect([p.shown(), p.text().includes(FILM_WORDS)]).toEqual([false, true]);
    p.act(() => p.clock.advance(1));
    expect(p.text()).not.toContain(FILM_WORDS);

    p.press('down');
    expect([p.shown(), p.text().includes(FILM_WORDS)]).toEqual([true, true]);
    p.act(() => p.clock.advance(60_000));
    expect([p.shown(), p.text().includes(FILM_WORDS)]).toEqual([false, false]);
  });

  it('takes no focus', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.open(FILM);
    p.act(() => p.playback.playing());
    const focused = p.focused();
    p.act(() => p.playback.tracks.set(LOST));
    expect([p.text().includes(FILM_WORDS), p.focused()]).toEqual([true, focused]);
    expect(focused).toBe('seek');
  });

  it('isn’t said again by itself when the same film opens again', async () => {
    const p = await playing(FILM);
    p.act(() => p.playback.playing());
    p.act(() => p.clock.advance(8_000));
    p.act(() => p.playback.state.set({ s: 'recovering', ctx: contextOf(FILM), attempt: 1 }));
    p.act(() => p.playback.playing());
    // With the controls, which a new try brings; not for 8 s of its own.
    p.act(() => p.clock.advance(6_000));
    expect([p.shown(), p.text().includes(FILM_WORDS)]).toEqual([false, false]);
  });

  it.each([
    ['a channel', CHANNEL, LIVE_WORDS],
    ['an episode', EPISODE, EPISODE_WORDS],
  ])('names %s', async (_what, item, words) => {
    const p = await playing(item);
    p.act(() => p.playback.playing());
    expect(p.text()).toContain(words);
  });

  it('says it of each silent channel, for its own 8 s', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.openContext(zapContextOf(liveChannels(4), 0));
    const plays = (): void => {
      p.act(() => p.playback.tracks.set(LOST));
      p.act(() => p.playback.playing());
    };
    const words = (): boolean => p.text().includes(LIVE_WORDS);
    plays();
    p.act(() => p.clock.advance(8_000));
    expect(words()).toBe(false);
    for (let zap = 0; zap < 2; zap += 1) {
      p.press('down');
      p.act(() => p.playback.tracks.set(NO_TRACKS));
      p.act(() => p.clock.advance(400));
      expect(words()).toBe(false);
      plays();
      // The table goes 4 s after the zap: the words alone stay.
      p.act(() => p.clock.advance(7_999));
      expect(words()).toBe(true);
      p.act(() => p.clock.advance(1));
      expect(words()).toBe(false);
    }
  });

  it('in French', async () => {
    const p = await playing(FILM, { locale: 'fr-FR', uiMode: 'touch' });
    p.act(() => p.playback.playing());
    expect(p.text()).toContain(playerAppFr['player.sound.lost.film']);
  });

  it('is said alone: no automatic line beside it, as there is over a film with its sound', async () => {
    const track = { id: 't0', kind: 'text', lang: 'ara', trackLang: 'ar' } as const;
    const chosen = { ...NO_TRACKS, text: [track], textId: 't0', textBy: 'auto' } as const;
    const line = tracksEn['tracks.auto.subtitles']('العربية');
    const said = (p: Player): boolean[] => [p.text().includes(line), p.text().includes(FILM_WORDS)];
    const silent = await playing(FILM);
    silent.act(() => silent.playback.playing());
    silent.act(() => silent.playback.tracks.set({ ...LOST, ...chosen }));
    expect(said(silent)).toEqual([false, true]);
    stopPlayers();
    const heard = await playing(FILM);
    heard.act(() => heard.playback.playing());
    heard.act(() => heard.playback.tracks.set(chosen));
    expect(said(heard)).toEqual([true, false]);
  });
});
