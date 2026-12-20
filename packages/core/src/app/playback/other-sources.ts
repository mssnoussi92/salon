// Other sources in the player (ADR-0020 §3; OD-14 item 4 step 1, OD-10 "try first"): what happens
// when a stream fails and another saved account has the same title, and the manual source change
// from the player's menu. L7's own shapes (core/app/playback, not contracts). DESIGN PR
// (ADR-0020-SOURCES): the setting, the tables and limits as data, the interface and its
// specifications (other-sources.test.ts). The policy is round 13's `PLY-28`, after the contract PR
// `CORE-01b` adds `PlayContext.origin` and `ZapEntry.accountId` (ADR-0020 §6).
//
// One stream per screen, as everywhere (AGENTS.md rule 4): every try is `PlaybackController.play`,
// through the one lease, so the failed or playing stream is detached before a copy's first request.
// Nothing here opens a stream to test a copy. The copy's session is held by `PlayHolds`
// (core/app/sources), around the controller's resolver: the policy takes no hold of its own. Logs
// carry tries, states and codes only: never a nickname, a host, a title, an AccountId or a URL.
import type { AccountId, AppError, ErrorCode } from '../../domain/index.ts';
import type {
  Clock,
  Db,
  Logger,
  PlaybackController,
  PlaybackState,
  PlayContext,
  ReadableStore,
} from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import type { FindRun, SourceCandidate, SourceFinder } from '../sources/types.ts';

/**
 * "When a stream fails" (ADR-0020 §3.1; Settings → Playback, shown with two or more saved
 * accounts): `auto` "Switch automatically", `ask` "Ask me", `off` "Do nothing".
 */
export const OTHER_SOURCES_MODES = ['auto', 'ask', 'off'] as const;
export type OtherSourcesMode = (typeof OTHER_SOURCES_MODES)[number];

/** The device `Setting` record (03 §5.2), next to `playback.trackPrefs`. */
export const OTHER_SOURCES_SETTING = 'playback.otherSources';

/**
 * "Ask me" (ADR-0020 §3.1): switching by itself would open a stream on an account another screen
 * may be using, which v0.1 can't see (heartbeats are v0.2), and matching by name can't be perfect.
 * Revisited with the companion's heartbeats.
 */
export const DEFAULT_OTHER_SOURCES_MODE: OtherSourcesMode = 'ask';

/**
 * The failures another account may cure (ADR-0020 §3.2), read on the `failed` state after the
 * same-source recovery (US-24, US-46). Not `DEVICE_OFFLINE` (no account helps), `UNKNOWN`, a
 * storage code, or anything outside playback.
 */
export const FALLBACK_TRIGGERS: readonly ErrorCode[] = [
  'STREAM_FAILED',
  'TITLE_REMOVED',
  'ACCOUNT_BUSY',
  'ACCOUNT_EXPIRED',
  'ACCOUNT_DISABLED',
  'AUTH_REFUSED',
  'PROVIDER_DOWN',
  'PROVIDER_UNREACHABLE',
  'FORMAT_UNSUPPORTED',
];

/**
 * Failures of the whole account, not of one stream (ADR-0020 §3.3 item 8): in `auto` mode the
 * account is "out" for `accountOutMs`, or until a check answers Active or the person asks for it
 * (Try again, a choice in the list). An out account is left out of the tries, and `refuse` fails a
 * later start from it at once. Each comes only from the account check or the account's own API (a
 * hold's open, a resolve), never from one stream's answer (classify.ts).
 *
 * Not PROVIDER_DOWN, whatever produced it; it stays a trigger. The classifier gives it for a
 * stream's own 5xx before the account check, without running it (hls.js sees the status, and the
 * Fold 4 plays live through hls.js). One dead channel answering 503 to US-24's tries would
 * otherwise block every start from its account for 10 min, often the account in use, with no check
 * to end the mark. When a whole provider is down, each later start from it fails once, quickly,
 * before its run. The frozen `failed` state can't say which path gave the code (both set
 * `httpStatus`), so marking out only the account check's PROVIDER_DOWN would need a new fact.
 */
export const ACCOUNT_WIDE_FAILURES: readonly ErrorCode[] = [
  'ACCOUNT_EXPIRED',
  'ACCOUNT_DISABLED',
  'AUTH_REFUSED',
  'PROVIDER_UNREACHABLE',
];

/** ADR-0020 §3.3, §3.4. */
export interface OtherSourcesLimits {
  /** Copies tried per failure, in all. */
  readonly maxTries: number;
  /** Copies tried per account and failure. */
  readonly maxTriesPerAccount: number;
  /** An account that answered ACCOUNT_BUSY is left out of automatic tries this long. */
  readonly busySkipMs: number;
  /** An account-wide failure keeps the account "out" this long (`auto` only). */
  readonly accountOutMs: number;
  /** "Now playing from ‹nickname›" stays this long. */
  readonly noticeMs: number;
  /** Play-from buttons in the failure panel (`ask`). */
  readonly maxOffers: number;
}

export const OTHER_SOURCES_LIMITS: OtherSourcesLimits = {
  maxTries: 3,
  maxTriesPerAccount: 2,
  busySkipMs: 5 * 60_000,
  accountOutMs: 10 * 60_000,
  noticeMs: 4_000,
  maxOffers: 3,
};

