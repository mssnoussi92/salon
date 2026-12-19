// What an error's words are written from (US-51a): the core's facts (`ErrorFacts`), formatted in
// the interface language by the view, so the catalogue only places them.
import type { ErrorPlace } from '@salon/core/app';

export interface WordsFacts {
  /** Where the message shows: the account check, the player, or a panel in place. */
  readonly place: ErrorPlace;
  /** TV mode: the byte guard's words name the TV, a format failure "this TV". */
  readonly tv: boolean;
  /** A channel list or a channel: "channels" rather than "titles". */
  readonly live: boolean;
  /** The provider's HTTP status, "521". */
  readonly status?: string;
  /** When the account expired, "Mon 7 Dec, 21:40" in the interface language. */
  readonly expired?: string;
  /** The streams at a time the account reports: a hint, never the limit (OD-10). */
  readonly streams?: number;
  /** The container, "MKV". */
  readonly format?: string;
}

/** A condition's title or sentence: a function of the facts, most of them plain words. */
export type ErrorText = (facts: WordsFacts) => string;

/** Words that need no fact. */
export const plain =
  (text: string): ErrorText =>
  () =>
    text;
