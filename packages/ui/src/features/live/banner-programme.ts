// The live banner's now/next (US-23b; PRD US-23 AC2, AC4; 05 §4.11.3): the PlaybackController's
// `nowNext` seam (core/app/playback DESIGN.md §8), bound by the root. A file of its own: the lists'
// programmes (./now-next.ts) load with the screens that draw them (CHORE-SIZE-18).
import type { CatalogueService, NowNextLookup } from '@salon/core/app';
import type { Clock } from '@salon/core/ports';

/** Now/next waits until the rows on screen, or a zap's channel, have stayed this long. */
export const EPG_DELAY_MS = 300;

export interface NowNextDeps {
  readonly catalogue: Pick<CatalogueService, 'nowNext'>;
  readonly clock: Clock;
}

/** Resolves after `ms`, or never once `signal` aborts (the press moved on). */
function wait(clock: Clock, ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return;
    const cancel = clock.after(ms, () => {
      signal.removeEventListener('abort', stop);
      resolve();
    });
    const stop = (): void => cancel();
    signal.addEventListener('abort', stop, { once: true });
  });
}

/**
 * The live banner's now/next (PRD US-23 AC2, AC4: "the channel being zapped to"): the zapper asks
 * at each press and aborts at the next (core/app/playback DESIGN.md §8), so the channel is asked
 * for once the press has stayed 300 ms, and a held arrow asks nothing for the channels it passes.
 * The answer is the channel's programmes, or none: never an error the banner shows.
 */
export function channelProgrammes(deps: NowNextDeps): NowNextLookup {
  const { catalogue, clock } = deps;
  return (channel, signal) =>
    wait(clock, EPG_DELAY_MS, signal)
      .then(() => catalogue.nowNext([channel], { signal }))
      .then((answers) => answers.get(channel.id) ?? []);
}
