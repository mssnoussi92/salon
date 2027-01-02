// The player's model (US-42; 05 §4.11): the hand-over, the 5-s hide (never while paused or
// starting), the seek head and its 500-ms commit, the sound after a muted start, Back, Try again
// and Play again, and the lease released on the way out; (BUG-SEEK-1) the stream opening again at a
// place shown as the film buffering, one seek per drag or burst of presses, a failure after the
// first frame and Try again from the place; (US-20) zapping: the top bar and the banner at each
// press, one channel tuned per burst, the banner's 4 s; (US-23a) the info banner each time a
// channel starts and on Play/Pause, its clock, and the key hint on a device's first 10 zaps;
// (US-22) last channel, there and back, across lists, never one from an earlier player. A manual
// Clock: no test sleeps.
import { appError, type ItemSummary } from '@salon/core/domain';
import { writable, type PlaybackState, type UiMode } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { createPlayerModel, sameView, viewOf, type PlayerView } from './player-model.ts';
import {
  CHANNEL,
  contextOf,
  fakePlayback,
  FILM,
  liveChannels,
  manualClock,
  ROUTE,
  zapContextOf,
  type FakePlayback,
  type ManualClock,
} from './test-support.tsx';
import { BANNER_MS } from './zapping.ts';
import type { Handoff } from './types.ts';

/** The buffered ranges a `<video>` reports. */
const bufferedVideo = (start: number, end: number) =>
  ({
    buffered: { length: 1, start: () => start, end: () => end },
  }) as unknown as HTMLVideoElement;

function setUp(
  item = FILM,
  options: {
    readonly params?: Record<string, string>;
    readonly handoff?: Handoff;
    readonly video?: HTMLVideoElement | null;
    readonly uiMode?: UiMode;
    /** The app's one controller and its clock, shared with an earlier screen. */
    readonly shared?: { readonly playback: FakePlayback; readonly clock: ManualClock };
  } = {},
) {
  const clock = options.shared?.clock ?? manualClock();
  const playback = options.shared?.playback ?? fakePlayback(clock);
  const back = vi.fn(() => true);
  /** A menu or a dialog over the player (the shell's overlay layer). */
  const dialogOpen = writable(false);
  const ctx = {
    services: { playback },
    clock,
    navigation: { back },
    overlays: { dialogOpen },
    video: { element: options.video ?? null },
  } as unknown as AppContext;
  const handoff = options.handoff ?? { ctx: contextOf(item) };
  const params = options.params ?? { kind: item.kind, id: item.id };
  const model = createPlayerModel(ctx, handoff, params, options.uiMode ?? 'tv');
  return { model, playback, clock, back, dialogOpen };
}

const playing = (playback: FakePlayback, flags?: { paused?: boolean; muted?: boolean }) =>
  playback.playing(flags);

describe('the hand-over', () => {
  it('plays the item the launcher handed over, for its own route', () => {
    const { model, playback } = setUp();
    expect(playback.play).toHaveBeenCalledExactlyOnceWith(contextOf(FILM));
    expect(model.playable).toBe(true);
    expect(model.title).toBe('Film 92002');
    expect(model.live).toBe(false);
    expect(model.channelNumber).toBeUndefined();
    expect(model.view.get()).toEqual({ s: 'starting' });
    // The title shows at once while it starts (05 §4.11.6).
    expect(model.controls.get()).toBe(true);
  });

  it('a channel: live, with its number', () => {
    const { model } = setUp(CHANNEL);
    expect(model.live).toBe(true);
    expect(model.channelNumber).toBe(7);
  });

  it.each([
    ['nothing handed over', { handoff: { ctx: null } }],
    ['another item handed over', { params: { kind: 'movie', id: '1' } }],
    ['another kind handed over', { params: { kind: 'live', id: '92002' } }],
  ])('%s: nothing plays, UNKNOWN, and Try again leaves', (_label, options) => {
    const { model, playback, back } = setUp(FILM, options);
    expect(playback.play).not.toHaveBeenCalled();
    expect(model.playable).toBe(false);
    expect(model.view.get()).toEqual({ s: 'failed', error: appError('UNKNOWN', 'play') });
    expect(model.controls.get()).toBe(false);
    model.press();
    model.seekKey(1, { phase: 'down', heldMs: 0 });
    expect(model.onBack()).toBe(false);
    model.retry();
    expect(back).toHaveBeenCalledOnce();
    model.dispose();
    expect(playback.stop).not.toHaveBeenCalled();
  });
});

describe('the view', () => {
  const mine = contextOf(FILM).itemKey;
  const other = contextOf(CHANNEL);

  it('another item’s state is still "starting" for this screen', () => {
    const states: PlaybackState[] = [
      { s: 'playing', ctx: other, route: ROUTE, paused: false, muted: false },
      { s: 'recovering', ctx: other, attempt: 1 },
      { s: 'failed', ctx: other, error: appError('STREAM_FAILED', 'play'), external: [] },
      { s: 'starting', ctx: other, route: ROUTE, since: 0 },
    ];
    for (const state of states) expect(viewOf(state, mine, true)).toEqual({ s: 'starting' });
  });

  it('idle or releasing: starting until the play settled, then stopped', () => {
    expect(viewOf({ s: 'idle' }, mine, false)).toEqual({ s: 'starting' });
    expect(viewOf({ s: 'releasing', reason: 'idle-timeout' }, mine, true)).toEqual({
      s: 'stopped',
    });
  });

  it('equal views are the same view', () => {
    const error = appError('STREAM_FAILED', 'play');
    const pairs: [PlayerView, PlayerView, boolean][] = [
      [
        { s: 'playing', muted: false, paused: false },
        { s: 'playing', muted: false, paused: false },
        true,
      ],
      [
        { s: 'playing', muted: true, paused: false },
        { s: 'playing', muted: false, paused: false },
        false,
      ],
      [{ s: 'recovering', attempt: 1 }, { s: 'recovering', attempt: 1 }, true],
      [{ s: 'recovering', attempt: 1 }, { s: 'recovering', attempt: 2 }, false],
      [{ s: 'failed', error }, { s: 'failed', error }, true],
      [{ s: 'failed', error }, { s: 'stopped' }, false],
      [{ s: 'stopped' }, { s: 'stopped' }, true],
      [{ s: 'starting' }, { s: 'stopped' }, false],
      [
        { s: 'playing', muted: false, paused: false, buffering: true },
        { s: 'playing', muted: false, paused: false },
        false,
      ],
      [{ s: 'failed', error, afterPlay: true }, { s: 'failed', error }, false],
      [{ s: 'failed', error, afterPlay: true }, { s: 'failed', error, afterPlay: true }, true],
    ];
    for (const [a, b, same] of pairs) expect(sameView(a, b)).toBe(same);
  });

  it('a position update notifies nobody', () => {
    const { model, playback } = setUp();
    playing(playback);
    const seen = vi.fn();
    const stop = model.view.subscribe(seen);
    playback.state.set({
      s: 'playing',
      ctx: playback.last(),
      route: ROUTE,
      paused: false,
      muted: false,
    });
    expect(seen).not.toHaveBeenCalled();
    playing(playback, { paused: true });
    expect(seen).toHaveBeenCalledExactlyOnceWith({ s: 'playing', muted: false, paused: true });
    stop();
  });
});

