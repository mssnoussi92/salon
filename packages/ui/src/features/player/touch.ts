// The player's touch gestures (US-42c; OD-14 item 2): the recognizer (./gestures.ts) wired to the
// model, and what the screen shows of them, each fading out after a moment: the double-tap's
// "+20 s" on its side, kept while a further tap still adds to it, and the volume bar, kept a second
// after the finger lifts. A double-tap or a volume swipe hides the controls first, so the feedback
// shows on a clear picture (YouTube's way); a zap swipe leaves them as the keys do, and the banner
// names the channel (US-23a). The model makes one in touch mode only.
import { writable, type Clock, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import {
  createGestureRecognizer,
  SEEK_RUN_MS,
  type GestureOffers,
  type GestureRecognizer,
} from './gestures.ts';
import { SKIP_SEC } from './seek.ts';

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
   * The head moves `deltaSec` through −10 s and +10 s's path (the seek 500 ms after the last tap),
   * the controls hidden. False when nothing can seek now (and nothing changes).
   */
  nudge(deltaSec: number): boolean;
  /** A new level; `done` when the finger lifts, inside its gesture (the sound may come on). */
  setVolume(level: number, done: boolean): void;
  hideControls(): void;
  /** The next (1) or previous (−1) channel, through the zapper (the banner at once). */
  zap(step: 1 | -1): void;
}

export function createPlayerTouch(host: TouchHost): PlayerTouch {
  const { clock } = host;
  const seek = writable<SeekFeedback | null>(null);
  const volume = writable<VolumeFeedback | null>(null);
  let seekTimer: Unsubscribe | undefined;
  let volumeTimer: Unsubscribe | undefined;
  const gestures = createGestureRecognizer(clock, {
    offers: () => host.offers(),
    tap: () => host.tap(),
    seek(direction) {
      if (!host.nudge(direction * SKIP_SEC)) return;
      const now = seek.get();
      const going = now !== null && now.shown && now.direction === direction;
      seek.set({ direction, seconds: going ? now.seconds + SKIP_SEC : SKIP_SEC, shown: true });
      seekTimer?.();
      seekTimer = clock.after(SEEK_RUN_MS, () => {
        const last = seek.get();
        if (last !== null) seek.set({ ...last, shown: false });
      });
    },
    volume(level, phase) {
      if (phase === 'start') host.hideControls();
      host.setVolume(level, phase === 'end');
      volume.set({ level, shown: true });
      volumeTimer?.();
      volumeTimer =
        phase === 'end'
          ? clock.after(VOLUME_BAR_MS, () => volume.set({ level, shown: false }))
          : undefined;
    },
    zap: (step) => host.zap(step),
  });
  return {
    gestures,
    seek,
    volume,
    dispose() {
      seekTimer?.();
      volumeTimer?.();
      gestures.dispose();
    },
  };
}
