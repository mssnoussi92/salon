// Zapping in the player (US-20; 05 §4.11.3): what the screen shows of the PlaybackController's
// zapper (PLY-01a, DESIGN.md §8). The controller keeps the list, the settle delay and the one
// stream; this part follows it for the screen: the channel the top bar names, which moves with
// each press (the controller's banner, set within the press: US-20 AC3); the passive banner, shown
// for 4 s each time a channel starts or a zap is pressed, kept while the channel starts and for 4 s
// once it plays (US-23 AC1; 05 §4.11.6); and the context the player starts again on Try again, the
// last one tuned. It reads stores only, never a stream URL (AGENTS.md rule 12).
// Last channel (US-22; LIVE-05): the controller goes back to the channel watched before
// (`previousChannel()`, DESIGN.md §8.3), through the zap's path: the banner within the press, the
// stream let go before the next one is asked for. Its history is the controller's and has no read
// side, so this part keeps the same two places from the states it sees while the screen is open:
// what Last channel goes to now, for the button's name and whether Left does anything. Only the
// channels tuned while this screen is open count; the controller may remember one from an earlier
// player, which the screen never offers (the household's choices, the adult switch, may have
// changed since). A copy from another account (PLY-28, ADR-0020 §3.9) counts as the channel the
// person chose, as the controller's history counts it (`sameChosen`): it takes its failed origin's
// place, and Last channel goes to the channel before.
// A channel resumed without its list (US-16) has one once it is found (./list-behind.ts): the channel
// playing goes on in it with no new stream, and a press made before waits for it. What the controller
// keeps of the channel from before, a failure or the channel before this one, takes it at the next press.
import { bannerOf, chosenOf, contextAt, sameChosen, zapTarget } from '@salon/core/app';
import type { ItemKey } from '@salon/core/domain';
import {
  derived,
  writable,
  type ChannelBanner,
  type Clock,
  type PlaybackController,
  type PlaybackState,
  type PlayContext,
  type ReadableStore,
  type Unsubscribe,
  type ZapEntry,
} from '@salon/core/ports';
import type { ListBehind } from './list-behind.ts';
import type { Handoff } from './types.ts';

/** The banner shows this long after a press, and again once the channel plays (05 §4.11.3). */
export const BANNER_MS = 4_000;

/** The view's state, as the banner's timing reads it. */
type ViewState = 'starting' | 'playing' | 'recovering' | 'failed' | 'stopped';

/** The channels before and after the one on screen, in its list. */
export interface Beside {
  readonly up: ChannelBanner | null;
  readonly down: ChannelBanner | null;
}

export interface Zapping {
  /**
   * A live channel opened from a list of two or more, or whose list is looked for: the keys and ▲ ▼ step
   * through it.
   */
  readonly canZap: boolean;
  /** The channel the top bar names: the one handed over, then each press's target at once. */
  readonly channel: ReadableStore<ChannelBanner | null>;
  /** The passive banner while it shows, else null. It never takes the focus. */
  readonly banner: ReadableStore<ChannelBanner | null>;
  /**
   * The channel Last channel goes to now (US-22): the one tuned before the channel on screen, or,
   * while a press's channel waits, the one playing. Null for a film, and before a second channel.
   */
  readonly last: ReadableStore<ChannelBanner | null>;
  /**
   * The channels Up and Down lead to from the one on screen, in the list it plays from (UI-18; 05
   * §4.11.3): the table of the TV and the laptop names them. Null without a list.
   */
  readonly beside: ReadableStore<Beside>;
  /** The item this screen is on now: the handed-over one, then the last press's target. */
  mine(banner: ChannelBanner | null): ItemKey;
  /** The controller's banner is up: a zap is pending or tuning (stop() clears it, DESIGN.md §8.4). */
  aiming(banner: ChannelBanner | null): boolean;
  /** The context Try again and Play again start: the last one the controller tuned for us. */
  current(): PlayContext;
  /**
   * One press: the controller zaps and the banner shows; while the list is looked for, it waits with the
   * banner of the channel playing. False when there is no list.
   */
  zap(step: 1 | -1): boolean;
  /**
   * Last channel (US-22 AC1, AC2): the controller goes to `last`, with its own list, through the
   * settle delay as a zap does, and the banner shows. False when there is none.
   */
  back(): boolean;
  /**
   * The channel starts (the screen opens, Try again, Play again), or Play/Pause on live asks for it
   * (05 §4.11.3): the banner shows for 4 s, as after a press (US-23 AC1). Live only.
   */
  show(): void;
  /**
   * A channel chosen in the list over the video (US-21): played at once, as a settled zap is (the
   * controller lets the stream go before the next, or adopts the new list for the channel playing,
   * DESIGN.md §8.5), and the banner shows as after a press. Live only.
   */
  tune(ctx: PlayContext): void;
  /**
   * More channels joined the list `from` in the list over the video (CHORE-LIVE-15): the channel
   * playing goes on in `ctx`'s, the longer one, with no new stream (the controller adopts it,
   * DESIGN.md §8.5) and no banner. False, and nothing changes, unless `ctx`'s channel is the one
   * playing or starting, in `from`, with no press waiting.
   */
  relist(ctx: PlayContext, from: readonly ZapEntry[]): boolean;
  /**
   * The view moved on: the banner waits while the channel starts, then stays 4 s more. A stop names
   * the last channel tuned again (BUG-PLY-13).
   */
  follow(view: ViewState): void;
  dispose(): void;
}