describe('showing and hiding the controls (US-42 AC2)', () => {
  it('shown when it starts playing, hidden 5 s after the last input', () => {
    const { model, playback, clock } = setUp();
    clock.advance(10_000);
    // Never while it starts.
    expect(model.controls.get()).toBe(true);
    playing(playback);
    clock.advance(4_999);
    expect(model.controls.get()).toBe(true);
    clock.advance(1);
    expect(model.controls.get()).toBe(false);
  });

  it('each input starts the 5 s again, with one timer however many inputs', () => {
    const { model, playback, clock } = setUp();
    playing(playback);
    clock.advance(3_000);
    model.show();
    model.show();
    expect(clock.pending()).toBe(1);
    clock.advance(4_000);
    expect(model.controls.get()).toBe(true);
    clock.advance(1_000);
    expect(model.controls.get()).toBe(false);
    model.show();
    expect(model.controls.get()).toBe(true);
  });

  it('never while paused; the count starts again on resuming', () => {
    const { model, playback, clock } = setUp();
    playing(playback, { paused: true });
    clock.advance(60_000);
    expect(model.controls.get()).toBe(true);
    playing(playback);
    clock.advance(5_000);
    expect(model.controls.get()).toBe(false);
  });

  it('never while a menu or a dialog covers the player; the count starts again once it closes', () => {
    const { model, playback, clock, dialogOpen } = setUp();
    playing(playback);
    clock.advance(3_000);
    dialogOpen.set(true);
    clock.advance(60_000);
    expect(model.controls.get()).toBe(true);
    dialogOpen.set(false);
    clock.advance(4_999);
    expect(model.controls.get()).toBe(true);
    clock.advance(1);
    expect(model.controls.get()).toBe(false);
  });

  it('a muted start keeps the count too (the prompt is not a control)', () => {
    const { model, playback, clock } = setUp();
    playing(playback, { muted: true });
    clock.advance(5_000);
    expect(model.controls.get()).toBe(false);
  });

  it('reconnecting keeps them: the count starts once it plays again', () => {
    const { model, playback, clock } = setUp();
    playing(playback);
    playback.state.set({ s: 'recovering', ctx: playback.last(), attempt: 1 });
    clock.advance(10_000);
    expect(model.controls.get()).toBe(true);
  });

  it('a tap toggles them; a tap after a muted start turns the sound on instead', () => {
    const { model, playback } = setUp();
    playing(playback, { muted: true });
    model.tap();
    expect(playback.unmute).toHaveBeenCalledOnce();
    expect(model.controls.get()).toBe(true);
    playing(playback);
    model.tap();
    expect(model.controls.get()).toBe(false);
    model.tap();
    expect(model.controls.get()).toBe(true);
    expect(playback.unmute).toHaveBeenCalledOnce();
  });
});

describe('play, pause and the sound', () => {
  it('a film: OK and Play/Pause pause and play; Play and Pause only as named', () => {
    const { model, playback } = setUp();
    model.press();
    expect(playback.togglePause).not.toHaveBeenCalled();
    playing(playback);
    model.press();
    model.togglePause();
    expect(playback.togglePause).toHaveBeenCalledTimes(2);
    model.play();
    expect(playback.togglePause).toHaveBeenCalledTimes(2);
    model.pause();
    expect(playback.togglePause).toHaveBeenCalledTimes(3);
    playing(playback, { paused: true });
    model.pause();
    model.play();
    expect(playback.togglePause).toHaveBeenCalledTimes(4);
  });

  it('after a muted start, OK turns the sound on and doesn’t pause', () => {
    const { model, playback } = setUp();
    playing(playback, { muted: true });
    model.press();
    expect(playback.unmute).toHaveBeenCalledOnce();
    expect(playback.togglePause).not.toHaveBeenCalled();
  });

  it('live: no pause; OK, Play and Play/Pause only resume a pause the platform made', () => {
    const { model, playback } = setUp(CHANNEL);
    playing(playback);
    model.press();
    model.togglePause();
    model.pause();
    expect(playback.togglePause).not.toHaveBeenCalled();
    playing(playback, { paused: true });
    model.press();
    model.togglePause();
    model.play();
    expect(playback.togglePause).toHaveBeenCalledTimes(3);
  });
});

