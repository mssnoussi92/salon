// Now/next for the channels on screen (US-23b; EPG-01; PRD US-23 AC3–AC4; 05 §4.6, §4.11.3):
// what Live TV's channel list (US-19) and the channel list over the video (US-21) ask for, and the
// live banner's lookup (the PlaybackController's `nowNext` seam, core/app/playback DESIGN.md §8).
// Framework-free, so its rules are tested without a view.
// - Only the rows on screen are asked for, once they have stayed 300 ms: a held arrow or a fling
//   asks nothing for the rows it passes. One channel a call, so each row's lines show as its answer
//   comes, and a row that scrolls away aborts its own request, not its neighbours'. The repository
//   behind the CatalogueService keeps at most 2 requests in flight, its answers 5 min, and pauses
//   for an hour after 3 failures in a row (CORE-07b).
// - Each channel's answer is kept here too, an empty one or a failure as well, and asked again only
//   when its row is on screen 5 min later; the lines it had stay until the new answer comes.
// - No answer, an empty one or a failure is never an error: the channel has no programme lines
//   (US-23 AC3: "no error, no empty boxes").
// - A list of rows of its own (grouped Live TV's, US-67) says how a row is asked for and what it is
//   kept by (`createProgrammes`); a list of channels asks its catalogue by their IDs.
import type { CatalogueService, NowNextLookup } from '@salon/core/app';
import type { ItemSummary, Programme } from '@salon/core/domain';
import { writable, type Clock, type ReadableStore, type Unsubscribe } from '@salon/core/ports';

/** Now/next waits until the rows on screen, or a zap's channel, have stayed this long. */
export const EPG_DELAY_MS = 300;

/** US-23 AC4: "kept for 5 min". A row on screen after that is asked again. */
export const EPG_KEEP_MS = 5 * 60_000;

/** Channels whose answer is kept; the oldest goes first (a 2,000-channel list scrolled through). */
const KEPT_CHANNELS = 500;

/** Each row's programmes, by its key (a channel's `ItemSummary.id`); one with none is absent. */
export type Programmes = ReadonlyMap<string, readonly Programme[]>;

const NO_PROGRAMMES: Programmes = new Map();

export interface RowProgrammes<R = ItemSummary> {
  /** The lines to draw: a new map each time an answer changes one channel's programmes. */
  readonly programmes: ReadableStore<Programmes>;
  /**
   * The channels on screen now, the ones that can have a programme: a request still running for a
   * channel that left is aborted at once; the others are asked for 300 ms after the last change.
   */
  show(channels: readonly R[]): void;
  /** Asks again for the channels on screen whose answer is older than 5 min (each minute). */
  readonly refresh: () => void;
  /** Aborts every request; nothing is asked or written after. */
  dispose(): void;
}

export interface NowNextDeps {
  readonly catalogue: Pick<CatalogueService, 'nowNext'>;
  readonly clock: Clock;
}

/** The channels of one catalogue: the account in use's, or the page's. */
export function createRowProgrammes({ catalogue, clock }: NowNextDeps): RowProgrammes {
  return createProgrammes({
    clock,
    keyOf: (channel: ItemSummary) => channel.id,
    ask: (channel, signal) =>
      catalogue.nowNext([channel], { signal }).then((answers) => answers.get(channel.id)),
  });
}

export interface ProgrammesDeps<R> {
  readonly clock: Clock;
  /** What a row's answer is kept by: one channel of one provider. */
  readonly keyOf: (row: R) => string;
  /** One row's programmes; `undefined`: no answer, so the lines it had stay. */
  readonly ask: (row: R, signal: AbortSignal) => Promise<readonly Programme[] | undefined>;
}

export function createProgrammes<R>(deps: ProgrammesDeps<R>): RowProgrammes<R> {
  const { clock, keyOf } = deps;
  const programmes = writable<Programmes>(NO_PROGRAMMES);
  /** When each channel was last answered (monotonic), empty answers and failures included. */
  const answered = new Map<string, number>();
  /** The request running for each channel. */
  const asking = new Map<string, AbortController>();
  let wanted: readonly R[] = [];
  let timer: Unsubscribe | undefined;
  let disposed = false;

  const fresh = (id: string): boolean => {
    const at = answered.get(id);
    return at !== undefined && clock.monotonic() - at < EPG_KEEP_MS;
  };

  /** Sets (or, with none, removes) one channel's lines. */
  function write(id: string, found: readonly Programme[] | null): void {
    const before = programmes.get();
    if (found === null && !before.has(id)) return;
    const next = new Map(before);
    if (found === null) next.delete(id);
    else next.set(id, found);
    programmes.set(next);
  }

  /**
   * An answer for `id`: its programmes, none (`[]`), or no answer at all (`undefined`: a failure,
   * the repository's pause), which keeps the lines it had: they still say what is on.
   */
  function settle(id: string, found: readonly Programme[] | undefined): void {
    answered.delete(id);
    answered.set(id, clock.monotonic());
    for (const oldest of answered.keys()) {
      if (answered.size <= KEPT_CHANNELS) break;
      answered.delete(oldest);
      write(oldest, null);
    }
    if (found === undefined) return;
    write(id, found.length === 0 ? null : found);
  }

  function ask(): void {
    timer = undefined;
    if (disposed) return;
    for (const channel of wanted) {
      const id = keyOf(channel);
      if (asking.has(id) || fresh(id)) continue;
      const control = new AbortController();
      asking.set(id, control);
      const done = (found: readonly Programme[] | undefined): void => {
        if (control.signal.aborted || disposed) return;
        asking.delete(id);
        settle(id, found);
      };
      deps.ask(channel, control.signal).then(
        done,
        // No now/next is never an error (US-23 AC3): the lines it had stay, or none.
        () => done(undefined),
      );
    }
  }

  function abortAll(): void {
    for (const control of asking.values()) control.abort();
    asking.clear();
  }

  return {
    programmes,

    show(channels) {
      if (disposed) return;
      wanted = channels;
      const shown = new Set(channels.map(keyOf));
      for (const [id, control] of asking) {
        if (shown.has(id)) continue;
        control.abort();
        asking.delete(id);
      }
      timer?.();
      timer = channels.length === 0 ? undefined : clock.after(EPG_DELAY_MS, ask);
    },

    refresh() {
      // A change still settling asks by itself.
      if (timer === undefined) ask();
    },

    dispose() {
      disposed = true;
      timer?.();
      timer = undefined;
      abortAll();
    },
  };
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
