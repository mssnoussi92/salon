// Receive from my phone's (S04, US-05a) route, its entries' type and what the root gives it. Apart
// from ./receive.ts, which loads the screen, so the screen and the features that offer the entry
// (onboarding, accounts) can import it without a cycle through the lazy screen.
import type { HandoffReceiver } from '@salon/core/app';
import type { ReadableStore } from '@salon/core/ports';

/** S04's route (05 §4.3: `#/receive`). */
export const RECEIVE_PATH = '/receive';

/** The account form opened it (TV): **Type the details instead** goes back to that form. */
export const RECEIVE_FROM_FORM = `${RECEIVE_PATH}?from=form`;

/**
 * What a screen needs to offer **Receive from my phone** (05 §4.3 "Where it's offered"): the route,
 * and whether to show it at all. Only where a device receives (./here.ts): a TV (US-05 AC1), and in the
 * Android app a phone and a tablet (AND-03e).
 */
export interface ReceiveEntry {
  readonly path: string;
  /** The companion offers the handoff and accounts can be saved here; false: nothing shows. */
  readonly available: ReadableStore<boolean>;
}

/** What `receiveFeature` takes from the composition root. */
export interface ReceiveDeps {
  /** As `ReceiveEntry.available`. */
  readonly available: ReadableStore<boolean>;
  /**
   * `capabilities.appOrigins.tailnet` of the same channel (`http://salon.<tailnet>.ts.net`): the QR
   * code opens its `#/send?code=…` (ADR-0012 §5). Null: no QR code, the code alone.
   */
  readonly tailnet: ReadableStore<string | null>;
  /**
   * The TV's side of CORE-17's HandoffService, made in its lazy chunk: it asks for a code at once.
   * Rejects when that chunk doesn't load.
   */
  receive(): Promise<HandoffReceiver>;
  /** The account form (US-02): **Type the details instead**. */
  readonly form: string;
  /** Welcome: Keep never goes back to it, but to Home (or the language step). */
  readonly welcome: string;
  /** The Accounts manager: where Keep goes when the account to use didn't open. */
  readonly accounts: string;
}