describe('seeking (US-42 AC2; 05 §4.11.1, §6.3)', () => {
  it('Left and Right move the head at once; one seek 500 ms after the last press', () => {
    const { model, playback, clock } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    model.seekKey(1, { phase: 'down', heldMs: 0 });
    expect(model.time.get()).toMatchObject({ position: 610, duration: 6000, seeking: true });
    clock.advance(400);
    model.seekKey(1, { phase: 'down', heldMs: 0 });
    expect(model.time.get().position).toBe(620);
    clock.advance(499);
    expect(playback.seekTo).not.toHaveBeenCalled();
    clock.advance(1);
    expect(playback.seekTo).toHaveBeenCalledExactlyOnceWith(620);
    expect(model.time.get()).toMatchObject({ position: 600, seeking: false });
  });

  it('held: 10 s, then 30 s after 1 s and 60 s after 3 s; the seek 500 ms after the release', () => {
    const { model, playback, clock } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    model.seekKey(-1, { phase: 'down', heldMs: 0 });
    model.seekKey(-1, { phase: 'repeat', heldMs: 500 });
    model.seekKey(-1, { phase: 'repeat', heldMs: 1500 });
    model.seekKey(-1, { phase: 'repeat', heldMs: 3500 });
    expect(model.time.get().position).toBe(600 - 10 - 10 - 30 - 60);
    clock.advance(300);
    model.seekKey(-1, { phase: 'up', heldMs: 3800 });
    clock.advance(499);
    expect(playback.seekTo).not.toHaveBeenCalled();
    clock.advance(1);
    expect(playback.seekTo).toHaveBeenCalledExactlyOnceWith(490);
  });

  it('the head stays between 0 and the length', () => {
    const { model, playback, clock } = setUp();
    playback.position.set({ current: 5, duration: 100 });
    playing(playback);
    model.skip(-10);
    expect(model.time.get().position).toBe(0);
    model.skip(30);
    model.skip(30);
    model.skip(30);
    model.skip(30);
    expect(model.time.get().position).toBe(100);
    clock.advance(500);
    expect(playback.seekTo).toHaveBeenCalledExactlyOnceWith(100);
  });

  it('a release with no head waiting seeks nothing', () => {
    const { model, playback, clock } = setUp();
    playing(playback);
    model.seekKey(1, { phase: 'up', heldMs: 200 });
    clock.advance(1_000);
    expect(playback.seekTo).not.toHaveBeenCalled();
  });

  it('nothing to seek while it starts, and never on live', () => {
    const film = setUp();
    film.model.skip(10);
    film.model.scrub(50, 'end');
    expect(film.model.time.get().seeking).toBe(false);
    const live = setUp(CHANNEL);
    playing(live.playback);
    live.playback.position.set({ current: 50, duration: 9000 });
    live.model.seekKey(1, { phase: 'down', heldMs: 0 });
    live.model.scrub(10, 'end');
    live.clock.advance(1_000);
    expect(live.playback.seekTo).not.toHaveBeenCalled();
    expect(live.model.time.get()).toMatchObject({ duration: 0, buffered: 0, seeking: false });
  });

  it('a finger or the mouse drags the head; the controls stay while it is down; one seek on lifting', () => {
    const { model, playback, clock } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    model.scrub(1200, 'move');
    model.scrub(1500, 'move');
    expect(model.time.get()).toMatchObject({ position: 1500, seeking: true });
    clock.advance(10_000);
    expect(model.controls.get()).toBe(true);
    expect(playback.seekTo).not.toHaveBeenCalled();
    model.scrub(1800, 'end');
    expect(playback.seekTo).toHaveBeenCalledExactlyOnceWith(1800);
    clock.advance(5_000);
    expect(model.controls.get()).toBe(false);
  });

  it('a drag the system takes away asks for nothing, and the head goes back (an Android Back)', () => {
    const { model, playback, clock } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    model.scrub(40, 'move');
    expect(model.scrubbing.get()).toBe(true);
    model.scrub(20, 'cancel');
    expect(model.scrubbing.get()).toBe(false);
    expect(model.time.get()).toMatchObject({ position: 600, seeking: false });
    clock.advance(5_000);
    expect(model.controls.get()).toBe(false);
    // Taken hold of with the controls gone: they go again.
    model.scrub(40, 'move');
    expect(model.controls.get()).toBe(true);
    model.scrub(20, 'cancel');
    expect(model.controls.get()).toBe(false);
    clock.advance(5_000);
    expect(playback.seekTo).not.toHaveBeenCalled();
  });

  it('a finger that lifts while the line comes back, or before the length is known, asks for nothing', () => {
    const { model, playback, clock } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    const ctx = contextOf(FILM);
    model.scrub(1200, 'move');
    playback.state.set({ s: 'recovering', ctx, attempt: 1 });
    model.scrub(1200, 'end');
    expect(model.scrubbing.get()).toBe(false);
    playing(playback);
    expect(model.time.get()).toMatchObject({ position: 600, seeking: false });
    model.scrub(1200, 'move');
    playback.position.set({ current: 600 });
    model.scrub(0, 'move');
    model.scrub(0, 'end');
    expect(model.scrubbing.get()).toBe(false);
    clock.advance(5_000);
    expect(playback.seekTo).not.toHaveBeenCalled();
    expect(model.controls.get()).toBe(false);
  });

  it('the buffered end comes from the <video>', () => {
    const { model, playback } = setUp(FILM, { video: bufferedVideo(590, 700) });
    playing(playback);
    playback.position.set({ current: 600, duration: 6000 });
    expect(model.time.get().buffered).toBe(700);
  });

  it('a failure drops a waiting seek and hides the controls', () => {
    const { model, playback, clock } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    model.skip(10);
    playback.state.set({
      s: 'failed',
      ctx: playback.last(),
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    });
    clock.advance(1_000);
    expect(playback.seekTo).not.toHaveBeenCalled();
    expect(model.controls.get()).toBe(false);
    expect(model.time.get().seeking).toBe(false);
  });
});

