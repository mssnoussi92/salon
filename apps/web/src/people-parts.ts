// The actors (US-75, UI-23; ADR-0024 §9.2): the composition root's part, a lazy chunk that what
// the accounts have together (./grouped-live-parts.ts) loads with the first page that asks who plays in a
// title, or what there is with somebody: with one saved account too. It shares each library's choices and
// the accounts' turns with them, and every account's index with Search. Nothing is asked before a page asks.
// Nothing of it is kept but in this app's memory, and nothing here logs whom it is about.
import {
  createPeople,
  createPeopleCalls,
  maxCopiesOf,
  type IndexCallsDeps,
  type People,
  type PeopleDeps,
} from '@salon/core/app';
import type { GroupedParts, GroupedPartsDeps } from './grouped-live-parts.ts';

/** The home server, as the search has it: its indexes, and the way to ask it. */
export type PeopleHome = Pick<
  PeopleDeps,
  'index' | 'indexes' | 'capabilities' | 'askCapabilities'
> & { readonly companion: IndexCallsDeps };

export interface PeoplePartDeps extends Pick<
  GroupedPartsDeps,
  'accounts' | 'account' | 'view' | 'catalogues' | 'clock' | 'log'
> {
  /** The device's byte guard for one list (`CapabilityProfile.limits`): it bounds their films too. */
  readonly maxCategoryBytes: number;
}

export function createPeoplePart(
  deps: PeoplePartDeps,
  { languages, turns }: Pick<GroupedParts, 'languages' | 'turns'>,
  home: PeopleHome,
): People {
  return createPeople({
    ...deps,
    ...home,
    languages,
    turns,
    people: createPeopleCalls(home.companion),
    limits: { maxCopies: maxCopiesOf(deps.maxCategoryBytes) },
  });
}
