// What each key does in the player (US-42 AC2; 05 §4.11.1, §4.11.3, §6.2, §6.3), on the picture,
// the seek bar and the other controls, for a film and for live; (US-20) the zap keys; (US-22) Left
// on a live picture, last channel; (US-51c) a failed channel's panel and row, in the controls;
// (US-70) CH± on a film with its list.
import type { NextUp } from '@salon/core/app';
import { appError, type AccountId, type ItemKey } from '@salon/core/domain';
import {
  writable,
  type ChannelBanner,
  type ExternalKind,
  type InputAction,
  type InputEvent,
  type PlaybackTracks,
  type PlayContext,
} from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { handleKey, type KeyHost, type KeyPlace } from './keys.ts';
import { createLinkWarning } from '../stream-link/link-warning.ts';
import type { AutoChoice } from '../tracks/auto-line.ts';
import type { PlayerModel, PlayerTime, PlayerView } from './player-model.ts';

const ON_SCREEN: PlayContext = {
  accountId: '' as AccountId,
  item: { kind: 'movie', id: '92002', name: '', title: 'Film 92002', categoryIds: [] },
  itemKey: '' as ItemKey,
};
const NO_TRACKS: PlaybackTracks = {
  audio: [],
  text: [],
  audioId: null,
  textId: null,
  audioBy: 'engine',
  textBy: 'engine',
};

function stubHost(live = false, canZap = live, hasLast = false) {
  const model = {
    playable: true,
    live,
    episode: false,
    title: 'Film 92002',
    heading: writable('Film 92002'),
    channelNumber: undefined,
    channel: writable<ChannelBanner | null>(null),
    banner: writable<ChannelBanner | null>(null),
    timeOfDay: writable(0),
    keyHint: writable(false),
    canZap,
    lastWatched: writable<ChannelBanner | null>(null),
    beside: writable({ up: null, down: null }),
    guide: null,
    uiMode: 'tv',
    view: writable<PlayerView>({ s: 'playing', muted: false, paused: false }),
    busyRetry: writable(false),
    elsewhere: () => null,
    container: writable<string | undefined>('mp4'),
    controls: writable(true),
    time: writable<PlayerTime>({ position: 0, duration: 0, buffered: 0, seeking: false }),
    tracks: writable(NO_TRACKS),
    autoLine: writable<AutoChoice | null>(null),
    subtitleFiles: null,
    touch: null,
    chooseTrack: vi.fn<PlayerModel['chooseTrack']>(),
    press: vi.fn<PlayerModel['press']>(),
    tap: vi.fn<PlayerModel['tap']>(),
    togglePause: vi.fn<PlayerModel['togglePause']>(),
    play: vi.fn<PlayerModel['play']>(),
    pause: vi.fn<PlayerModel['pause']>(),
    seekKey: vi.fn<PlayerModel['seekKey']>(),
    skip: vi.fn<PlayerModel['skip']>(),
    scrub: vi.fn<PlayerModel['scrub']>(),
    zap: vi.fn<PlayerModel['zap']>(),
    // As the model: true when there was a channel to go back to.
    zapBack: vi.fn<PlayerModel['zapBack']>(() => hasLast),
    show: vi.fn<PlayerModel['show']>(),
    openGuide: vi.fn<PlayerModel['openGuide']>(),
    onBack: vi.fn<PlayerModel['onBack']>(() => false),
    leave: vi.fn<PlayerModel['leave']>(),
    retry: vi.fn<PlayerModel['retry']>(),
    next: writable<NextUp | null>(null),
    playNext: vi.fn<PlayerModel['playNext']>(),
    autoplay: null,
    films: null as PlayerModel['films'],
    stepped: writable(false),
    // As the model: false when there is no list to step through.
    stepFilm: vi.fn<PlayerModel['stepFilm']>(() => false),
    input: vi.fn<PlayerModel['input']>(),
    playFilm: vi.fn<PlayerModel['playFilm']>(),
    season: writable(null),
    playEpisode: vi.fn<PlayerModel['playEpisode']>(),
    onScreen: writable(ON_SCREEN),
    keptAt: () => 0,
    linkWarning: createLinkWarning(),
    external: writable<readonly ExternalKind[]>([]),
    openExternal: vi.fn<PlayerModel['openExternal']>(),
    sources: null,
    dispose: vi.fn<PlayerModel['dispose']>(),
  } satisfies PlayerModel;
  const focusSeek = vi.fn();
  const focusActions = vi.fn();
  const host: KeyHost = { model, focusSeek, focusActions };
  const key = (
    action: InputAction,
    place: KeyPlace,
    phase: InputEvent['phase'] = 'down',
    heldMs = 0,
  ) => handleKey(host, { action, phase, heldMs, at: 0, source: 'keys' }, place);
  return { model, focusSeek, focusActions, key };
}

