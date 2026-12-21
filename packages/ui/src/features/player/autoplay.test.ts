// Autoplay next episode (US-35; ./autoplay.ts): the card in the last 15 s or at the end, its 10-s
// countdown, what holds it and what takes it away, Play now, Cancel, the setting, and "Still
// watching?" after three episodes that started by themselves. A manual Clock: no test sleeps.
import type { NextUp } from '@salon/core/app';
import type { ItemKey } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import {
  ANSWER_MS,
  CARD_WINDOW_SEC,
  COUNTDOWN_SEC,
  createAutoplay,
  UNATTENDED_MAX,
} from './autoplay.ts';
import type { PlayerTime, PlayerView } from './player-model.ts';
import { manualClock } from './test-support.tsx';

const PLAYING: PlayerView = { s: 'playing', muted: false, paused: false };
const PAUSED: PlayerView = { s: 'playing', muted: false, paused: true };
const ENDED: PlayerView = { s: 'stopped', ended: true };
const LENGTH = 2700;
const NEXT = {} as NextUp;

function setUp(options: { readonly enabled?: boolean; readonly next?: NextUp | null } = {}) {
  const clock = manualClock();
  const view = writable<PlayerView>(PLAYING);
  const time = writable<PlayerTime>({
    position: 600,
    duration: LENGTH,
    buffered: 0,
    seeking: false,
  });
  const next = writable<NextUp | null>(options.next === undefined ? NEXT : options.next);
  const enabled = writable(options.enabled ?? true);
  let episode = 1;
  // As the model: the next episode is on screen at once, from its start.
  const playNext = vi.fn(() => {
    episode += 1;
    view.set({ s: 'starting' });
    time.set({ position: 0, duration: 0, buffered: 0, seeking: false });
  });
  const stop = vi.fn();
  const autoplay = createAutoplay({
    clock,
    view,
    time,
    next,
    enabled,
    episode: () => `episode-${String(episode)}` as ItemKey,
    playNext,
    stop,
  });
  const at = (position: number, seeking = false): void =>
    time.set({ position, duration: time.get().duration || LENGTH, buffered: 0, seeking });
  /** The episode on screen plays to its last seconds. */
  const nearEnd = (): void => {
    view.set(PLAYING);
    at(LENGTH - CARD_WINDOW_SEC);
  };
  return { autoplay, clock, view, time, next, enabled, playNext, stop, at, nearEnd };
}

describe('the card (AC1)', () => {
  it('comes in the last 15 s, counts 10 s down, then the next episode plays, asked for once', () => {
    const { autoplay, clock, at, playNext } = setUp();
    at(LENGTH - CARD_WINDOW_SEC - 1);
    expect(autoplay.card.get()).toBeNull();
    at(LENGTH - CARD_WINDOW_SEC);
    expect(autoplay.card.get()).toBe(COUNTDOWN_SEC);
    clock.advance(3_000);
    expect(autoplay.card.get()).toBe(7);
    clock.advance(6_999);
    expect(playNext).not.toHaveBeenCalled();
    clock.advance(1);
    expect(playNext).toHaveBeenCalledOnce();
    expect(autoplay.card.get()).toBeNull();
    expect(clock.pending()).toBe(0);
  });

  it('at the end when the length isn’t known, or the episode is shorter than a minute', () => {
    for (const duration of [0, 40]) {
      const { autoplay, view, time } = setUp();
      time.set({ position: 39, duration, buffered: 0, seeking: false });
      expect(autoplay.card.get()).toBeNull();
      view.set(ENDED);
      expect(autoplay.card.get()).toBe(COUNTDOWN_SEC);
    }
  });

  it('goes on through the episode’s end, never twice', () => {
    const { autoplay, clock, view, nearEnd, playNext } = setUp();
    nearEnd();
    clock.advance(4_000);
    view.set(ENDED);
    expect(autoplay.card.get()).toBe(6);
    clock.advance(6_000);
    expect(playNext).toHaveBeenCalledOnce();
  });

  it('none after the last episode, with the setting off, or after a stop from elsewhere', () => {
    const last = setUp({ next: null });
    last.nearEnd();
    expect(last.autoplay.card.get()).toBeNull();
    const off = setUp({ enabled: false });
    off.nearEnd();
    off.view.set(ENDED);
    expect(off.autoplay.card.get()).toBeNull();
    const hidden = setUp();
    hidden.view.set({ s: 'stopped' });
    expect(hidden.autoplay.card.get()).toBeNull();
  });

  it('the setting turned off takes it away', () => {
    const { autoplay, enabled, nearEnd, clock } = setUp();
    nearEnd();
    enabled.set(false);
    expect(autoplay.card.get()).toBeNull();
    expect(clock.pending()).toBe(0);
  });
});