/**
 * The `failed` state a run started from (ADR-0020 §3.3 item 6): the origin's own failure, or that
 * of a copy that played and failed later (its origin is then `ctx.origin`). Recorded when the run
 * starts and kept in every state but `idle`: each try is a `PlaybackController.play`, so by the end
 * the controller's `failed` state holds the last copy's (account C's ACCOUNT_BUSY, say). While a
 * run lasts the failure panel words this one, with its external kinds, and Try again plays its
 * origin (`ctx.origin`, else `ctx`).
 */
export type FailedPlay = Omit<Extract<PlaybackState, { readonly s: 'failed' }>, 's'>;

/**
 * The failure panel's part (OD-14 item 3's panel, above the player's bottom bar): what the policy
 * is doing about a failure. Every state but `idle` carries the run's `failure`, which the panel
 * words instead of the controller's `failed` state.
 * - `idle`: nothing failed, the mode is `off`, or the failure isn't a trigger;
 * - `looking`: "Looking in your other accounts…";
 * - `trying` (`auto`): "Trying ‹nickname›…", the try's number of at most `maxTries`;
 * - `offers` (`ask`): the Play-from buttons, best level first, at most `maxOffers`; a chosen offer
 *   that fails comes back without it;
 * - `none`: nothing found or nothing played: "Not in your other accounts", or, after tries,
 *   "Also tried: ‹nickname›, ‹nickname›", under the run's failure.
 */
export type OtherSourcesState =
  | { readonly s: 'idle' }
  | { readonly s: 'looking'; readonly failure: FailedPlay }
  | {
      readonly s: 'trying';
      readonly failure: FailedPlay;
      readonly accountId: AccountId;
      readonly attempt: number;
    }
  | {
      readonly s: 'offers';
      readonly failure: FailedPlay;
      readonly offers: readonly SourceCandidate[];
    }
  | { readonly s: 'none'; readonly failure: FailedPlay; readonly tried: readonly AccountId[] };

/**
 * What the controller asks before each start (ADR-0020 §3.3 item 8): `play()`, a settled zap,
 * previous channel; never a recovery try, a reopen or the busy retry. An error: the start fails at
 * once with it, as a resolve failure does (no resolve, no lease, no request, no busy retry), and the
 * policy's run starts on that `failed` state. `PLY-28` adds `refuse?: RefuseStart` to
 * `PlaybackControllerDeps` (L7's own types, not a contract); the root binds it to
 * `OtherSources.refuse` once the policy exists (the policy is made after the controller).
 */
export type RefuseStart = (ctx: PlayContext) => AppError | null;

/** One per app, made by the composition root next to the PlaybackController. */
export interface OtherSources {
  readonly mode: ReadableStore<OtherSourcesMode>;
  /** Applies at once, then stores it; a failed write puts the old value back and rejects. */
  setMode(mode: OtherSourcesMode): Promise<void>;
  readonly state: ReadableStore<OtherSourcesState>;
  /** The account a switch went to, for `noticeMs`: "Now playing from ‹nickname›". */
  readonly notice: ReadableStore<AccountId | null>;
  /** Accounts that answered ACCOUNT_BUSY within `busySkipMs`: "In use elsewhere" in the list. */
  readonly busy: ReadableStore<readonly AccountId[]>;
  /**
   * The manual list (ADR-0020 §3.7), for the item playing or failed: a find over every other
   * account (`all` mode), aborted by `signal` (the sheet closed). On a grouped Live TV row, the
   * row's sources (`sourcesOf`) as `found` rows, with no find. Null when nothing plays or failed.
   */
  list(signal: AbortSignal): FindRun | null;
  /**
   * The controller's `refuse` hook: in `auto` mode, while `ctx.accountId` is out (an account-wide
   * failure within `accountOutMs`, and since then no check answering Active, no Try again, no
   * choice of it), that failure again (code and op `play`); else null. Never in `ask` or `off`.
   */
  readonly refuse: RefuseStart;
  /**
   * Plays a list row or an offer like an automatic try: the lease, `origin`, the film's position.
   * Ends its account's out mark first: the person asked for it.
   */
  choose(candidate: SourceCandidate): Promise<void>;
  /**
   * Try again: the run's origin itself, from its own account, without an origin; ends that
   * account's out mark first. If it fails again, a new run starts, as for any failure.
   */
  retryOrigin(): Promise<void>;
  /** Stops listening and cancels a run (the root's stop, tests). */
  dispose(): void;
}

export interface OtherSourcesDeps {
  /**
   * Every try is `play()`. No pool: `PlayHolds`, around the controller's resolver, holds a copy's
   * session at each resolve (ADR-0020 §1.1).
   */
  readonly playback: Pick<PlaybackController, 'state' | 'position' | 'play'>;
  readonly finder: Pick<SourceFinder, 'find'>;
  /** SessionService.accounts: the order, the last status, the countdown. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /**
   * Grouped Live TV's sources of the row playing (ADR-0020 §4.9): its other sources are the
   * candidates at once, with no lookup. Null: ask the finder.
   */
  readonly sourcesOf?: (ctx: PlayContext) => readonly SourceCandidate[] | null;
  /** `salon-library`, for the setting record. */
  readonly db: Db;
  readonly clock: Clock;
  readonly log: Logger;
  readonly limits?: Partial<OtherSourcesLimits>;
}