describe('the stream opening again at a place after it played (BUG-SEEK-1)', () => {
  const ctx = contextOf(FILM);
  const mine = ctx.itemKey;
  const error = appError('STREAM_FAILED', 'play');
  const PLAYING: PlayerView = { s: 'playing', muted: true, paused: true };
  const starting: PlaybackState = { s: 'starting', ctx, route: ROUTE, since: 0 };
  const failed: PlaybackState = { s: 'failed', ctx, error, external: [] };

  it('the view: starting after a frame is the film buffering, as it was; before one, starting', () => {
    expect(viewOf(starting, mine, true, PLAYING)).toEqual({ ...PLAYING, buffering: true });
    const buffering = viewOf(starting, mine, true, PLAYING);
    expect(viewOf(starting, mine, true, buffering)).toBe(buffering);
    expect(viewOf(starting, mine, false)).toEqual({ s: 'starting' });
    expect(viewOf(starting, mine, true, { s: 'failed', error })).toEqual({ s: 'starting' });
    expect(viewOf(starting, mine, true, { s: 'stopped' })).toEqual({ s: 'starting' });
    const other = { ...starting, ctx: contextOf(CHANNEL) };
    expect(viewOf(other, mine, true, PLAYING)).toEqual({ s: 'starting' });
  });

  it('the view: a failure after a frame says so; a failure’s release keeps the view, never "stopped"', () => {
    const recovering: PlayerView = { s: 'recovering', attempt: 3 };
    const releasing: PlaybackState = { s: 'releasing', reason: 'error' };
    expect(viewOf(releasing, mine, true, recovering)).toBe(recovering);
    expect(viewOf(releasing, mine, true, PLAYING)).toBe(PLAYING);
    expect(viewOf(releasing, mine, true, { s: 'starting' })).toEqual({ s: 'stopped' });
    expect(viewOf({ s: 'releasing', reason: 'hidden' }, mine, true, PLAYING)).toEqual({
      s: 'stopped',
    });
    expect(viewOf(failed, mine, true, recovering)).toEqual({ s: 'failed', error, afterPlay: true });
    expect(viewOf(failed, mine, true, PLAYING)).toEqual({ s: 'failed', error, afterPlay: true });
    const after = viewOf(failed, mine, true, recovering);
    expect(viewOf(failed, mine, false, after)).toEqual(after);
    expect(viewOf(failed, mine, true, { s: 'starting' })).toEqual({ s: 'failed', error });
  });

  it('the controls show at once, with the head at the place, and stay while it buffers', () => {
    const { model, playback, clock } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    clock.advance(5_000);
    expect(model.controls.get()).toBe(false);
    playback.state.set(starting);
    playback.position.set({ current: 2700, duration: 6000 });
    expect(model.view.get()).toEqual({
      s: 'playing',
      muted: false,
      paused: false,
      buffering: true,
    });
    expect(model.controls.get()).toBe(true);
    expect(model.time.get()).toMatchObject({ position: 2700, seeking: false });
    clock.advance(30_000);
    expect(model.controls.get()).toBe(true);
    playing(playback);
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: false });
    clock.advance(5_000);
    expect(model.controls.get()).toBe(false);
  });

  it('five quick +10 s presses: one seek, 500 ms after the last, playing or buffering', () => {
    const { model, playback, clock } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    for (let i = 0; i < 5; i += 1) {
      model.skip(10);
      clock.advance(150);
    }
    expect(model.time.get()).toMatchObject({ position: 650, seeking: true });
    expect(playback.seekTo).not.toHaveBeenCalled();
    clock.advance(350);
    expect(playback.seekTo).toHaveBeenCalledExactlyOnceWith(650);
    // The controller opens the stream again at 650: more presses go on from there, as one seek.
    playback.state.set(starting);
    playback.position.set({ current: 650, duration: 6000 });
    for (let i = 0; i < 5; i += 1) model.skip(10);
    clock.advance(500);
    expect(playback.seekTo).toHaveBeenCalledTimes(2);
    expect(playback.seekTo).toHaveBeenLastCalledWith(700);
  });

  it('Play/Pause while it buffers: the controller is asked, the button shows it at once (CHORE-UI-9)', () => {
    const { model, playback } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    playback.state.set(starting);
    const buffering = { s: 'playing', muted: false, buffering: true } as const;
    expect(model.view.get()).toEqual({ ...buffering, paused: false });
    model.togglePause();
    expect(playback.togglePause).toHaveBeenCalledOnce();
    expect(model.view.get()).toEqual({ ...buffering, paused: true });
    // A position or a state rewritten meanwhile keeps it.
    playback.state.set({ ...starting, since: 5 });
    expect(model.view.get()).toEqual({ ...buffering, paused: true });
    model.press();
    expect(playback.togglePause).toHaveBeenCalledTimes(2);
    expect(model.view.get()).toEqual({ ...buffering, paused: false });
    model.pause();
    expect(model.view.get()).toEqual({ ...buffering, paused: true });
    model.play();
    expect(playback.togglePause).toHaveBeenCalledTimes(4);
    model.pause();
    // The reopen's first frame: the controller's state from then on.
    playing(playback, { paused: true });
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: true });
    playing(playback);
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: false });
  });

  it('Play/Pause while it reconnects: the controller is asked, and the view says how it will open (AND-04)', () => {
    const { model, playback } = setUp();
    playing(playback, { paused: true });
    const recovering = { s: 'recovering', ctx: playback.last(), attempt: 1 } as const;
    playback.state.set(recovering);
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 1, paused: true });
    // Pause, again: nothing to do.
    model.pause();
    expect(playback.togglePause).not.toHaveBeenCalled();
    model.play();
    expect(playback.togglePause).toHaveBeenCalledOnce();
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 1, paused: false });
    // Through the next try too.
    playback.state.set({ ...recovering, attempt: 2 });
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 2, paused: false });
    model.play();
    expect(playback.togglePause).toHaveBeenCalledOnce();
    model.togglePause();
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 2, paused: true });
    // OK on the picture, as on a film that plays.
    model.press();
    expect(playback.togglePause).toHaveBeenCalledTimes(3);
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 2, paused: false });
    playing(playback);
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: false });
  });

  it('a film that played, its line broken: Pause is for how it opens again', () => {
    const { model, playback } = setUp();
    playing(playback);
    playback.state.set({ s: 'recovering', ctx: playback.last(), attempt: 1 });
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 1 });
    model.pause();
    expect(playback.togglePause).toHaveBeenCalledOnce();
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 1, paused: true });
  });

  it('Play on a film paused long ago shows it playing while the stream opens again', () => {
    const { model, playback } = setUp();
    playing(playback, { paused: true });
    model.play();
    expect(playback.togglePause).toHaveBeenCalledOnce();
    // The controller's long-pause reopen: `starting`, then the first frame, playing.
    playback.state.set(starting);
    expect(model.view.get()).toEqual({
      s: 'playing',
      muted: false,
      paused: false,
      buffering: true,
    });
    playing(playback);
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: false });
  });

  it('a seek forgets an older ask: the reopen shows the film as it was', () => {
    const { model, playback, clock } = setUp();
    playing(playback, { paused: true });
    // Play, which the engine refused: the state stays paused.
    model.play();
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: true });
    model.skip(600);
    clock.advance(500);
    expect(playback.seekTo).toHaveBeenCalledOnce();
    playback.state.set(starting);
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: true, buffering: true });
  });

  it('a drag while it buffers: the head follows, one seek on lifting', () => {
    const { model, playback, clock } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    playback.state.set(starting);
    model.scrub(1200, 'move');
    model.scrub(1300, 'move');
    model.scrub(1400, 'move');
    clock.advance(2_000);
    expect(playback.seekTo).not.toHaveBeenCalled();
    model.scrub(1500, 'end');
    expect(playback.seekTo).toHaveBeenCalledExactlyOnceWith(1500);
  });

  it('a failure after the first frame: Try again goes on from the place it was going to, not 0', () => {
    const { model, playback } = setUp();
    playback.position.set({ current: 600, duration: 6000 });
    playing(playback);
    playback.state.set(starting);
    playback.position.set({ current: 2700, duration: 6000 });
    playback.state.set({ s: 'recovering', ctx: playback.last(), attempt: 1 });
    playback.state.set({ s: 'recovering', ctx: playback.last(), attempt: 3 });
    playback.state.set({ s: 'releasing', reason: 'error' });
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 3 });
    playback.position.set({ current: 0 });
    playback.state.set({ ...failed, ctx: playback.last() });
    expect(model.view.get()).toEqual({ s: 'failed', error, afterPlay: true });
    model.retry();
    expect(playback.play).toHaveBeenLastCalledWith({ ...ctx, startAtSec: 2700 });
    expect(model.view.get()).toEqual({ s: 'starting' });
  });

  it('a retry that fails before its first frame keeps the place for the next Try again', () => {
    const { model, playback } = setUp();
    playback.position.set({ current: 1234, duration: 6000 });
    playing(playback);
    playback.state.set({ s: 'recovering', ctx: playback.last(), attempt: 1 });
    playback.state.set({ ...failed, ctx: playback.last() });
    model.retry();
    playback.state.set({ ...failed, ctx: playback.last() });
    expect(model.view.get()).toEqual({ s: 'failed', error });
    model.retry();
    expect(playback.play).toHaveBeenLastCalledWith({ ...ctx, startAtSec: 1234 });
  });
});

