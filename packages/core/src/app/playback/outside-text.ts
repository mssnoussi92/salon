// Subtitles from outside the stream (PLY-07a; OD-09 §2; DESIGN.md §10.2): a file from the device
// now, PLY-07b's online search later. The controller keeps them for one item, with their timing
// offset, and puts them on the engine at each first frame of that item: every load lets the old
// source go (a far seek's reopen, recovery's tries, the long-pause reload, Try again), and the
// engine's release takes its `<track>` away with it. Another item starting drops them. The engine
// side is an L7 extension of the frozen PlayerEngine (`OutsideTextEngine`), feature-checked as
// `SeekInPlace` is; the player reaches this side through `outsideSubtitlesOf`. Held in memory only:
// nothing here is stored, and the only log line names no file and no words.
import type { ItemKey } from '../../domain/index.ts';
import {
  writable,
  type Logger,
  type PlaybackController,
  type PlaybackTrack,
  type PlayerEngine,
} from '../../ports/index.ts';
import type { OutsideTextPart } from './internal.ts';
import { toWebVtt } from './subtitles.ts';
import {
  OUTSIDE_OFFSET_MAX_SEC,
  OUTSIDE_TEXT_ID,
  type OutsideSubtitles,
  type OutsideSubtitlesControl,
  type OutsideTextEngine,
  type OutsideTextState,
} from './types.ts';

/** The engine's side of the outside subtitles, when it has the extension. */
function extensionOf(engine: PlayerEngine): OutsideTextEngine | null {
  const set = (engine as Partial<OutsideTextEngine>).setOutsideText;
  return typeof set === 'function' ? (engine as PlayerEngine & OutsideTextEngine) : null;
}

/**
 * The player's way to the outside subtitles: the controller handle has them (an L7 extension of the
 * frozen `PlaybackController`), a stand-in may not. Null when `playback` can't take them.
 */
export function outsideSubtitlesOf(playback: PlaybackController): OutsideSubtitlesControl | null {
  const control = playback as PlaybackController & Partial<OutsideSubtitlesControl>;
  return typeof control.addSubtitles === 'function' &&
    typeof control.shiftSubtitles === 'function' &&
    control.outsideText !== undefined
    ? (control as PlaybackController & OutsideSubtitlesControl)
    : null;
}

/** To the millisecond, within the bounds: steps of 0.5 s add up exactly, others don't drift. */
function offsetOf(sec: number): number {
  const ms = Math.round(sec * 1000);
  // Never −0: it would read "−0 s".
  const rounded = ms === 0 ? 0 : ms / 1000;
  return Math.max(-OUTSIDE_OFFSET_MAX_SEC, Math.min(OUTSIDE_OFFSET_MAX_SEC, rounded));
}

export function createOutsideText(deps: { readonly log: Logger }): OutsideTextPart {
  const { log } = deps;
  const store = writable<OutsideTextState | null>(null);
  let item: ItemKey | null = null;
  let subtitles: OutsideSubtitles | null = null;
  let track: PlaybackTrack | null = null;
  let offset = 0;
  let on = false;
  /** The WebVTT text for `offset`, made once per file and offset. */
  let vtt: string | null = null;
  /** The engine they are on, from a first frame of their item until that engine's release. */
  let engine: OutsideTextEngine | null = null;
  /** The item that engine's source plays: subtitles of another never go on it. */
  let engineItem: ItemKey | null = null;

  const publish = (): void => {
    store.set(
      subtitles === null || track === null
        ? null
        : { track, source: subtitles.source, offsetSec: offset },
    );
  };

  /** The engine gets them as they are now. An engine that throws is logged, never fatal. */
  const push = (): void => {
    if (engine === null || subtitles === null || engineItem !== item) return;
    vtt ??= toWebVtt(subtitles.cues, offset);
    try {
      engine.setOutsideText({ vtt, label: subtitles.label, showing: on });
    } catch {
      log.warn('playback: outside subtitles not shown');
    }
  };

  const drop = (): void => {
    if (subtitles === null) return;
    try {
      if (engineItem === item) engine?.setOutsideText(null);
    } catch {
      log.warn('playback: outside subtitles not shown');
    }
    item = null;
    subtitles = null;
    track = null;
    vtt = null;
    offset = 0;
    on = false;
    publish();
  };

  return {
    store,
    track: () => track,
    showing: () => subtitles !== null && on,
    canShow: (candidate) => extensionOf(candidate) !== null,
    set(itemKey, next) {
      item = itemKey;
      subtitles = next;
      track = {
        id: OUTSIDE_TEXT_ID,
        kind: 'text',
        ...(next.label === '' ? {} : { label: next.label }),
      };
      offset = 0;
      on = true;
      vtt = null;
      publish();
      push();
    },
    show(next) {
      if (subtitles === null || on === next) return;
      on = next;
      push();
    },
    shift(deltaSec) {
      const next = offsetOf(offset + deltaSec);
      if (subtitles === null || next === offset) return;
      offset = next;
      vtt = null;
      publish();
      push();
    },
    follow(ctx) {
      if (item !== null && ctx.itemKey !== item) drop();
    },
    drop,
    attach(candidate, ctx) {
      engine = extensionOf(candidate);
      engineItem = ctx.itemKey;
      if (item !== null && ctx.itemKey !== item) drop();
      else push();
    },
    detach(candidate) {
      if (engine === null || extensionOf(candidate) !== engine) return;
      engine = null;
      engineItem = null;
    },
  };
}