describe('the media keys, wherever the focus is', () => {
  it.each<KeyPlace>(['picture', 'seek', 'control'])('on the %s', (place) => {
    const { model, key } = stubHost();
    expect(key('playPause', place)).toBe(true);
    expect(key('playPause', place, 'up')).toBe(true);
    expect(model.togglePause).toHaveBeenCalledOnce();
    expect(key('play', place)).toBe(true);
    expect(model.play).toHaveBeenCalledOnce();
    expect(key('pause', place)).toBe(true);
    expect(model.pause).toHaveBeenCalledOnce();
    expect(key('stop', place, 'repeat')).toBe(true);
    expect(model.leave).not.toHaveBeenCalled();
    expect(key('stop', place)).toBe(true);
    expect(model.leave).toHaveBeenCalledOnce();
  });

  it('FF and RW jump 30 s per press and while held, never on the release', () => {
    const { model, key } = stubHost();
    expect(key('fastForward', 'picture')).toBe(true);
    expect(key('fastForward', 'picture', 'repeat', 600)).toBe(true);
    expect(key('rewind', 'seek')).toBe(true);
    expect(key('rewind', 'seek', 'up')).toBe(true);
    expect(model.skip.mock.calls).toEqual([[30], [30], [-30]]);
  });

  it('live has no seek: FF and RW only show the overlay', () => {
    const { model, key } = stubHost(true);
    expect(key('fastForward', 'picture')).toBe(true);
    expect(key('rewind', 'picture', 'repeat')).toBe(true);
    expect(model.skip).not.toHaveBeenCalled();
    expect(model.show).toHaveBeenCalledOnce();
  });
});