const tuned = (state: PlaybackState): PlayContext | null =>
  state.s === 'starting' ||
  state.s === 'playing' ||
  state.s === 'recovering' ||
  state.s === 'failed'
    ? state.ctx
    : null;

/**
 * A live context the controller started (DESIGN.md §8.3: "updated when a context reaches
 * `starting`"): starting, or past it. A failure before its stream was asked for never started.
 */
const started = (state: PlaybackState): PlayContext | null =>
  (state.s === 'starting' || state.s === 'playing' || state.s === 'recovering') &&
  state.ctx.item.kind === 'live'
    ? state.ctx
    : null;

/** The controller's history as this screen saw it: the channel before, and the one now. */
interface History {
  readonly previous: PlayContext | null;
  readonly current: PlayContext | null;
}

/**
 * The history after `ctx` started: a new channel moves the one now back; the same chosen channel
 * (a copy of the one now included) is renewed, kept whole.
 */
function historyAfter(history: History, ctx: PlayContext): History {
  const { previous, current } = history;
  if (current !== null && sameChosen(current, ctx)) {
    return current === ctx ? history : { previous, current: ctx };
  }
  return { previous: current, current: ctx };
}

/**
 * Where Last channel goes from `on` (the channel a press aims at, else the one tuned): as the
 * controller works it out (DESIGN.md §8.3), the channel before when `on` is the one now (a copy
 * playing, or its origin's channel in the list), else the one now (a press that hasn't settled goes
 * back to the channel playing).
 */
function lastOf(on: ChannelBanner | null, history: History): ChannelBanner | null {
  const { previous, current } = history;
  if (on === null || current === null) return null;
  const now = on.itemKey === current.itemKey || on.itemKey === chosenOf(current).itemKey;
  const target = now ? previous : current;
  return target === null ? null : bannerOf(target);
}

/** A copy from another account as the channel it stands for (its origin), with its list. */
function chosenChannel(ctx: PlayContext): PlayContext {
  const { origin } = ctx;
  if (origin === undefined) return ctx;
  const { accountId, itemKey, item, langHint } = origin;
  return {
    accountId,
    itemKey,
    item,
    ...(langHint === undefined ? {} : { langHint }),
    ...(ctx.zapList === undefined ? {} : { zapList: ctx.zapList }),
  };
}

const NO_LIST: ReadableStore<null> = writable(null);