describe('Back, leaving and starting again', () => {
  it('Back hides a film’s shown controls first, then leaves (false)', () => {
    const { model, playback } = setUp();
    expect(model.onBack()).toBe(false);
    playing(playback);
    expect(model.onBack()).toBe(true);
    expect(model.controls.get()).toBe(false);
    expect(model.onBack()).toBe(false);
  });

  it('live: Back leaves at once, the controls shown or not', () => {
    const { model, playback } = setUp(CHANNEL);
    playing(playback);
    expect(model.onBack()).toBe(false);
    model.show();
    expect(model.controls.get()).toBe(true);
    expect(model.onBack()).toBe(false);
  });

  it('leaving goes back; disposing stops the playback (the lease) and every timer', () => {
    const { model, playback, clock, back } = setUp();
    playing(playback);
    model.skip(10);
    model.leave();
    expect(back).toHaveBeenCalledOnce();
    model.dispose();
    expect(playback.stop).toHaveBeenCalledExactlyOnceWith('back');
    expect(clock.pending()).toBe(0);
  });

  it('Try again after a failure plays the item again from where it was asked', () => {
    const { model, playback } = setUp();
    playback.state.set({
      s: 'failed',
      ctx: playback.last(),
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    });
    model.retry();
    expect(playback.play).toHaveBeenCalledTimes(2);
    expect(playback.play).toHaveBeenLastCalledWith(contextOf(FILM));
    expect(model.controls.get()).toBe(true);
  });

  it('stopped from elsewhere: "stopped"; Play again starts the film where it was', async () => {
    const { model, playback } = setUp();
    await Promise.resolve();
    playing(playback);
    playback.position.set({ current: 1234.6, duration: 6000 });
    playback.state.set({ s: 'idle' });
    expect(model.view.get()).toEqual({ s: 'stopped' });
    expect(model.controls.get()).toBe(false);
    model.retry();
    expect(playback.play).toHaveBeenLastCalledWith({ ...contextOf(FILM), startAtSec: 1234 });
  });

  it('a film stopped near its end starts again from the start, whatever place it opened at', async () => {
    const opened = { ...contextOf(FILM), startAtSec: 1200 };
    const { model, playback } = setUp(FILM, { handoff: { ctx: opened } });
    await Promise.resolve();
    playing(playback);
    playback.position.set({ current: 5995, duration: 6000 });
    playback.state.set({ s: 'idle' });
    model.retry();
    expect(playback.play).toHaveBeenLastCalledWith({ ...opened, startAtSec: 0 });
  });

  it('a film that played to its end: Play again from the start (CHORE-UI-9)', async () => {
    const { model, playback } = setUp();
    await Promise.resolve();
    playing(playback);
    playback.position.set({ current: 4000, duration: 6000 });
    playback.state.set({ s: 'releasing', reason: 'ended' });
    playback.state.set({ s: 'idle' });
    expect(model.view.get()).toEqual({ s: 'stopped', ended: true });
    expect(model.episode).toBe(false);
    model.retry();
    expect(playback.play).toHaveBeenLastCalledWith({ ...contextOf(FILM), startAtSec: 0 });
  });

  it('a channel stopped from elsewhere starts again live', async () => {
    const { model, playback } = setUp(CHANNEL);
    await Promise.resolve();
    playing(playback);
    playback.position.set({ current: 300 });
    playback.state.set({ s: 'idle' });
    model.retry();
    expect(playback.play).toHaveBeenLastCalledWith(contextOf(CHANNEL));
  });

  it('a play settling after the screen left changes nothing', async () => {
    const { model, playback } = setUp();
    model.dispose();
    await Promise.resolve();
    playback.state.set({ s: 'idle' });
    expect(model.view.get()).toEqual({ s: 'starting' });
  });
});

