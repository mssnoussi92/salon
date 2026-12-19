// ACCOUNT_BUSY's one automatic retry, as the screen tells it (US-51b; 03 §6.1; PRD §5.5
// "1-connection limit"; core/app/playback/DESIGN.md §6.5). After a refused start the controller
// waits 3 s, then tries once more, in `releasing('error')` with nothing held: a state that doesn't
// say why (the frozen `PlaybackState`). The classifier is what finds the refusal, so the root
// watches it: each ACCOUNT_BUSY it finds for a start names its item, a new value each time, and the
// player says "Trying again…" until that try plays or fails. A refusal after recovery's three
// tries (`phase: 'playing'`) gets no retry from the controller, so it names nothing. It holds an
// ItemKey only, never a URL, and logs nothing.
import type { ItemKey } from '../../domain/index.ts';
import { writable, type ReadableStore } from '../../ports/index.ts';
import type { FailureClassifier } from '../playback/types.ts';

/** A start the classifier found refused (ACCOUNT_BUSY): the controller waits, then tries again. */
export interface BusyRefusal {
  readonly itemKey: ItemKey;
}

export interface BusyRetryWatch {
  /** The last start found refused: a new object each time, so the same item twice still notifies. */
  readonly refused: ReadableStore<BusyRefusal | null>;
  /** `classify`, watched: what it finds is unchanged. */
  watch(classify: FailureClassifier): FailureClassifier;
}

export function watchBusyRetry(): BusyRetryWatch {
  const refused = writable<BusyRefusal | null>(null);
  return {
    refused,
    watch: (classify) => async (failure, ctx, signal) => {
      const error = await classify(failure, ctx, signal);
      if (error.code === 'ACCOUNT_BUSY' && failure.phase === 'start') {
        refused.set({ itemKey: ctx.itemKey });
      }
      return error;
    },
  };
}
