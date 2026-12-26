// Other sources (US-65; ADR-0020 §3): the composition root's part, in the first download. It is a
// slot only: the controller's resolver and its `refuse` and `movesOn` hooks go through the parts once
// they are made (until then, the data runtime's resolve, no refusal and no next copy), and the player's `sources` dep makes
// them. The parts themselves (CORE-19a's PlayHolds around the resolver, CORE-19c's SourceFinder,
// PLY-28's policy) are a lazy chunk (./other-sources-parts.ts, 04 B7: the first download is near
// its budget), made the first time the player opens with two or more saved accounts. With one, or
// with no saved account (the page's session), nothing loads and the player is as before.
import type { OtherSourcesHandle, PlaybackResolver, RefuseStart } from '@salon/core/app';
import type { SourcesParts, SourcesPartsDeps } from './other-sources-parts.ts';

export interface SourcesSlot {
  /** The controller's resolver (PlaybackControllerDeps.resolver): the holds' once the parts exist. */
  readonly resolver: PlaybackResolver;
  /** The controller's `refuse` hook: the policy's once it exists; never before. */
  readonly refuse: RefuseStart;
  /** Its `movesOn` hook, the same way (CORE-20). */
  readonly movesOn: OtherSourcesHandle['movesOn'];
  /** Step 7, with saved accounts: what the parts are made from. */
  connect(deps: SourcesPartsDeps): void;
  /**
   * The player's `sources` dep, and the pages' (US-71): the parts with two or more saved accounts, made once and kept;
   * null otherwise, or when they couldn't load. Never rejects.
   */
  readonly load: () => Promise<SourcesParts['player'] | null>;
  /** The root's stop: the policy and the holds let go. */
  dispose(): void;
}

/** The chunk's loader; a test gives its own. */
export type LoadSourcesParts = () => Promise<{
  readonly createSourcesParts: (deps: SourcesPartsDeps) => SourcesParts;
}>;

const loadParts: LoadSourcesParts = () => import('./other-sources-parts.ts');

export function createSourcesSlot(
  data: PlaybackResolver,
  load: LoadSourcesParts = loadParts,
): SourcesSlot {
  let deps: SourcesPartsDeps | null = null;
  let parts: SourcesParts | null = null;
  let making: Promise<SourcesParts['player'] | null> | null = null;
  let disposed = false;
  return {
    resolver: {
      resolvePlayback: (accountId, target, prefs) =>
        (parts?.resolver ?? data).resolvePlayback(accountId, target, prefs),
    },
    refuse: (ctx) => parts?.refuse(ctx) ?? null,
    movesOn: (ctx) => parts?.movesOn(ctx) === true,
    connect(next) {
      deps = next;
    },
    load() {
      if (parts !== null) return Promise.resolve(parts.player);
      const given = deps;
      if (disposed || given === null || given.accounts.get().length < 2) {
        return Promise.resolve(null);
      }
      // The household's libraries with them (CORE-20): they say what is hidden, and know the cards.
      making ??= Promise.all([load(), given.household?.load()]).then(
        ([chunk]) => {
          if (disposed) return null;
          parts = chunk.createSourcesParts(given);
          return parts.player;
        },
        (caught: unknown) => {
          // A chunk that didn't load (the server updated, the network): the player as with one
          // account; the next opening tries again.
          making = null;
          given.log.warn('other sources: the parts did not load', {
            kind: caught instanceof Error ? caught.name : typeof caught,
          });
          return null;
        },
      );
      return making;
    },
    dispose() {
      disposed = true;
      parts?.dispose();
      parts = null;
    },
  };
}