describe('zapping (US-20; 05 §4.11.3)', () => {
  const list = liveChannels(6);
  const at = (index: number) => zapContextOf(list, index);
  const named = (index: number) => ({
    itemKey: at(index).itemKey,
    title: (list[index] as ItemSummary).title,
    num: (list[index] as ItemSummary).num,
  });

  function zapSetUp(index = 3) {
    const ctx = at(index);
    const handoff: Handoff = { ctx, channel: ctx };
    const set = setUp(list[index], { handoff });
    set.playback.playing();
    return { ...set, handoff };
  }

  it('a channel from a list of two or more can zap; a film, a lone channel or no list can’t', () => {
    expect(zapSetUp().model.canZap).toBe(true);
    expect(setUp(FILM).model.canZap).toBe(false);
    expect(setUp(CHANNEL).model.canZap).toBe(false);
    const lone = zapContextOf(liveChannels(1), 0);
    expect(setUp(lone.item, { handoff: { ctx: lone } }).model.canZap).toBe(false);
  });

  it('each press names its channel at once, in the top bar and the banner; it wraps at the end', () => {
    const { model, playback, clock } = zapSetUp(4);
    expect(model.channel.get()).toMatchObject(named(4));
    // The banner of the channel opened (US-23a) has gone.
    clock.advance(BANNER_MS);
    expect(model.banner.get()).toBeNull();
    model.zap(1, 'key');
    expect(model.channel.get()).toMatchObject(named(5));
    expect(model.banner.get()).toMatchObject(named(5));
    model.zap(1, 'key');
    expect(model.banner.get()).toMatchObject(named(0));
    model.zap(-1, 'key');
    model.zap(-1, 'key');
    expect(model.channel.get()).toMatchObject(named(4));
    expect(playback.zap.mock.calls.map(([step]) => step)).toEqual([1, 1, -1, -1]);
  });

  it('a burst of five tunes the last press only, 400 ms after it; the view stays "starting" until it plays', async () => {
    const { model, playback, clock } = zapSetUp(3);
    // The first play settled (its promise): from here a release or idle is "stopped" unless a zap
    // is on its way, so the states below test the zap's guard, not the first start.
    await Promise.resolve();
    for (let press = 0; press < 5; press += 1) {
      model.zap(1, 'key');
      clock.advance(100);
    }
    // 3 → 4 → 5 → 0 → 1 → 2, and the channel watched plays on through the settle delay.
    expect(model.banner.get()).toMatchObject(named(2));
    expect(model.view.get()).toEqual({ s: 'starting' });
    expect(playback.tuned).toEqual([]);
    clock.advance(300);
    expect(playback.tuned.map((ctx) => ctx.itemKey)).toEqual([at(2).itemKey]);
    expect(playback.tuned[0]?.zapList?.index).toBe(2);
    playback.state.set({ s: 'releasing', reason: 'zap' });
    expect(model.view.get()).toEqual({ s: 'starting' });
    playback.state.set({ s: 'idle' });
    expect(model.view.get()).toEqual({ s: 'starting' });
    playback.state.set({ s: 'starting', ctx: at(2), route: ROUTE, since: 0 });
    playback.playing();
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: false });
  });

  it('a press while the channel zapped to still starts: never "stopped", the banner stays', async () => {
    const { model, playback, clock } = zapSetUp(3);
    // The first play settled (its promise): only the zap keeps a release from reading "stopped".
    await Promise.resolve();
    const seen: string[] = [];
    const stopSeeing = model.view.subscribe((view) => seen.push(view.s));
    model.zap(1, 'key');
    clock.advance(400);
    // A slow provider: channel 4 still starts when the next press comes.
    expect(playback.tuned.map((ctx) => ctx.itemKey)).toEqual([at(4).itemKey]);
    expect(model.view.get()).toEqual({ s: 'starting' });
    model.zap(1, 'key');
    clock.advance(400);
    expect(playback.tuned.map((ctx) => ctx.itemKey)).toEqual([at(4).itemKey, at(5).itemKey]);
    // The controller lets channel 4 go before channel 5 starts (the fake skips it): releasing, then
    // idle, its banner still naming channel 5.
    playback.state.set({ s: 'releasing', reason: 'zap' });
    expect(model.view.get()).toEqual({ s: 'starting' });
    playback.state.set({ s: 'idle' });
    expect(model.view.get()).toEqual({ s: 'starting' });
    expect(model.banner.get()).toMatchObject(named(5));
    playback.state.set({ s: 'starting', ctx: at(5), route: ROUTE, since: 0 });
    playback.playing();
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: false });
    expect(model.banner.get()).toMatchObject(named(5));
    // No "Playback stopped" panel at any step, so nothing took the focus mid-zap.
    expect(seen).not.toContain('stopped');
    stopSeeing();
  });

  it('a burst that comes back to the channel playing tunes nothing', () => {
    const { model, playback, clock } = zapSetUp(3);
    model.zap(1, 'key');
    model.zap(-1, 'key');
    clock.advance(400);
    expect(playback.tuned).toEqual([]);
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: false });
  });

  it('the banner hides 4 s after the press, waits while the channel starts, and stays 4 s once it plays', () => {
    const { model, playback, clock } = zapSetUp(3);
    model.zap(1, 'key');
    clock.advance(400);
    clock.advance(BANNER_MS);
    // Still starting: it names the channel and says "Starting…".
    expect(model.banner.get()).toMatchObject(named(4));
    clock.advance(2_000);
    playback.playing();
    clock.advance(BANNER_MS - 1);
    expect(model.banner.get()).not.toBeNull();
    clock.advance(1);
    expect(model.banner.get()).toBeNull();
    // The top bar keeps naming the channel.
    expect(model.channel.get()).toMatchObject(named(4));
  });

  it('presses within the 4 s keep it up: 4 s from the last one', () => {
    const { model, playback, clock } = zapSetUp(3);
    model.zap(1, 'key');
    clock.advance(400);
    playback.playing();
    clock.advance(3_000);
    model.zap(1, 'key');
    model.zap(-1, 'key');
    clock.advance(400);
    // The burst came back to the channel playing: it plays on, the banner 4 s from the last press.
    expect(playback.tuned).toHaveLength(1);
    clock.advance(BANNER_MS - 401);
    expect(model.banner.get()).not.toBeNull();
    clock.advance(1);
    expect(model.banner.get()).toBeNull();
  });

  it('a key leaves the controls as they are; a button keeps them shown for the next press', () => {
    const { model, playback, clock } = zapSetUp(3);
    clock.advance(5_000);
    expect(model.controls.get()).toBe(false);
    model.zap(1, 'key');
    expect(model.controls.get()).toBe(false);
    clock.advance(400);
    playback.playing();
    // The channel zapped to plays: the banner names it; the controls don't come up.
    expect(model.controls.get()).toBe(false);
    model.zap(1, 'button');
    expect(model.controls.get()).toBe(true);
  });

  it('a failed channel keeps its banner; Try again plays the channel zapped to', () => {
    const { model, playback, clock } = zapSetUp(3);
    model.zap(-1, 'key');
    clock.advance(400);
    playback.state.set({
      s: 'failed',
      ctx: at(2),
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    });
    expect(model.view.get()).toMatchObject({ s: 'failed' });
    clock.advance(BANNER_MS * 2);
    expect(model.banner.get()).toMatchObject(named(2));
    model.retry();
    expect(playback.play).toHaveBeenLastCalledWith(at(2));
  });

  it('stopped from elsewhere: "stopped", the banner goes, Live TV is told the channel it was on', async () => {
    const { model, playback, clock, handoff } = zapSetUp(3);
    // The first play settled (its promise).
    await Promise.resolve();
    model.zap(1, 'key');
    clock.advance(400);
    playback.playing();
    expect(handoff.channel).toEqual(at(4));
    // The controller's stop() clears its banner (DESIGN.md §8.4).
    playback.banner.set(null);
    playback.state.set({ s: 'idle' });
    expect(model.view.get()).toEqual({ s: 'stopped' });
    expect(model.banner.get()).toBeNull();
    expect(model.channel.get()).toMatchObject(named(4));
    model.retry();
    expect(playback.play).toHaveBeenLastCalledWith(at(4));
  });

  it('nothing zaps without a list, or after the screen left', () => {
    const { model, playback, clock } = setUp(CHANNEL);
    playing(playback);
    clock.advance(BANNER_MS);
    model.zap(1, 'key');
    expect(playback.zap).not.toHaveBeenCalled();
    expect(model.banner.get()).toBeNull();
    const zapping = zapSetUp(3);
    zapping.model.dispose();
    zapping.model.zap(1, 'button');
    expect(zapping.playback.zap).not.toHaveBeenCalled();
  });
});

