// One controller per spec on the harness, and the checks every spec ends with (DESIGN.md §12; TL
// review note n1): never two streams open at once (G1), nothing open and no stream request once
// stopped (US-47 AC4), no timer left after dispose, and no URL or secret in a log line, a store
// value or an observer payload (DESIGN.md §13). A spec file calls `afterEach(specs.verify)`, so no
// spec can skip them. Test code only.
import type {
  PlaybackRoute,
  PlayContext,
  PlayInfo,
  ReleaseReason,
  StreamLease,
} from '../../../ports/index.ts';
import { createPlaybackController } from '../controller.ts';
import { createStreamLease } from '../lease.ts';
import type {
  PlaybackControllerDeps,
  PlaybackControllerHandle,
  PositionSnapshot,
  ResumeMoment,
  StartMarks,
} from '../types.ts';
import { flush } from './fake-clock.ts';
import { createPlaybackHarness, type HarnessOptions, type PlaybackHarness } from './harness.ts';

interface Observed {
  readonly started: { info: PlayInfo; route: PlaybackRoute; marks: StartMarks }[];
  readonly releasing: { info: PlayInfo; reason: ReleaseReason; at: PositionSnapshot }[];
  /** Resume saving's positions (PLY-01b): the item's id, where, and why. */
  readonly positions: { ctx: PlayContext; at: PositionSnapshot; moment: ResumeMoment }[];
}

export interface Spec {
  readonly h: PlaybackHarness;
  readonly pc: PlaybackControllerHandle;
  /** The app's one lease, passed in so a spec can read its holder. */
  readonly lease: StreamLease;
  /** What the default observer received (a spec that passes its own observer sees none here). */
  readonly observed: Observed;
}

export interface SpecOptions extends HarnessOptions {
  /** Replaces deps of the harness (strict, classify, tracks, nowNext, ...). */
  readonly deps?: Partial<PlaybackControllerDeps>;
}

/** Text that must never appear in a log line: the provider host and the placeholder account. */
const LOG_LEAKS: readonly string[] = ['provider.example', 'USER', 'PASS'];
/** Store values and observer payloads may name the item (its ItemKey holds the host), never the account. */
const VALUE_LEAKS: readonly string[] = ['USER', 'PASS'];

export interface Specs {
  readonly open: (options?: SpecOptions) => Spec;
  /** For `afterEach`: stops and disposes every controller, and throws on the first rule broken. */
  readonly verify: () => Promise<void>;
}

export function createSpecs(): Specs {
  let opened: { spec: Spec; values: unknown[] }[] = [];

  return {
    open: (options = {}) => {
      const h = createPlaybackHarness(options);
      const lease = createStreamLease({ log: h.deps.log });
      const observed: Observed = { started: [], releasing: [], positions: [] };
      const values: unknown[] = [];
      const pc = createPlaybackController({
        ...h.deps,
        lease,
        observer: {
          started(info, route, marks) {
            observed.started.push({ info, route, marks });
          },
          releasing(info, reason, at) {
            observed.releasing.push({ info, reason, at });
          },
          position(ctx, at, moment) {
            observed.positions.push({ ctx, at, moment });
          },
        },
        ...options.deps,
      });
      const stores = [
        pc.state,
        pc.position,
        pc.banner,
        pc.tracks,
        pc.stillWatching,
        pc.outsideText,
      ] as const;
      for (const store of stores) {
        values.push(store.get());
        store.subscribe((value: unknown) => values.push(value));
      }
      const spec: Spec = { h, pc, lease, observed };
      opened.push({ spec, values });
      return spec;
    },

    verify: async () => {
      const all = opened;
      opened = [];
      const problems: string[] = [];
      for (const { spec, values } of all) {
        const { h, pc } = spec;
        const maxBefore = h.meter.maxOpen;
        // Let everything held go, then stop: nothing may stay open or be requested after it.
        for (const engine of [h.html5.engine, h.hlsjs.engine]) {
          engine.releaseMode = 'now';
          engine.finishRelease();
        }
        await pc.stop('back');
        const requests = h.meter.requestsSince(Number.NEGATIVE_INFINITY).length;
        h.provider.releaseHeld();
        await h.time.run(0);
        if (maxBefore > 1)
          problems.push(`two streams were open at once (maxOpen ${String(maxBefore)})`);
        if (h.meter.maxOpen > 1) problems.push('two streams were open at once after the spec');
        if (h.meter.openCount !== 0)
          problems.push(`${String(h.meter.openCount)} stream(s) open after stop()`);
        if (h.meter.requestsSince(Number.NEGATIVE_INFINITY).length !== requests) {
          problems.push('a stream was requested after stop()');
        }
        if (pc.state.get().s !== 'idle') problems.push(`state ${pc.state.get().s} after stop()`);
        pc.dispose();
        if (h.time.pending() !== 0)
          problems.push(`${String(h.time.pending())} timer(s) left after dispose()`);
        const logs = h.logger.text();
        for (const leak of LOG_LEAKS)
          if (logs.includes(leak)) problems.push(`a log line holds ${leak}`);
        const payloads = JSON.stringify([values, spec.observed]);
        for (const leak of VALUE_LEAKS) {
          if (payloads.includes(leak))
            problems.push(`a store value or observer payload holds ${leak}`);
        }
      }
      await flush();
      if (problems.length > 0) throw new Error(problems.join('; '));
    },
  };
}
