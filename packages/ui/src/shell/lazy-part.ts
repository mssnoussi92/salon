// A part of the shell that comes in a chunk of its own: what stands around a screen on touch (UI-13c,
// touch/entry.ts) and on the laptop (UI-13b, desktop/entry.ts). The first download has its store and
// its import; a device of another kind never loads it. Framework-free.
import { writable, type ReadableStore } from '@salon/core/ports';

interface LazyPart<T> {
  /** The chunk's views once they are there. */
  readonly views: ReadableStore<T | null>;
  /** Loads the chunk once; one that didn't come is asked for again the next time. */
  readonly load: () => Promise<void>;
}

export function lazyPart<T>(fetch: () => Promise<T>): LazyPart<T> {
  const views = writable<T | null>(null);
  let loading: Promise<void> | undefined;
  const fetched = async (): Promise<void> => views.set(await fetch());
  return {
    views,
    load: () => {
      // Caught here and not on the import itself, as the player's sheets are (features/player/sheets.ts):
      // a stylesheet that fails goes past a handler there, and no screen would open again.
      loading ??= fetched().catch((error: unknown) => {
        loading = undefined;
        throw error;
      });
      return loading;
    },
  };
}