describe('last channel (US-22; 05 §4.11.3)', () => {
  const list = liveChannels(6);
  const at = (index: number) => zapContextOf(list, index);
  const named = (index: number) => ({
    itemKey: at(index).itemKey,
    title: (list[index] as ItemSummary).title,
  });
  const tunedKeys = (playback: FakePlayback) => playback.tuned.map((ctx) => ctx.itemKey);

  /** Channel `index` of six, opened from its category, playing. */
  function opened(index: number, shared?: { playback: FakePlayback; clock: ManualClock }) {
    const ctx = at(index);
    const set = setUp(list[index], {
      handoff: { ctx, channel: ctx },
      ...(shared === undefined ? {} : { shared }),
    });
    set.playback.playing();
    return set;
  }

  /** One press of Up, settled and playing. */
  function zapOn(set: ReturnType<typeof opened>): void {
    set.model.zap(1, 'key');
    set.clock.advance(400);
    set.playback.playing();
  }

  it('none for a film, nor until a second channel was tuned here', () => {
    expect(setUp(FILM).model.lastWatched.get()).toBeNull();
    const { model, playback } = opened(3);
    expect(model.lastWatched.get()).toBeNull();
    expect(model.zapBack('key')).toBe(false);
    expect(playback.previousChannel).not.toHaveBeenCalled();
  });

  it('AC1: after A then B it plays A, the banner within the press; again, B', () => {
    const set = opened(3);
    const { model, playback, clock } = set;
    zapOn(set);
    expect(model.lastWatched.get()).toMatchObject(named(3));
    expect(model.zapBack('key')).toBe(true);
    expect(playback.previousChannel).toHaveBeenCalledOnce();
    expect(model.banner.get()).toMatchObject(named(3));
    expect(model.channel.get()).toMatchObject(named(3));
    // Until it settles, Last channel goes back to the channel still playing.
    expect(model.lastWatched.get()).toMatchObject(named(4));
    clock.advance(399);
    expect(tunedKeys(playback)).toEqual([at(4).itemKey]);
    clock.advance(1);
    expect(tunedKeys(playback)).toEqual([at(4).itemKey, at(3).itemKey]);
    playback.playing();
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: false });
    expect(model.lastWatched.get()).toMatchObject(named(4));
    model.zapBack('key');
    clock.advance(400);
    expect(tunedKeys(playback)).toEqual([at(4).itemKey, at(3).itemKey, at(4).itemKey]);
  });

  it('AC2: from another list it goes back to the channel whole, so Up then walks its own list', () => {
    const set = opened(2);
    const { model, playback, clock } = set;
    // Channel B chosen from another list over the video (US-21 plays it at once).
    const elsewhere = zapContextOf(liveChannels(9).slice(6), 1);
    const entries = elsewhere.zapList?.entries ?? [];
    void playback.play({ ...elsewhere, zapList: { listId: 'favourites', entries, index: 1 } });
    playback.playing();
    expect(model.lastWatched.get()).toMatchObject(named(2));
    model.zapBack('key');
    clock.advance(400);
    // The context it was watched with: its own list, at its own place.
    expect(playback.tuned[playback.tuned.length - 1]).toEqual(at(2));
    playback.playing();
    model.zap(1, 'key');
    clock.advance(400);
    expect(tunedKeys(playback)[playback.tuned.length - 1]).toBe(at(3).itemKey);
  });

  it('a second press before it settles comes back to the channel playing: nothing is tuned', () => {
    const set = opened(3);
    const { model, playback, clock } = set;
    zapOn(set);
    model.zapBack('key');
    model.zapBack('key');
    expect(model.banner.get()).toMatchObject(named(4));
    clock.advance(400);
    expect(tunedKeys(playback)).toEqual([at(4).itemKey]);
    expect(model.view.get()).toEqual({ s: 'playing', muted: false, paused: false });
  });

  it('a press while a zap waits goes back to the channel playing', () => {
    const set = opened(3);
    const { model, playback, clock } = set;
    model.zap(1, 'key');
    expect(model.lastWatched.get()).toMatchObject(named(3));
    expect(model.zapBack('key')).toBe(true);
    expect(model.banner.get()).toMatchObject(named(3));
    clock.advance(400);
    expect(playback.tuned).toEqual([]);
  });

  it('a key leaves the controls as they are; the button keeps them shown', () => {
    const set = opened(3);
    const { model, clock } = set;
    zapOn(set);
    clock.advance(5_000);
    expect(model.controls.get()).toBe(false);
    model.zapBack('key');
    expect(model.controls.get()).toBe(false);
    model.zapBack('button');
    expect(model.controls.get()).toBe(true);
  });

  it('a channel the controller remembers from an earlier player is never offered', () => {
    const first = opened(3);
    zapOn(first);
    first.model.dispose();
    // The same controller: it still knows channel 14 came before channel 15.
    const second = opened(0, { playback: first.playback, clock: first.clock });
    expect(second.model.lastWatched.get()).toBeNull();
    expect(second.model.zapBack('key')).toBe(false);
    expect(first.playback.previousChannel).not.toHaveBeenCalled();
    zapOn(second);
    expect(second.model.lastWatched.get()).toMatchObject(named(0));
  });

  it('nothing after the screen left', () => {
    const set = opened(3);
    zapOn(set);
    set.model.dispose();
    expect(set.model.zapBack('button')).toBe(false);
    expect(set.playback.previousChannel).not.toHaveBeenCalled();
  });
});

