// Autoplay next episode (US-35, SER-04, SER-05; 05 §4.11.2): the card at the end of an episode, its
// countdown, and "Still watching?" after three episodes that started by themselves. Framework-free,
// on the app's Clock; the model says what is on screen and plays the next episode, through the
// controller's lease and at zero only (AC4: no URL is asked for before).
// - The card shows in the last 15 s, when the length is known, or once the episode ended, and
//   counts 10 s down. It holds while the episode is paused, opens again at a place or is being
//   seeked, and never comes in while a seek is chosen; seeking back out of the last 15 s takes it
//   away. Other keys leave the countdown as it is.
// - Play now starts the next episode at once. Cancel and Back stay on the episode: its end then
//   shows the panel, as with the setting off (AC2).
// - The third episode in a row that started by itself, with no input since, is the last one: the
//   card's place goes to "Still watching?" (AC3). Continue plays on; Back stays on the episode; with
//   no answer in 60 s the playback stops and its connection is let go. The question is about the
//   episode whose end asked it: another one on screen takes it and its 60 s away, so they never
//   stop an episode someone chose.
import type { NextUp } from '@salon/core/app';
import type { ItemKey } from '@salon/core/domain';
import {
  writable,
  type Clock,
  type ReadableStore,
  type StillWatching,
  type Unsubscribe,
} from '@salon/core/ports';

/** What it reads of the screen's `PlayerView`: playing (paused, opening again), ended, or not. */
type EpisodeView =
  | { readonly s: 'playing'; readonly paused: boolean; readonly buffering?: true }
  | { readonly s: 'stopped'; readonly ended?: true }
  | { readonly s: 'starting' | 'recovering' | 'failed' };

/** What it reads of the seek bar's `PlayerTime`, in seconds. */
interface EpisodeTime {
  readonly position: number;
  /** 0 while the length isn't known. */
  readonly duration: number;
  /** A place is being chosen on the seek bar. */
  readonly seeking: boolean;
}

/** The card shows this long before the end (AC1). */
export const CARD_WINDOW_SEC = 15;
/** Its countdown (AC1). */
export const COUNTDOWN_SEC = 10;
/** A shorter episode has no last 15 s to speak of: its card waits for its end. */
const SHORT_SEC = 60;
/** Episodes that may start by themselves in a row with no input (AC3). */
export const UNATTENDED_MAX = 3;
/** "Still watching?" waits this long (AC3), as US-47's does. */
export const ANSWER_MS = 60_000;

export interface Autoplay {
  /** The seconds left on the card; null while it doesn't show. */
  readonly card: ReadableStore<number | null>;
  /** "Still watching?" is on screen until its deadline. */
  readonly asked: ReadableStore<StillWatching | null>;
  /** Someone is there: a key, a finger, the mouse. The episodes in a row count from here. */
  input(): void;
  /** The card's Play now. */
  playNow(): void;
  /** The card's Cancel, and Back while it shows: false when there was no card. */
  cancel(): boolean;
  /** An answer to "Still watching?": Continue plays the next episode, Back stays on this one. */
  answer(goOn: boolean): void;
  dispose(): void;
}

export function createAutoplay(host: {
  readonly clock: Clock;
  readonly view: ReadableStore<EpisodeView>;
  readonly time: ReadableStore<EpisodeTime>;
  readonly next: ReadableStore<NextUp | null>;
  /** Settings → Playback → Autoplay next episode (AC2). */
  readonly enabled: ReadableStore<boolean>;
  /** The episode on screen. */
  episode(): ItemKey;
  playNext(): void;
  /** Nobody answered: the playback stops, its connection with it. */
  stop(): void;
}): Autoplay {
  const { clock, view, time, next, enabled } = host;
  const card = writable<number | null>(null);
  const asked = writable<StillWatching | null>(null);
  /** The episode whose end was dealt with: played on, cancelled, or asked about. */
  let done: ItemKey | null = null;
  /** Episodes that started by themselves since the last input. */
  let unattended = 0;
  let tick: Unsubscribe | undefined;
  let answer: Unsubscribe | undefined;

  const hold = (): void => {
    tick?.();
    tick = undefined;
  };
  const close = (): void => {
    hold();
    card.set(null);
  };
  const go = (): void => {
    close();
    done = host.episode();
    host.playNext();
  };
  const count = (): void => {
    tick ??= clock.after(1_000, () => {
      tick = undefined;
      const left = (card.get() ?? 0) - 1;
      if (left > 0) {
        card.set(left);
        count();
        return;
      }
      unattended += 1;
      go();
    });
  };
  const stopAsking = (): void => {
    answer?.();
    answer = undefined;
    asked.set(null);
  };
  const ask = (): void => {
    done = host.episode();
    asked.set({ deadline: clock.monotonic() + ANSWER_MS });
    answer = clock.after(ANSWER_MS, () => {
      stopAsking();
      host.stop();
    });
  };

  function follow(): void {
    if (asked.get() !== null) {
      // `done` is the episode it is about: there it stays until its answer or its 60 s.
      if (done === host.episode()) return;
      stopAsking();
    }
    const now = view.get();
    const { position, duration, seeking } = time.get();
    const playing = now.s === 'playing' && now.buffering !== true ? now : null;
    const ended = now.s === 'stopped' && now.ended === true;
    const last =
      now.s === 'playing' && duration >= SHORT_SEC && duration - position <= CARD_WINDOW_SEC;
    // Back in the episode, away from its end: its end is still to come.
    if (playing !== null && !last && !seeking && done === host.episode()) done = null;
    if (!enabled.get() || next.get() === null || done === host.episode() || !(ended || last)) {
      close();
      return;
    }
    const free = playing !== null && !seeking;
    if (card.get() === null) {
      if (!ended && !free) return;
      if (unattended >= UNATTENDED_MAX) {
        ask();
        return;
      }
      card.set(COUNTDOWN_SEC);
    }
    if (ended || (free && !playing.paused)) count();
    else hold();
  }
  const stops = [view, time, next, enabled].map((store: ReadableStore<unknown>) =>
    store.subscribe(follow),
  );

  return {
    card,
    asked,
    input() {
      unattended = 0;
    },
    playNow() {
      if (card.get() === null) return;
      unattended = 0;
      go();
    },
    cancel() {
      if (card.get() === null) return false;
      unattended = 0;
      done = host.episode();
      close();
      return true;
    },
    answer(goOn) {
      if (asked.get() === null) return;
      unattended = 0;
      stopAsking();
      if (goOn) host.playNext();
    },
    dispose() {
      for (const stop of stops) stop();
      close();
      stopAsking();
    },
  };
}