describe('the picture (the controls hidden)', () => {
  it('Left and Right on a film: the controls show on the seek bar, and the head moves', () => {
    const { model, focusSeek, key } = stubHost();
    expect(key('right', 'picture')).toBe(true);
    expect(focusSeek).toHaveBeenCalledOnce();
    expect(model.seekKey).toHaveBeenLastCalledWith(1, expect.objectContaining({ phase: 'down' }));
    expect(key('left', 'picture', 'repeat', 1200)).toBe(true);
    expect(focusSeek).toHaveBeenCalledOnce();
    expect(model.seekKey).toHaveBeenLastCalledWith(
      -1,
      expect.objectContaining({ phase: 'repeat', heldMs: 1200 }),
    );
  });

  it('OK presses (sound, play or pause); any other key shows the controls on the seek bar', () => {
    const { model, focusSeek, key } = stubHost();
    expect(key('ok', 'picture')).toBe(true);
    expect(model.press).toHaveBeenCalledOnce();
    expect(key('up', 'picture')).toBe(true);
    expect(key('red', 'picture')).toBe(true);
    expect(model.show).toHaveBeenCalledTimes(2);
    expect(focusSeek).toHaveBeenCalledTimes(3);
    // The release and the repeats do nothing more, and nothing behind the picture moves.
    expect(key('ok', 'picture', 'up')).toBe(true);
    expect(key('down', 'picture', 'repeat')).toBe(true);
    expect(model.press).toHaveBeenCalledOnce();
    expect(model.show).toHaveBeenCalledTimes(2);
  });

  it('live: OK presses and the arrows show the overlay; nothing takes the focus', () => {
    const { model, focusSeek, focusActions, key } = stubHost(true);
    expect(key('ok', 'picture')).toBe(true);
    expect(key('left', 'picture')).toBe(true);
    expect(key('right', 'picture', 'repeat')).toBe(true);
    expect(model.press).toHaveBeenCalledOnce();
    expect(model.show).toHaveBeenCalledOnce();
    expect(model.seekKey).not.toHaveBeenCalled();
    expect(focusSeek).not.toHaveBeenCalled();
    expect(focusActions).not.toHaveBeenCalled();
  });

  it('live: Right shows the overlay and moves the focus to its bottom row (UX-9, US-44a)', () => {
    const { model, focusActions, key } = stubHost(true);
    expect(key('right', 'picture')).toBe(true);
    expect(model.show).toHaveBeenCalledOnce();
    expect(focusActions).toHaveBeenCalledOnce();
    expect(key('right', 'picture', 'up')).toBe(true);
    expect(focusActions).toHaveBeenCalledOnce();
  });

  it('a film: Right seeks and never goes to the live row', () => {
    const { focusActions, key } = stubHost();
    expect(key('right', 'picture')).toBe(true);
    expect(focusActions).not.toHaveBeenCalled();
  });
});

describe('the seek bar', () => {
  it('Left and Right move the head, held too; OK presses', () => {
    const { model, key } = stubHost();
    expect(key('left', 'seek')).toBe(true);
    expect(key('right', 'seek', 'repeat', 3200)).toBe(true);
    expect(key('right', 'seek', 'up', 3400)).toBe(true);
    expect(model.seekKey.mock.calls.map(([direction, event]) => [direction, event.phase])).toEqual([
      [-1, 'down'],
      [1, 'repeat'],
      [1, 'up'],
    ]);
    expect(key('ok', 'seek')).toBe(true);
    expect(key('ok', 'seek', 'up')).toBe(true);
    expect(model.press).toHaveBeenCalledOnce();
  });

  it('Up and Down show the controls and let the engine move the focus', () => {
    const { model, key } = stubHost();
    expect(key('down', 'seek')).toBeUndefined();
    expect(key('up', 'seek')).toBeUndefined();
    expect(model.show).toHaveBeenCalledTimes(2);
  });
});

describe('the other controls', () => {
  it('every key shows the controls; the engine moves the focus and OK presses the button', () => {
    const { model, key } = stubHost();
    expect(key('left', 'control')).toBeUndefined();
    expect(key('ok', 'control')).toBeUndefined();
    expect(model.show).toHaveBeenCalledTimes(2);
    expect(model.press).not.toHaveBeenCalled();
  });
});