describe('the info banner (US-23a; 05 §4.11.3)', () => {
  const list = liveChannels(6);

  /** Channel `index` of six, opened from its category. */
  function opened(index: number) {
    const ctx = zapContextOf(list, index);
    return setUp(list[index], { handoff: { ctx, channel: ctx } });
  }

  it('a channel opens: its banner at once, before the first frame, and 4 s once it plays', () => {
    const { model, playback, clock } = setUp(CHANNEL);
    expect(model.banner.get()).toMatchObject({ title: 'Channel 501', num: 7 });
    // Starting, however slow: it stays and names the channel.
    clock.advance(10_000);
    expect(model.banner.get()).not.toBeNull();
    playing(playback);
    clock.advance(BANNER_MS - 1);
    expect(model.banner.get()).not.toBeNull();
    clock.advance(1);
    expect(model.banner.get()).toBeNull();
  });

  it('a channel starts with its banner alone: the controls on demand (05 §4.11.6)', () => {
    const { model, playback } = setUp(CHANNEL);
    expect(model.controls.get()).toBe(false);
    playing(playback);
    expect(model.controls.get()).toBe(false);
    // A tap, a click, a moving mouse or another key brings them.
    model.show();
    expect(model.controls.get()).toBe(true);
    // A film still shows its title at once.
    expect(setUp(FILM).model.controls.get()).toBe(true);
  });

  it('a pause the platform made at the first frame shows the controls, with Play', () => {
    const { model, playback } = setUp(CHANNEL);
    playing(playback, { paused: true });
    expect(model.controls.get()).toBe(true);
  });

  it('a film has none, and its Play/Pause still pauses', () => {
    const { model, playback } = setUp(FILM);
    expect(model.banner.get()).toBeNull();
    playing(playback);
    model.togglePause();
    expect(model.banner.get()).toBeNull();
    expect(playback.togglePause).toHaveBeenCalledOnce();
  });

  it('Try again and Play again start the channel: the banner again', async () => {
    const { model, playback, clock } = setUp(CHANNEL);
    await Promise.resolve();
    playing(playback);
    clock.advance(BANNER_MS);
    playback.state.set({
      s: 'failed',
      ctx: contextOf(CHANNEL),
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    });
    // The failure's panel says it: no banner comes over it.
    expect(model.banner.get()).toBeNull();
    model.retry();
    expect(model.banner.get()).toMatchObject({ title: 'Channel 501' });
    playing(playback);
    clock.advance(BANNER_MS);
    await Promise.resolve();
    playback.banner.set(null);
    playback.state.set({ s: 'idle' });
    expect(model.view.get()).toEqual({ s: 'stopped' });
    model.retry();
    expect(model.banner.get()).toMatchObject({ title: 'Channel 501' });
  });

  it('live: Play/Pause, Play and Pause show the banner, never the controls, and pause nothing', () => {
    const { model, playback, clock } = setUp(CHANNEL);
    playing(playback);
    clock.advance(5_000);
    expect(model.controls.get()).toBe(false);
    expect(model.banner.get()).toBeNull();
    for (const press of [() => model.togglePause(), () => model.play(), () => model.pause()]) {
      press();
      expect(model.banner.get()).toMatchObject({ title: 'Channel 501' });
      expect(model.controls.get()).toBe(false);
      clock.advance(BANNER_MS);
      expect(model.banner.get()).toBeNull();
    }
    expect(playback.togglePause).not.toHaveBeenCalled();
    // A pause the platform made: Play/Pause resumes it, with the controls.
    playing(playback, { paused: true });
    model.togglePause();
    expect(playback.togglePause).toHaveBeenCalledOnce();
    expect(model.controls.get()).toBe(true);
  });

  it('live, while it reconnects: Play takes the platform’s pause away, Pause gives that one back (AND-04)', () => {
    const { model, playback } = setUp(CHANNEL);
    playing(playback, { paused: true });
    playback.state.set({ s: 'recovering', ctx: playback.last(), attempt: 1 });
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 1, paused: true });
    model.pause();
    expect(playback.togglePause).not.toHaveBeenCalled();
    model.play();
    expect(playback.togglePause).toHaveBeenCalledOnce();
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 1, paused: false });
    model.play();
    expect(playback.togglePause).toHaveBeenCalledOnce();
    model.pause();
    expect(playback.togglePause).toHaveBeenCalledTimes(2);
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 1, paused: true });
  });

  it('live, while a channel that played reconnects: nothing to play or to pause, as before', () => {
    const { model, playback } = setUp(CHANNEL);
    playing(playback);
    playback.state.set({ s: 'recovering', ctx: playback.last(), attempt: 1 });
    for (const press of [() => model.togglePause(), () => model.play(), () => model.pause()]) {
      press();
      expect(model.banner.get()).toMatchObject({ title: 'Channel 501' });
    }
    expect(playback.togglePause).not.toHaveBeenCalled();
    expect(model.view.get()).toEqual({ s: 'recovering', attempt: 1 });
  });

  it('leaves no timer behind: the banner’s and the controls’ go with the screen', () => {
    const { model, playback, clock } = opened(3);
    playing(playback);
    model.zap(1, 'key');
    expect(clock.pending()).toBeGreaterThan(0);
    model.dispose();
    expect(clock.pending()).toBe(0);
  });
});