describe('what holds it, and what takes it away', () => {
  it('a pause and a stream opening again hold the countdown', () => {
    const { autoplay, clock, view, nearEnd } = setUp();
    nearEnd();
    clock.advance(2_000);
    view.set(PAUSED);
    clock.advance(60_000);
    expect(autoplay.card.get()).toBe(8);
    view.set(PLAYING);
    clock.advance(1_000);
    expect(autoplay.card.get()).toBe(7);
    view.set({ ...PLAYING, buffering: true });
    clock.advance(60_000);
    expect(autoplay.card.get()).toBe(7);
  });

  it('never comes in while a seek is chosen; seeking back out of the last 15 s takes it away', () => {
    const { autoplay, clock, at, playNext } = setUp();
    at(LENGTH - 5, true);
    expect(autoplay.card.get()).toBeNull();
    at(LENGTH - 5);
    expect(autoplay.card.get()).toBe(COUNTDOWN_SEC);
    clock.advance(2_000);
    at(LENGTH - 8, true);
    clock.advance(5_000);
    expect(autoplay.card.get()).toBe(8);
    at(LENGTH - 60);
    expect(autoplay.card.get()).toBeNull();
    // Its end comes again: a whole countdown.
    at(LENGTH - 10);
    expect(autoplay.card.get()).toBe(COUNTDOWN_SEC);
    expect(playNext).not.toHaveBeenCalled();
  });

  it('Cancel stays on the episode, its end included; Back again leaves', () => {
    const { autoplay, clock, view, nearEnd, at, playNext } = setUp();
    nearEnd();
    expect(autoplay.cancel()).toBe(true);
    expect(autoplay.card.get()).toBeNull();
    expect(autoplay.cancel()).toBe(false);
    at(LENGTH - 2);
    view.set(ENDED);
    clock.advance(60_000);
    expect(autoplay.card.get()).toBeNull();
    expect(playNext).not.toHaveBeenCalled();
  });

  it('cancelled, then seeked back into the episode: its end offers the next one again', () => {
    const { autoplay, nearEnd, at } = setUp();
    nearEnd();
    autoplay.cancel();
    at(600);
    nearEnd();
    expect(autoplay.card.get()).toBe(COUNTDOWN_SEC);
  });

  it('Play now starts it at once; nothing without a card', () => {
    const { autoplay, clock, nearEnd, playNext } = setUp();
    autoplay.playNow();
    expect(playNext).not.toHaveBeenCalled();
    nearEnd();
    autoplay.playNow();
    expect(playNext).toHaveBeenCalledOnce();
    clock.advance(60_000);
    expect(playNext).toHaveBeenCalledOnce();
  });

  it('the screen closes: no timer is left', () => {
    const { autoplay, clock, nearEnd } = setUp();
    nearEnd();
    autoplay.dispose();
    expect(clock.pending()).toBe(0);
    expect(autoplay.card.get()).toBeNull();
  });
});

describe('"Still watching?" (AC3)', () => {
  /** `UNATTENDED_MAX` episodes start by themselves; the one now on screen reaches its end. */
  function unattended() {
    const all = setUp();
    for (let i = 0; i < UNATTENDED_MAX; i++) {
      all.nearEnd();
      all.clock.advance(COUNTDOWN_SEC * 1_000);
    }
    expect(all.playNext).toHaveBeenCalledTimes(UNATTENDED_MAX);
    return all;
  }

  it('after three in a row it asks instead of the card; Continue plays on, and counts again', () => {
    const { autoplay, clock, nearEnd, playNext } = unattended();
    nearEnd();
    expect(autoplay.card.get()).toBeNull();
    expect(autoplay.asked.get()).toEqual({ deadline: clock.monotonic() + ANSWER_MS });
    clock.advance(20_000);
    expect(playNext).toHaveBeenCalledTimes(UNATTENDED_MAX);
    autoplay.answer(true);
    expect(autoplay.asked.get()).toBeNull();
    expect(playNext).toHaveBeenCalledTimes(UNATTENDED_MAX + 1);
    nearEnd();
    expect(autoplay.card.get()).toBe(COUNTDOWN_SEC);
  });

  it('no answer in 60 s: the playback stops, and nothing starts', () => {
    const { autoplay, clock, nearEnd, playNext, stop } = unattended();
    nearEnd();
    clock.advance(ANSWER_MS - 1);
    expect(stop).not.toHaveBeenCalled();
    clock.advance(1);
    expect(stop).toHaveBeenCalledOnce();
    expect(autoplay.asked.get()).toBeNull();
    clock.advance(600_000);
    expect(playNext).toHaveBeenCalledTimes(UNATTENDED_MAX);
  });

  it('Back answers it too, and stays on the episode', () => {
    const { autoplay, clock, view, nearEnd, playNext, stop } = unattended();
    nearEnd();
    autoplay.answer(false);
    view.set(ENDED);
    clock.advance(600_000);
    expect(playNext).toHaveBeenCalledTimes(UNATTENDED_MAX);
    expect(stop).not.toHaveBeenCalled();
    expect(autoplay.card.get()).toBeNull();
  });

  it('another episode on screen: the question goes, and its 60 s never stop that one', () => {
    const { autoplay, clock, view, at, nearEnd, playNext, stop } = unattended();
    nearEnd();
    clock.advance(20_000);
    // The episode it is about plays to its end: the question stays.
    at(LENGTH - 1);
    view.set(ENDED);
    expect(autoplay.asked.get()).not.toBeNull();
    // Next episode, chosen on the player while the question waits.
    autoplay.input();
    playNext();
    expect(autoplay.asked.get()).toBeNull();
    view.set(PLAYING);
    at(30);
    clock.advance(ANSWER_MS);
    expect(stop).not.toHaveBeenCalled();
    expect(clock.pending()).toBe(0);
    // Its own end has a card again.
    nearEnd();
    expect(autoplay.card.get()).toBe(COUNTDOWN_SEC);
  });

  it('asked once an episode, even when its place moves back while the question waits', () => {
    const { clock, at, nearEnd, stop } = unattended();
    nearEnd();
    clock.advance(20_000);
    at(600);
    nearEnd();
    expect(clock.pending()).toBe(1);
    clock.advance(ANSWER_MS - 20_000);
    expect(stop).toHaveBeenCalledOnce();
  });

  it('any input starts the count again: the fourth has its card', () => {
    const { autoplay, nearEnd } = unattended();
    autoplay.input();
    nearEnd();
    expect(autoplay.asked.get()).toBeNull();
    expect(autoplay.card.get()).toBe(COUNTDOWN_SEC);
  });
});
