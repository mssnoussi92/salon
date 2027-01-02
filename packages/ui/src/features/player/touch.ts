// The player's touch gestures (US-42c; OD-14 item 2): the recognizer (./gestures.ts) wired to the
// model, and what the screen shows of them, each fading out after a moment: the double-tap's
// "+20 s" on its side, kept while a further tap still adds to it, and the volume bar, kept a second
// after the finger lifts. A double-tap or a volume swipe hides the controls first, so the feedback
// shows on a clear picture (YouTube's way); a zap swipe leaves them as the keys do, and the banner
// names the channel (US-23a). The model makes one in touch mode only.
// The "+20 s" says how far the head really went (CHORE-PLAYER-12): a double-tap held at the film's
// start or end adds what it could, and one that moved nothing says nothing. While a slow double-tap
// may still come after a side tap (./gestures.ts), `settling` is true: the screen keeps the controls
// that tap showed from taking a tap, so the second tap comes to the picture.
// A part that only a touch device loads, with the player's screen, which waits for it (./parts.ts,
// CHORE-SIZE-18): the first touch has it.
import { writable, type Clock, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import {
  createGestureRecognizer,
  SEEK_RUN_MS,
  type GestureOffers,
  type GestureRecognizer,
} from './gestures.ts';

/** The volume bar stays this long after the finger lifts. */
export const VOLUME_BAR_MS = 1_000;

/** The double-tap's feedback on its side: "+20 s". */
export interface SeekFeedback {
  /** −1 the left third, 1 the right one. */
  readonly direction: 1 | -1;
  /** This run's seconds so far: 10, 20, 30… */
  readonly seconds: number;
  /** False while it fades out. */
  readonly shown: boolean;
}

/** The volume bar while a swipe sets it. */
export interface VolumeFeedback {
  /** 0 to 1. */
  readonly level: number;
  /** False while it fades out. */
  readonly shown: boolean;
}

export interface PlayerTouch {
  /** The picture's touch pointers go here. */
  readonly gestures: GestureRecognizer;
  /** The double-tap's feedback, from its first one on; null before. */
  readonly seek: ReadableStore<SeekFeedback | null>;
  /** The volume bar, from the first volume swipe on; null before. */
  readonly volume: ReadableStore<VolumeFeedback | null>;
  /**
   * A side tap ran single and a second tap there may still make a slow double-tap (at most
   * SEEK_RUN_MS − DOUBLE_TAP_MS, 400 ms): the controls take no tap meanwhile.
   */
  readonly settling: ReadableStore<boolean>;
  dispose(): void;
}

/** What the model gives its touch gestures. */
export interface TouchHost {
  readonly clock: Clock;
  /** What the picture offers now: a film to seek, a volume to set, a list to zap through. */
  offers(): GestureOffers;
  /**
   * A tap on the picture, as a click is (show or hide the controls, the sound, the list): one the
   * recognizer read itself, a side tap that waited for a double-tap.
   */
  tap(): void;
  /**
   * The head moves 10 s that way through −10 s and +10 s's path (the seek 500 ms after the last
   * tap), the controls hidden: the seconds it really moved, kept between the film's start and end.
   * Null when nothing can seek now (and nothing changes).
   */
  nudge(direction: 1 | -1): number | null;
  /** A new level; `done` when the finger lifts, inside its gesture (the sound may come on). */
  setVolume(level: number, done: boolean): void;
  hideControls(): void;
  /**
   * A drag in the low part of the picture: the controls come, and the time is `share` of the film further
   * than it was at its start; the seek when the finger lifts, none when it is taken away.
   */
  drag(share: number, phase: 'start' | 'move' | 'end' | 'cancel'): void;
  /** The next (1) or previous (−1) channel, through the zapper (the banner at once), or film. */
  zap(step: 1 | -1): void;
}

export function createPlayerTouch(host: TouchHost): PlayerTouch {
  const { clock } = host;
  const seek = writable<SeekFeedback | null>(null);
  const volume = writable<VolumeFeedback | null>(null);
  const settling = writable(false);
  let seekTimer: Unsubscribe | undefined;
  let volumeTimer: Unsubscribe | undefined;
  let settleTimer: Unsubscribe | undefined;
  /** The controls take no tap for `ms` from now; none at 0. */
  const settle = (ms: number): void => {
    settleTimer?.();
    settleTimer = ms > 0 ? clock.after(ms, () => settling.set(false)) : undefined;
    settling.set(ms > 0);
  };
  const gestures = createGestureRecognizer(clock, {
    offers: () => host.offers(),
    tap(slowMs) {
      // Before the tap shows the controls, so they never take a tap meanwhile.
      settle(slowMs);
      host.tap();
    },
    seek(direction) {
      settle(0);
      const moved = host.nudge(direction);
      if (moved === null) return;
      // Whole seconds on its side: less than 10 at the film's start or end, 0 there once held.
      const seconds = Math.max(0, Math.round(moved * direction));
      const now = seek.get();
      const going = now !== null && now.shown && now.direction === direction;
      if (seconds === 0 && !going) return;
      seek.set({ direction, seconds: going ? now.seconds + seconds : seconds, shown: true });
      seekTimer?.();
      seekTimer = clock.after(SEEK_RUN_MS, () => {
        const last = seek.get();
        if (last !== null) seek.set({ ...last, shown: false });
      });
    },
    volume(level, phase) {
      if (phase === 'start') {
        settle(0);
        host.hideControls();
      }
      host.setVolume(level, phase === 'end');
      volume.set({ level, shown: true });
      volumeTimer?.();
      volumeTimer =
        phase === 'end'
          ? clock.after(VOLUME_BAR_MS, () => volume.set({ level, shown: false }))
          : undefined;
    },
    zap: (step) => host.zap(step),
    scrub(share, phase) {
      // The bar comes up under the finger that holds it: nothing waits for a second tap.
      if (phase === 'start') settle(0);
      host.drag(share, phase);
    },
  });
  return {
    gestures,
    seek,
    volume,
    settling,
    dispose() {
      seekTimer?.();
      volumeTimer?.();
      settleTimer?.();
      gestures.dispose();
    },
  };
}
