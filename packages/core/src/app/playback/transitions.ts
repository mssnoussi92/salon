// The US-47 state machine as data (PLY-01a; PRD US-47 state diagram; ADR-0005 §1; DESIGN.md §4).
// DESIGN.md §4.2 shows the same rows as a table; this file is the source of truth. The controller
// writes every state change through one function that checks `canTransition` (04 §6.7: "state
// machines are table-tested"). Rows marked PLY-01b are recovery's and the long-pause reload's
// (DESIGN.md §7.1, §7.3), T21 is BUG-SEEK-1's far seek; `item` says which item brought each row.
import { RELEASE_REASONS, type PlaybackState, type ReleaseReason } from '../../ports/index.ts';

export type StateName = PlaybackState['s'];

export const STATE_NAMES = [
  'idle',
  'starting',
  'playing',
  'recovering',
  'releasing',
  'failed',
] as const satisfies readonly StateName[];

export interface TransitionRow {
  /** `T1` ... as DESIGN.md §4.2 numbers them. */
  readonly id: string;
  readonly from: StateName;
  readonly to: StateName;
  /** What causes it. */
  readonly on: string;
  /** A row into `releasing`: the reasons it may carry. Absent: any. */
  readonly reasons?: readonly ReleaseReason[];
  readonly item: 'PLY-01a' | 'PLY-01b' | 'BUG-SEEK-1';
}

/**
 * `ended` comes only from a playing VOD stream: never from starting or recovering, and never in
 * place of a release under way (a `stop('ended')` then keeps the reason it has). Marked pure so
 * that a bundle which doesn't use the table drops it.
 */
const NOT_ENDED: readonly ReleaseReason[] = /* @__PURE__ */ RELEASE_REASONS.filter(
  (r) => r !== 'ended',
);

export const TRANSITIONS: readonly TransitionRow[] = [
  {
    id: 'T1',
    from: 'idle',
    to: 'starting',
    on: 'play(), a settled zap or previous channel: URL resolved, routes known, lease granted',
    item: 'PLY-01a',
  },
  {
    id: 'T2',
    from: 'idle',
    to: 'failed',
    on: 'play() found no URL or no in-app route: nothing was requested',
    item: 'PLY-01a',
  },
  {
    id: 'T3',
    from: 'idle',
    to: 'idle',
    on: 'stop() with nothing playing (an external holder is let go)',
    item: 'PLY-01a',
  },
  {
    id: 'T4',
    from: 'starting',
    to: 'starting',
    on: 'format or CORS error: the next in-app route, once; blocked: the same route muted, once; play() of the live channel being started adopts its context',
    item: 'PLY-01a',
  },
  {
    id: 'T5',
    from: 'starting',
    to: 'playing',
    on: 'load() resolved: the first frame',
    item: 'PLY-01a',
  },
  {
    id: 'T6',
    from: 'starting',
    to: 'releasing',
    on: 'stop(), page hidden, a newer play(), a zap press, a load failure or the start timeout (error)',
    reasons: NOT_ENDED,
    item: 'PLY-01a',
  },
  {
    id: 'T7',
    from: 'playing',
    to: 'playing',
    on: 'engine pause or playing, unmute(), play() of the live channel already playing',
    item: 'PLY-01a',
  },
  {
    id: 'T8',
    from: 'playing',
    to: 'releasing',
    on: 'stop(), page hidden, a settled zap, a newer play(), a zap press while a newer attempt resolves, ended (VOD), an engine error, external, idle timeout',
    item: 'PLY-01a',
  },
  {
    id: 'T9',
    from: 'playing',
    to: 'recovering',
    on: 'a stall over 8 s live or 10 s VOD, an engine error, or a live stream ended: try 1 after 1 s',
    item: 'PLY-01b',
  },
  {
    id: 'T10',
    from: 'playing',
    to: 'starting',
    on: 'Play after a pause over 5 min (VOD): reload at the paused position (US-46 AC2); since BUG-SEEK-1 also a far seek, or an error or long stall just after a seek (VOD): reload at that place',
    item: 'PLY-01b',
  },
  {
    id: 'T11',
    from: 'recovering',
    to: 'recovering',
    on: 'try n failed, n < 3: try n + 1 after 2 s, then 4 s',
    item: 'PLY-01b',
  },
  {
    id: 'T12',
    from: 'recovering',
    to: 'playing',
    on: 'a try’s load() resolved',
    item: 'PLY-01b',
  },
  {
    id: 'T13',
    from: 'recovering',
    to: 'releasing',
    on: 'try 3 failed (error); a zap press, stop(), a newer play(), page hidden (US-24 AC3)',
    reasons: NOT_ENDED,
    item: 'PLY-01b',
  },
  {
    id: 'T14',
    from: 'releasing',
    to: 'releasing',
    on: 'stop() while a release runs: the newer reason',
    reasons: NOT_ENDED,
    item: 'PLY-01a',
  },
  {
    id: 'T15',
    from: 'releasing',
    to: 'idle',
    on: 'the detach resolved and no newer attempt waits',
    item: 'PLY-01a',
  },
  {
    id: 'T16',
    from: 'releasing',
    to: 'starting',
    on: 'the newer attempt’s lease is granted after the detach',
    item: 'PLY-01a',
  },
  {
    id: 'T17',
    from: 'releasing',
    to: 'failed',
    on: 'released for an error, then classified (03 §6.3); or the newer attempt found no URL or route',
    item: 'PLY-01a',
  },
  {
    id: 'T18',
    from: 'failed',
    to: 'starting',
    on: 'play(), Retry, a settled zap (Next channel)',
    item: 'PLY-01a',
  },
  {
    id: 'T19',
    from: 'failed',
    to: 'failed',
    on: 'play() found no URL or no in-app route again',
    item: 'PLY-01a',
  },
  {
    id: 'T20',
    from: 'failed',
    to: 'idle',
    on: 'stop(), the lease already free, but the page hidden or another app given the item (BUG-PLY-12); a play() of another item while hidden',
    item: 'PLY-01a',
  },
  {
    id: 'T21',
    from: 'starting',
    to: 'recovering',
    on: 'a far seek’s reopen gave no first frame: recovery’s tries at the seek’s place',
    item: 'BUG-SEEK-1',
  },
];

/** True when some row allows `from` → `to`, with the release reason the row allows. */
export function canTransition(from: PlaybackState, to: PlaybackState): boolean {
  return TRANSITIONS.some(
    (row) =>
      row.from === from.s &&
      row.to === to.s &&
      (row.reasons === undefined || (to.s === 'releasing' && row.reasons.includes(to.reason))),
  );
}