describe('zapping (US-20 AC1, AC2; 05 §4.11.3)', () => {
  it('live: Up zaps to the next channel, Down to the previous, held too; the release does nothing', () => {
    const { model, key, focusActions } = stubHost(true);
    expect(key('up', 'picture')).toBe(true);
    expect(key('up', 'picture', 'repeat', 600)).toBe(true);
    expect(key('up', 'picture', 'up')).toBe(true);
    expect(key('down', 'picture')).toBe(true);
    expect(model.zap.mock.calls).toEqual([
      [1, 'key'],
      [1, 'key'],
      [-1, 'key'],
    ]);
    // The banner says it all: the controls don't come up, nothing takes the focus.
    expect(model.show).not.toHaveBeenCalled();
    expect(focusActions).not.toHaveBeenCalled();
  });

  it('CH+ and CH− (PageUp and PageDown on the laptop) zap wherever the focus is', () => {
    const { model, key } = stubHost(true);
    expect(key('channelUp', 'picture')).toBe(true);
    expect(key('channelDown', 'control')).toBe(true);
    expect(key('channelDown', 'control', 'up')).toBe(true);
    expect(model.zap.mock.calls).toEqual([
      [1, 'key'],
      [-1, 'key'],
    ]);
  });

  it('in the controls Up and Down move the focus: no zap', () => {
    const { model, key } = stubHost(true);
    expect(key('up', 'control')).toBeUndefined();
    expect(key('down', 'control')).toBeUndefined();
    expect(model.zap).not.toHaveBeenCalled();
    expect(model.show).toHaveBeenCalledTimes(2);
  });

  it('a channel with no list: Up and Down only show the overlay; CH± are left alone', () => {
    const { model, key } = stubHost(true, false);
    expect(key('up', 'picture')).toBe(true);
    expect(key('channelUp', 'picture')).toBe(true);
    expect(key('channelUp', 'control')).toBeUndefined();
    expect(model.zap).not.toHaveBeenCalled();
    expect(model.show).toHaveBeenCalledTimes(3);
  });

  it('a film: CH± do nothing and Up still shows the controls', () => {
    const { model, key } = stubHost();
    expect(key('channelUp', 'control')).toBeUndefined();
    expect(key('up', 'picture')).toBe(true);
    expect(model.zap).not.toHaveBeenCalled();
  });

  it('a failed channel (its panel in the controls, US-51c): Up and Down move the focus, CH± zap on', () => {
    const { model, key } = stubHost(true);
    model.view.set({ s: 'failed', error: appError('STREAM_FAILED', 'play') });
    // Up and Down go between the panel and ▲ ▼ under it (the engine's moves).
    expect(key('down', 'control')).toBeUndefined();
    expect(key('up', 'control')).toBeUndefined();
    expect(key('left', 'control')).toBeUndefined();
    expect(key('ok', 'control')).toBeUndefined();
    expect(key('channelUp', 'control')).toBe(true);
    expect(key('channelDown', 'control', 'repeat', 500)).toBe(true);
    expect(model.zap.mock.calls).toEqual([
      [1, 'key'],
      [-1, 'key'],
    ]);
    expect(model.zapBack).not.toHaveBeenCalled();
  });
});

describe('a stopped channel (its panel in the controls, BUG-PLY-13)', () => {
  it('CH± zap on, Up and Down move the focus; Play/Pause is left to the focused button; Stop leaves', () => {
    const { model, key } = stubHost(true);
    model.view.set({ s: 'stopped' });
    expect(key('down', 'control')).toBeUndefined();
    expect(key('up', 'control')).toBeUndefined();
    expect(key('channelUp', 'control')).toBe(true);
    expect(key('channelDown', 'control')).toBe(true);
    expect(model.zap.mock.calls).toEqual([
      [1, 'key'],
      [-1, 'key'],
    ]);
    expect(key('playPause', 'control')).toBeUndefined();
    expect(model.togglePause).not.toHaveBeenCalled();
    expect(key('stop', 'control')).toBe(true);
    expect(model.leave).toHaveBeenCalledOnce();
  });
});

