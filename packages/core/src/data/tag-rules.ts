// The rules that tag the categories, loaded once for every account of the data runtime (CORE-18c;
// ADR-0019 §1). They are a file of their own, asked for with the first category list, and that file may
// be late or missing: a server that restarts, a new version just installed, a cut in the Wi-Fi. No list
// waits for that. The first load is waited for, `WAIT_MS` at most; after that a list is answered as it
// is, while the rules are asked for again behind, and `onLoaded` says when they are here.
import { toAppError, type CategoryTagger, type TagCategories } from '../domain/index.ts';
import type { Clock, Logger, Unsubscribe } from '../ports/index.ts';

/**
 * How long a list may wait, from the start of the first load. The file is 15 KB from the server that
 * the app itself comes from: past this, something is wrong with it.
 */
export const WAIT_MS = 3_000;
/** A load that says nothing for so long is given up, and asked for again. */
export const GIVE_UP_MS = 20_000;
/** Between two loads: twice as long each time. */
export const RETRY_MS = { first: 5_000, last: 5 * 60_000 } as const;

export interface TagRules {
  readonly version: number;
  /** Undefined until they are loaded. */
  current(): TagCategories | undefined;
  /** Loads them, and says whether they are here: false once the wait is over. Never rejects. */
  ready(): Promise<boolean>;
  /** Calls `listener` once, when they are here. They are asked for again as long as someone listens. */
  onLoaded(listener: () => void): Unsubscribe;
}

export interface TagRulesDeps {
  readonly tagger: CategoryTagger;
  readonly clock: Clock;
  readonly log: Logger;
}

const noop = (): void => undefined;

export function createTagRules({ tagger, clock, log }: TagRulesDeps): TagRules {
  let current: TagCategories | undefined;
  /** What `ready` answers from the first load on. */
  let waited: Promise<boolean> | undefined;
  /** Settles `waited`. */
  let answer: (isHere: boolean) => void = noop;
  let isLoading = false;
  let stopTimer: Unsubscribe | undefined;
  let retryMs: number = RETRY_MS.first;
  const listeners = new Set<{ readonly run: () => void }>();

  function loaded(tag: TagCategories): void {
    current = tag;
    stopTimer?.();
    stopTimer = undefined;
    answer(true);
    const late = [...listeners];
    listeners.clear();
    for (const { run } of late) run();
  }

  function failed(caught: unknown): void {
    const { code } = toAppError(caught, 'load-categories');
    log.warn('language rules not loaded: categories without new tags', { code });
    answer(false);
    loadLater();
  }

  /** While nobody listens, the next list asks for them. */
  function loadLater(): void {
    if (isLoading || stopTimer !== undefined || listeners.size === 0) return;
    stopTimer = clock.after(retryMs, load);
    retryMs = Math.min(retryMs * 2, RETRY_MS.last);
  }

  function load(): void {
    isLoading = true;
    stopTimer = undefined;
    const controller = new AbortController();
    let isOver = false;
    /** Once, whichever comes first: an answer after the time is over changes nothing. */
    const over = (then: () => void): void => {
      if (isOver) return;
      isOver = true;
      isLoading = false;
      stopWaiting();
      then();
    };
    const stopWaiting = clock.after(GIVE_UP_MS, () => {
      over(() => {
        controller.abort();
        failed(new Error('no answer'));
      });
    });
    tagger.load(controller.signal).then(
      (tag) => {
        over(() => {
          loaded(tag);
        });
      },
      (caught: unknown) => {
        over(() => {
          failed(caught);
        });
      },
    );
  }

  return {
    version: tagger.version,
    current: () => current,

    ready() {
      if (current !== undefined) return Promise.resolve(true);
      if (waited === undefined) {
        waited = new Promise((resolve) => {
          answer = resolve;
        });
        const stopWaiting = clock.after(WAIT_MS, () => {
          answer(false);
        });
        void waited.then(stopWaiting);
      }
      if (!isLoading && stopTimer === undefined) load();
      return waited;
    },

    onLoaded(listener) {
      if (current !== undefined) {
        listener();
        return noop;
      }
      const mine = { run: listener };
      listeners.add(mine);
      loadLater();
      return () => {
        listeners.delete(mine);
        if (listeners.size > 0) return;
        stopTimer?.();
        stopTimer = undefined;
      };
    },
  };
}
