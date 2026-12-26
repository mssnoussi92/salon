// Search's service (US-37; CORE-16): the composition root's part, in the first download. A slot only:
// the search and every account's index are a lazy chunk (./search-parts.ts, 04 B7), made the first time
// Search opens. With two or more saved accounts it comes with what they have together
// (./grouped-live.ts), whose choices and turns the search shares.
import type { SearchDeps } from '@salon/ui';
import type { SearchAcross, SearchParts, SearchPartsDeps } from './search-parts.ts';

export interface SearchSlotDeps extends SearchPartsDeps {
  /** What the accounts have together: null with one saved account, or when it didn't load. */
  readonly across: () => Promise<SearchAcross | null>;
}

export interface SearchSlot {
  /** `searchFeature`'s `service`. Rejects when the chunk didn't load; the next opening tries again. */
  readonly service: SearchDeps['service'];
  /** The accounts' indexes, for Salon's own films and series. Rejects as `service`. */
  readonly home: () => Promise<SearchParts['home']>;
  /** The root's stop, before what the accounts have together. */
  dispose(): void;
}

/** The chunk's loader; a test gives its own. */
export type LoadSearchParts = () => Promise<{
  readonly createSearchParts: (deps: SearchPartsDeps) => SearchParts;
}>;

const loadParts: LoadSearchParts = () => import('./search-parts.ts');

export function createSearchSlot(
  deps: SearchSlotDeps,
  load: LoadSearchParts = loadParts,
): SearchSlot {
  let parts: SearchParts | undefined;
  let disposed = false;
  async function made(): Promise<SearchParts> {
    const chunk = await load();
    if (disposed) throw new Error('search: the app has stopped');
    return (parts ??= chunk.createSearchParts(deps));
  }
  return {
    async service() {
      const [own, across] = await Promise.all([made(), deps.across()]);
      if (disposed) throw new Error('search: the app has stopped');
      return own.service(across);
    },
    home: async () => (await made()).home,
    dispose() {
      disposed = true;
      parts?.dispose();
    },
  };
}