describe('last channel (US-22 AC1; 05 §4.11.3, §6.2 "Live, nothing open: Left")', () => {
  it('live: Left goes back once per press, never held or on the release; the overlay stays as it was', () => {
    const { model, key, focusActions } = stubHost(true, true, true);
    expect(key('left', 'picture')).toBe(true);
    expect(key('left', 'picture', 'repeat', 600)).toBe(true);
    expect(key('left', 'picture', 'up')).toBe(true);
    expect(model.zapBack.mock.calls).toEqual([['key']]);
    // The banner names the channel: the controls don't come up, nothing takes the focus.
    expect(model.show).not.toHaveBeenCalled();
    expect(focusActions).not.toHaveBeenCalled();
    expect(model.zap).not.toHaveBeenCalled();
  });

  it('a channel opened from a list of one goes back too (AC2: whatever list it came from)', () => {
    const { model, key } = stubHost(true, false, true);
    expect(key('left', 'picture')).toBe(true);
    expect(model.zapBack).toHaveBeenCalledOnce();
  });

  it('with no channel to go back to, Left shows the overlay as any other key', () => {
    const { model, key } = stubHost(true);
    expect(key('left', 'picture')).toBe(true);
    expect(model.zapBack).toHaveBeenCalledOnce();
    expect(model.show).toHaveBeenCalledOnce();
  });

  it('in the controls Left moves the focus; a film seeks; a failed channel’s panel keeps it', () => {
    const live = stubHost(true, true, true);
    expect(live.key('left', 'control')).toBeUndefined();
    expect(live.model.zapBack).not.toHaveBeenCalled();
    const film = stubHost();
    expect(film.key('left', 'picture')).toBe(true);
    expect(film.model.zapBack).not.toHaveBeenCalled();
    expect(film.model.seekKey).toHaveBeenCalledOnce();
    live.model.view.set({ s: 'failed', error: appError('STREAM_FAILED', 'play') });
    expect(live.key('left', 'control')).toBeUndefined();
    expect(live.model.zapBack).not.toHaveBeenCalled();
  });
});

describe('CH± on a film (US-70 AC1)', () => {
  /** A film with a list: `beside` false is its end, where the screen says so. */
  function filmHost(listed = true) {
    const host = stubHost();
    host.model.films = {} as NonNullable<PlayerModel['films']>;
    host.model.stepFilm.mockReturnValue(listed);
    return host;
  }

  it.each<KeyPlace>(['picture', 'seek', 'control'])(
    'on the %s: CH+ the next film, CH− the previous one, on the press and while held',
    (place) => {
      const { model, key } = filmHost();
      expect(key('channelUp', place)).toBe(true);
      expect(key('channelUp', place, 'repeat', 600)).toBe(true);
      expect(key('channelUp', place, 'up', 700)).toBe(true);
      expect(key('channelDown', place)).toBe(true);
      expect(model.stepFilm.mock.calls).toEqual([[1], [1], [-1]]);
      expect(model.zap).not.toHaveBeenCalled();
      expect(model.show).not.toHaveBeenCalled();
    },
  );

  it('on the picture the focus goes to the seek bar once the controls show', () => {
    const { model, focusSeek, key } = filmHost();
    model.controls.set(false); // at the list's end nothing moves
    expect(key('channelUp', 'picture')).toBe(true);
    expect(focusSeek).not.toHaveBeenCalled();
    model.controls.set(true);
    expect(key('channelUp', 'picture')).toBe(true);
    expect(focusSeek).toHaveBeenCalledOnce();
    expect(key('channelUp', 'control')).toBe(true);
    expect(focusSeek).toHaveBeenCalledOnce();
  });

  it('Up and Down stay the controls’ keys', () => {
    const { model, key } = filmHost();
    expect(key('up', 'picture')).toBe(true);
    expect(key('down', 'picture')).toBe(true);
    expect(model.stepFilm).not.toHaveBeenCalled();
  });

  it('with no list, and on an episode: any other key', () => {
    const film = filmHost(false);
    expect(film.key('channelUp', 'picture')).toBe(true);
    expect(film.model.show).toHaveBeenCalledOnce();
    const episode = stubHost();
    expect(episode.key('channelUp', 'picture')).toBe(true);
    expect(episode.model.stepFilm).not.toHaveBeenCalled();
    expect(episode.model.show).toHaveBeenCalledOnce();
  });
});

it('every key counts as input, for "Still watching?" (US-35 AC3)', () => {
  const { model, key } = stubHost();
  key('red', 'picture');
  key('playPause', 'control');
  key('left', 'seek');
  expect(model.input).toHaveBeenCalledTimes(3);
});
