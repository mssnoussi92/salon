// Zapping (DESIGN.md §8; US-20, US-22, US-23): the banner, set synchronously on each press; the
// settle delay, so only the last target is tuned; the previous-channel history. The zapper never
// loads anything itself: when the delay ends it hands the target to the controller (`commit`).
import { toAppError, type Programme } from '../../domain/index.ts';
import type { ChannelBanner, Clock, Logger, PlayContext, Unsubscribe } from '../../ports/index.ts';
import { writable } from '../../ports/index.ts';
import type { Zapper, ZapperDeps } from './internal.ts';
import type { NowNextLookup } from './types.ts';
import { bannerOf, zapTarget } from './zap.ts';

/** The same channel of the same account: ItemKey names the library, so that is enough. */
export const sameChannel = (a: PlayContext, b: PlayContext): boolean =>
  a.accountId === b.accountId && a.itemKey === b.itemKey;

const isLive = (ctx: PlayContext): boolean => ctx.item.kind === 'live';

export function createZapper(
  deps: ZapperDeps & {
    readonly clock: Clock;
    readonly log: Logger;
    readonly settleMs: number;
    readonly nowNext?: NowNextLookup;
  },
): Zapper {
  const { clock, log, nowNext } = deps;
  const banner = writable<ChannelBanner | null>(null);
  let pending: PlayContext | null = null;
  let lastPress = 0;
  let settle: Unsubscribe | null = null;
  let lookup: AbortController | null = null;
  /** Live contexts that reached `starting` (US-22): the one before, and the one now. */
  let previous: PlayContext | null = null;
  let current: PlayContext | null = null;

  function show(ctx: PlayContext | null): void {
    lookup?.abort();
    lookup = null;
    if (ctx === null || !isLive(ctx)) {
      banner.set(null);
      return;
    }
    const shown = bannerOf(ctx);
    banner.set(shown);
    if (nowNext === undefined) return;
    const ask = new AbortController();
    lookup = ask;
    new Promise<readonly Programme[]>((resolve) => {
      resolve(nowNext(ctx.item, ask.signal));
    }).then(
      (programmes) => {
        if (banner.get() === shown && programmes.length > 0) {
          banner.set({ ...shown, nowNext: programmes });
        }
      },
      (caught: unknown) => {
        // US-23 AC3: no now/next is not an error the user sees.
        if (!ask.signal.aborted) {
          log.debug('banner: now/next failed', { code: toAppError(caught, 'load-epg').code });
        }
      },
    );
  }

  function cancelSettle(): void {
    settle?.();
    settle = null;
  }

  function fire(target: PlayContext): void {
    settle = null;
    pending = null;
    const playing = deps.playing();
    // A burst that came back to the channel playing: nothing to request (US-20 AC3).
    if (playing !== null && sameChannel(playing, target)) return;
    deps.commit(target, { input: lastPress, settled: clock.monotonic() });
  }

  function aim(target: PlayContext, at: number): void {
    deps.abortUnwatched();
    pending = target;
    lastPress = at;
    show(target);
    cancelSettle();
    settle = clock.after(deps.settleMs, () => {
      fire(target);
    });
  }

  return {
    banner,
    show,
    step(step, at) {
      const base = pending ?? deps.current();
      const target = base === null ? null : zapTarget(base, step);
      if (target === null) return false;
      aim(target, at);
      return true;
    },
    previous(at) {
      const base = pending ?? deps.current();
      if (base === null || !isLive(base)) return false;
      const target = current !== null && sameChannel(base, current) ? previous : current;
      if (target === null) return false;
      aim(target, at);
      return true;
    },
    tuned(ctx) {
      if (!isLive(ctx)) return;
      if (current === null || !sameChannel(current, ctx)) previous = current;
      current = ctx;
    },
    cancel() {
      cancelSettle();
      pending = null;
    },
    dispose() {
      cancelSettle();
      pending = null;
      lookup?.abort();
      lookup = null;
    },
  };
}