export function createZapping(deps: {
  readonly playback: PlaybackController;
  readonly clock: Clock;
  readonly item: PlayContext;
  readonly handoff: Handoff;
  /** The list of the channel handed over, when it came without one. */
  readonly behind?: ListBehind | null;
  /** A zap is about to go: nothing else is tried for the channel it leaves (`leaveRun`). */
  readonly onLeave?: () => void;
}): Zapping {
  const { playback, clock, item, handoff, behind = null, onLeave } = deps;
  const live = item.item.kind === 'live';
  const list = item.zapList;
  const canZap = live && (behind !== null || (list !== undefined && list.entries.length > 1));
  const found = behind?.list ?? NO_LIST;

  /** The channel handed over, a copy of it too, in the list found for it since. */
  const listed = (ctx: PlayContext): PlayContext => {
    const late = found.get();
    return late === null || ctx.zapList !== undefined || !sameChosen(ctx, item)
      ? ctx
      : { ...ctx, zapList: late };
  };

  const mine = (banner: ChannelBanner | null): ItemKey =>
    live && banner !== null ? banner.itemKey : item.itemKey;

  // The top bar's channel: the controller's banner while it has one, else the last tuned (after a
  // stop the channel stays named over "Playback stopped": `follow`).
  const channel = writable<ChannelBanner | null>(live ? bannerOf(item) : null);
  const stopChannel = playback.banner.subscribe((banner) => {
    if (live && banner !== null) channel.set(banner);
  });

  // The controller's history (US-22), from the channels started while this screen is open.
  const history = writable<History>({ previous: null, current: null });
  const stopHistory = playback.state.subscribe((state) => {
    const ctx = live ? started(state) : null;
    if (ctx !== null) history.set(historyAfter(history.get(), ctx));
  });
  const last = derived(
    [channel, history],
    ([on, seen]) => (live ? lastOf(on, seen) : null),
    // A new banner for the same channel (now/next came, a list adopted) changes nothing here.
    (a, b) => a?.itemKey === b?.itemKey,
  );

  // The last context the controller tuned for this screen's channel: what Try again plays.
  let current = item;
  const stopTuned = playback.state.subscribe((state) => {
    const ctx = tuned(state);
    if (!live || ctx === null || ctx.itemKey !== mine(playback.banner.get())) return;
    current = ctx;
    // Live TV lands on it after Back (05 §4.11.3): on the channel the person chose, a copy's
    // origin (US-65), which is in Live TV's own lists.
    handoff.channel = chosenChannel(ctx);
  });

  const beside = derived([channel, history, found], ([on]): Beside => {
    const ctx = listed(tuned(playback.state.get()) ?? current);
    const list = ctx.zapList;
    const index = list?.entries.findIndex((entry) => entry.itemKey === on?.itemKey) ?? -1;
    const from = index < 0 ? ctx : (contextAt(ctx, index) ?? ctx);
    const to = (step: 1 | -1): ChannelBanner | null => {
      const target = canZap ? zapTarget(from, step) : null;
      return target === null ? null : bannerOf(target);
    };
    return { up: to(1), down: to(-1) };
  });

  // The passive banner: on at a press or a start, off 4 s later, never while the channel starts.
  const shown = writable(false);
  let view: ViewState = 'starting';
  let since = 0;
  let timer: Unsubscribe | undefined;
  const cancel = (): void => {
    timer?.();
    timer = undefined;
  };
  const waits = (): boolean => view === 'starting' || view === 'recovering' || view === 'failed';
  const due = (): void => {
    timer = undefined;
    // Starting, reconnecting or failed: it stays and names the channel; `follow` re-arms it.
    if (waits()) return;
    const rest = since + BANNER_MS - clock.monotonic();
    if (rest > 0) timer = clock.after(rest, due);
    else shown.set(false);
  };
  const arm = (): void => {
    since = clock.monotonic();
    if (timer === undefined) timer = clock.after(BANNER_MS, due);
  };

  const reveal = (): void => {
    shown.set(true);
    arm();
  };

  /** The channel playing, or starting, goes on in the list found for it. False: another one is on, or none. */
  function joinFound(): boolean {
    const now = started(playback.state.get());
    if (now === null) return false;
    const next = listed(now);
    if (next !== now && playback.banner.get()?.itemKey === now.itemKey) void playback.play(next);
    return true;
  }
  const stopFound = found.subscribe(joinFound);

  function zapNow(step: 1 | -1): void {
    onLeave?.();
    const on = tuned(playback.state.get()) ?? current;
    const next = listed(on);
    if (next === on || joinFound()) {
      // The controller sets its banner within this call (US-20 AC3): the top bar follows it.
      playback.zap(step);
    } else {
      // Failed or stopped before its list was there: the controller has none to step through.
      const target = zapTarget(next, step);
      if (target !== null) void playback.play(target);
    }
    reveal();
  }

  return {
    canZap,
    channel,
    banner: derived([shown, channel], ([on, now]) => (on ? now : null)),
    last,
    beside,
    mine,
    aiming: (banner) => live && banner !== null,
    current: () => listed(current),
    zap(step) {
      if (!canZap) return false;
      // Another channel has been chosen since, with a list of its own.
      const hasList = (tuned(playback.state.get()) ?? current).zapList !== undefined;
      if (behind === null || hasList) zapNow(step);
      else {
        behind.whenThere(() => zapNow(step));
        if (found.get() === null) reveal();
      }
      return true;
    },
    back() {
      if (last.get() === null) return false;
      behind?.forget();
      // The controller sets its banner within this call, as for a zap (DESIGN.md §8.3, §8.4).
      playback.previousChannel();
      reveal();
      return true;
    },
    show() {
      if (live) reveal();
    },
    tune(ctx) {
      if (!live || ctx.item.kind !== 'live') return;
      behind?.forget();
      // `play()` never rejects (PlaybackController); it sets the banner within this call.
      void playback.play(ctx);
      reveal();
    },
    relist(ctx, from) {
      const now = started(playback.state.get());
      if (
        now === null ||
        now.accountId !== ctx.accountId ||
        now.itemKey !== ctx.itemKey ||
        now.zapList?.entries !== from ||
        playback.banner.get()?.itemKey !== ctx.itemKey
      ) {
        return false;
      }
      void playback.play(ctx);
      return true;
    },
    follow(next) {
      const before = view;
      view = next;
      // Stopped: the last channel tuned, which Play again starts and a zap steps from (DESIGN.md
      // §8.1), not a press's that never settled.
      if (next === 'stopped' && live) channel.set(bannerOf(current));
      if (!shown.get()) return;
      if (next === 'stopped') {
        cancel();
        shown.set(false);
      } else if (next === 'playing' && before !== 'playing') {
        // The channel plays: 4 s more with its picture (US-23 AC1: "each time a channel starts").
        cancel();
        arm();
      }
    },
    dispose() {
      cancel();
      stopFound();
      stopChannel();
      stopTuned();
      stopHistory();
    },
  };
}
