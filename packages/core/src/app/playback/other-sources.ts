// Other sources in the player (ADR-0020 §3; OD-14 item 4 step 1, OD-15 item 4, OD-10 "try first"):
// what happens when a stream fails and another saved account has the same title, and the manual
// source change from the player's menu. L7's own shapes (core/app/playback, not contracts). The
// design PR (ADR-0020-SOURCES) gave the setting, the tables and limits as data, the interface and
// its specifications (other-sources.test.ts); `PLY-28` builds the policy (`createOtherSources`),
// after the contract PR `CORE-01b` added `PlayContext.origin` and `ZapEntry.accountId`.
//
// One stream per screen, as everywhere (AGENTS.md rule 4): every try is `PlaybackController.play`,
// through the one lease, so the failed or playing stream is detached before a copy's first request.
// Nothing here opens a stream to test a copy. The copy's session is held by `PlayHolds`
// (core/app/sources), around the controller's resolver: the policy takes no hold of its own. It
// reads no catalogue either: the finder does, one category at a time (ADR-0020 §2.4). Logs carry
// modes, tries, counts and codes only: never a nickname, a host, a title, an AccountId or a URL.
//
// How a run goes (ADR-0020 §3.3, §3.4):
// - It starts on a `failed` state whose code is a trigger, with two or more saved accounts and the
//   mode `ask` or `auto`, and records that failure (`FailedPlay`) for every state until it ends.
// - `ask` looks in every other account (`all`) and offers each copy as soon as it is found (CORE-21b);
//   nothing plays by itself.
// - `auto` looks until a sure copy is found, and 2 s more for a better one (`first`; CORE-21b), tries
//   the best account's exact copies (2 at most, 3 in all), and moves on at once after any failure:
//   ACCOUNT_BUSY and the account-wide failures end that account's turn. A copy that plays ends the run
//   with the notice.
// - A try is a context the policy hands to `play()` (`pending`), matched by identity in the states
//   that follow. Anything else (a zap press, Back, a newer play, a stop: the controller's `intents`
//   count at once, then its states) cancels the run while it looks or tries: its find is aborted,
//   and nothing is played after it.
//
// One card per film and per series (CORE-20; core/app/sources/cards/DESIGN.md §7): with the cards met
// in this session (`cards`), a film's list has its card's copies at once, and a copy of the card that
// a person chooses is what they chose: it plays without an origin, so its record is its own. What the
// policy tries by itself in another account keeps the origin. A film's copy that doesn't start, or
// stops, is followed by the next one of its own account first (OD-26): at once, with no lookup, and
// recorded as the one it follows. So is an episode, by the same one in the account's next series, once
// the two lists are read. Without a card all is as above.
import {
  AppFailure,
  appError,
  splitItemKey,
  toAppError,
  type AccountId,
  type EpisodePlace,
  type ErrorCode,
  type ItemKey,
} from '../../domain/index.ts';
import type { MatchLevel } from '../../domain/matching/types.ts';
import {
  derived,
  writable,
  type Clock,
  type Db,
  type Logger,
  type PlaybackController,
  type PlaybackState,
  type PlayContext,
  type PlayOrigin,
  type ReadableStore,
  type Unsubscribe,
} from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import type { LIBRARY_STORES } from '../library/library-db.ts';
import { copiesInOrder, isNamed4K, nextCopies, unstatedCopies } from '../sources/cards/best.ts';
import { cardKeyOf, createCardCopies } from '../sources/cards/card-copies.ts';
import type { CardMemory, CopyChoice, EpisodeRef, TitleCard } from '../sources/cards/types.ts';
import type { EpisodeCopy } from '../sources/episode-item.ts';
import type {
  AccountItem,
  AccountSearch,
  FindOpts,
  FindOrigin,
  FindRun,
  SourceCandidate,
  SourceFinder,
} from '../sources/types.ts';
import type { RefuseStart } from './types.ts';
import {
  DEFAULT_OTHER_SOURCES_MODE,
  OTHER_SOURCES_MODES,
  OTHER_SOURCES_SETTING,
  type OtherSourcesMode,
} from './other-sources-setting.ts';
import { sameChosen } from './zap.ts';

export type { RefuseStart } from './types.ts';

// The setting's names live apart (./other-sources-setting.ts), so Settings reads them without the
// policy in the first download (US-65); re-exported here unchanged.
export {
  DEFAULT_OTHER_SOURCES_MODE,
  OTHER_SOURCES_MODES,
  OTHER_SOURCES_SETTING,
  type OtherSourcesMode,
} from './other-sources-setting.ts';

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

/**
 * The failures of one stream, which the next copy of the same account may cure (CORE-20, DESIGN.md §7;
 * OD-26). Not ACCOUNT_BUSY nor the account-wide ones: the same account would refuse that one too.
 */
export const NEXT_COPY_TRIGGERS: readonly ErrorCode[] = [
  'STREAM_FAILED',
  'TITLE_REMOVED',
  'FORMAT_UNSUPPORTED',
  'PROVIDER_DOWN',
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
 * origin (`ctx.origin`, else `ctx`). One other failure takes its place: that of the same account's next
 * copy, which followed by itself (CORE-20).
 */
export type FailedPlay = Omit<Extract<PlaybackState, { readonly s: 'failed' }>, 's'>;

/**
 * The failure panel's part (OD-14 item 3's panel, above the player's bottom bar): what the policy
 * is doing about a failure. Every state but `idle` carries the run's `failure`, which the panel
 * words instead of the controller's `failed` state.
 * - `idle`: nothing failed, the mode is `off`, or the failure isn't a trigger;
 * - `looking`: "Looking in your other accounts…"; `offering` (`ask`): what is found comes into the panel
 *   as `offers`, so it keeps their place from the start (CORE-21b);
 * - `trying` (`auto`, and an offer or a list row chosen during a run): "Trying ‹nickname›…", the
 *   try's number of at most `maxTries`; `version`: a copy of the account that failed ("Another
 *   version takes over", CORE-20);
 * - `offers` (`ask`): the Play-from buttons, the failed copy's own account first ("Play another
 *   version", CORE-20), then as they are found, at most `maxOffers`: one that is there never changes its
 *   place (CORE-21b); a chosen offer that fails comes back without it. `looking`: the other accounts are
 *   still looked in;
 * - `none`: nothing found or nothing played: "Not in your other accounts", or, after tries,
 *   "Also tried: ‹nickname›, ‹nickname›", under the run's failure. `doubt`: with no try, it may be in
 *   one of them all the same (`OtherSourcesDoubt`).
 */
export type OtherSourcesState =
  | { readonly s: 'idle' }
  | { readonly s: 'looking'; readonly failure: FailedPlay; readonly offering?: true }
  | {
      readonly s: 'trying';
      readonly failure: FailedPlay;
      readonly accountId: AccountId;
      readonly attempt: number;
      readonly version?: true;
    }
  | {
      readonly s: 'offers';
      readonly failure: FailedPlay;
      readonly offers: readonly SourceCandidate[];
      readonly looking?: true;
    }
  | {
      readonly s: 'none';
      readonly failure: FailedPlay;
      readonly tried: readonly AccountId[];
      readonly doubt?: OtherSourcesDoubt;
    };

/**
 * Why "Not in your other accounts" would be saying too much (CORE-21): `unsure`, copies were found
 * that `auto` doesn't play by itself, because their year or language isn't known (the list has them);
 * `partly`, an account couldn't be searched whole, didn't answer, or was left out.
 */
type OtherSourcesDoubt = 'unsure' | 'partly';

/**
 * The panel's line under its actions (05 §4.11.7), as a key for US-65's words: `looking` "Looking
 * in your other accounts…", `trying` "Trying “‹nickname›”…" (`accounts`: the one tried), `offers`
 * the Play-from buttons, `not-found` "Not in your other accounts", `partly` "Nothing found so far. Some
 * accounts aren't fully searched yet.", `unsure` "Perhaps in another account: see Other sources",
 * `also-tried` "Also tried: ‹nickname›, ‹nickname›" (`accounts`: those tried, in order).
 */
export type OtherSourcesLine =
  'looking' | 'trying' | 'offers' | 'not-found' | 'also-tried' | OtherSourcesDoubt;

/** The panel's line for a state; null for `idle`. Screens read the nicknames themselves (US-10). */
export function lineOf(
  state: OtherSourcesState,
): { readonly line: OtherSourcesLine; readonly accounts: readonly AccountId[] } | null {
  switch (state.s) {
    case 'idle':
      return null;
    case 'looking':
      return { line: 'looking', accounts: [] };
    case 'trying':
      return { line: 'trying', accounts: [state.accountId] };
    case 'offers':
      return {
        line: state.looking === true ? 'looking' : 'offers',
        accounts: state.offers.map((offer) => offer.accountId),
      };
    case 'none':
      return state.tried.length === 0
        ? { line: state.doubt ?? 'not-found', accounts: [] }
        : { line: 'also-tried', accounts: state.tried };
  }
}

/**
 * The list of a film once a person chose another copy of it (CORE-20): `copy` stands in its place, and
 * each of the others names its account, the list's own when it named none (without an origin,
 * `contextAt` would take the copy's).
 */
export function listWith(
  list: NonNullable<PlayContext['zapList']>,
  { accountId, item, itemKey, langHint }: SourceCandidate | PlayContext,
  own: AccountId,
): NonNullable<PlayContext['zapList']> {
  const copy = { accountId, item, itemKey, ...(langHint === undefined ? {} : { langHint }) };
  const entries = list.entries.map((entry, at) =>
    at === list.index ? copy : { ...entry, accountId: entry.accountId ?? own },
  );
  return { ...list, entries };
}

/**
 * One account's word in the manual list when it lists no copy (05 §4.11.7's sheet): `looking`
 * "Looking…", `not-found` "Not found", `partly` "Nothing found so far" (not looked at whole,
 * CORE-21), `too-large` "Too big for this device", `no-answer` "Didn't answer", `expired` "Expired",
 * `disabled` "Disabled", `login-missing` "Login missing".
 */
export type SourceWord =
  | 'looking'
  | 'not-found'
  | 'partly'
  | 'too-large'
  | 'no-answer'
  | 'expired'
  | 'disabled'
  | 'login-missing';

/** One other account in the manual list (ADR-0020 §3.7), in saved order. */
export interface SourceAccountRow {
  readonly accountId: AccountId;
  /**
   * Its copies (`level` labels the ones that aren't sure): the card's in the order a card opens them,
   * the others best level first, then in the provider's order.
   */
  readonly copies: readonly SourceCandidate[];
  /** The account's one word when it lists no copy; null when it does. */
  readonly word: SourceWord | null;
  /**
   * It answered ACCOUNT_BUSY within `busySkipMs`: "In use elsewhere". Its copies are still offered
   * (try first, OD-10).
   */
  readonly busy: boolean;
}

/** The manual list's model (ADR-0020 §3.7; 05 §4.11.7's sheet). */
export interface OtherSourcesList {
  /**
   * The first row: the item the person chose, in its own account. Choosing it is Try again
   * (`retryOrigin`), unless it plays now ("Playing").
   */
  readonly origin: PlayOrigin;
  /**
   * The source starting, playing or reconnecting now: the origin (its account and key) or a copy
   * (one of the rows' `copies`), marked "Playing"; null once playback failed.
   */
  readonly playing: { readonly accountId: AccountId; readonly itemKey: ItemKey } | null;
  /**
   * Every other saved account in saved order, as the find goes; before them the origin's own account,
   * when its card has other copies there (CORE-20), or those that a grouped row knows (CORE-21c).
   */
  readonly rows: ReadableStore<readonly SourceAccountRow[]>;
  /** The final rows. Never rejects: an account's failure is its `no-answer` row. */
  readonly done: Promise<readonly SourceAccountRow[]>;
}

/** One per app, made by the composition root next to the PlaybackController. */
export interface OtherSources {
  readonly mode: ReadableStore<OtherSourcesMode>;
  /** Applies at once, then stores it; a failed write puts the old value back and rejects. */
  setMode(mode: OtherSourcesMode): Promise<void>;
  readonly state: ReadableStore<OtherSourcesState>;
  /**
   * The account a switch went to, for `noticeMs`: "Now playing from ‹nickname›"; `version` when it is
   * another copy of the same account: "Now playing another version" (CORE-20).
   */
  readonly notice: ReadableStore<AccountId | 'version' | null>;
  /** Accounts that answered ACCOUNT_BUSY within `busySkipMs`: "In use elsewhere" in the list. */
  readonly busy: ReadableStore<readonly AccountId[]>;
  /**
   * The manual list (ADR-0020 §3.7), for the item starting, playing or failed (while a run lasts,
   * its failure's): a find over every other account (`all` mode), aborted by `signal` (the sheet
   * closed). On a grouped Live TV row, the accounts of the row's sources (`sourcesOf`) stand first, at
   * once, and the find is over the others.
   * Null when nothing plays or failed, and with one saved account.
   */
  list(signal: AbortSignal): OtherSourcesList | null;
  /**
   * The controller's `refuse` hook: in `auto` mode, while `ctx.accountId` is out (an account-wide
   * failure within `accountOutMs`, and since then no check answering Active, no Try again, no
   * choice of it), that failure again (code and op `play`); else null. Never in `ask` or `off`.
   */
  readonly refuse: RefuseStart;
  /**
   * The controller's `movesOn` hook (CORE-20): should `ctx` fail now, its account's next copy plays, or
   * is offered. So a start that hangs isn't tried again: one waits 15 s for it, not 33.
   */
  readonly movesOn: (ctx: PlayContext) => boolean;
  /**
   * Plays a list row or an offer like an automatic try: the lease, `origin`, the film's position. A
   * copy of the origin's card plays without an `origin`, as what the person chose (CORE-20). Ends its
   * account's out mark first: the person asked for it. The origin itself is `retryOrigin`.
   */
  choose(candidate: SourceCandidate): Promise<void>;
  /**
   * Try again: the run's origin itself, from its own account, without an origin; ends that
   * account's out mark first. If it fails again, a new run starts, as for any failure.
   */
  retryOrigin(): Promise<void>;
  /**
   * The person left the player: a film's or an episode's copy that failed may start by itself again.
   * Until then, `auto` leaves it out, whichever account it is in; the person may still choose it.
   */
  leave(): void;
  /** Stops listening and cancels a run (the root's stop, tests). */
  dispose(): void;
}

/** What the composition root holds. */
export interface OtherSourcesHandle extends OtherSources {
  /**
   * Reads the stored setting (salon-library open); a `setMode` made meanwhile wins. A stored value
   * that isn't a mode is ignored (the default stays). Never rejects: a failed read logs its code.
   */
  load(): Promise<void>;
}

export interface OtherSourcesDeps {
  /**
   * Every try is `play()`. No pool: `PlayHolds`, around the controller's resolver, holds a copy's
   * session at each resolve (ADR-0020 §1.1).
   */
  readonly playback: Pick<PlaybackController, 'state' | 'position' | 'play'>;
  /**
   * The controller's `intents` (PlaybackControllerHandle): a zap press, Back, a newer play or a
   * stop, seen at once, before its state changes. While the policy looks or tries, one that isn't
   * its own `play()` cancels the run (ADR-0020 §3.3 item 7).
   */
  readonly intents: ReadableStore<number>;
  readonly finder: Pick<SourceFinder, 'find'>;
  /** SessionService.accounts: the order, the last status, the countdown. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /**
   * Grouped Live TV's sources of the row playing (ADR-0020 §4.9): its other sources are the
   * candidates at once. The finder is asked for the accounts it is without (CORE-21c), and for all of
   * them when it is null.
   */
  readonly sourcesOf?: (ctx: PlayContext) => readonly SourceCandidate[] | null;
  /**
   * Where an episode sits in its series (`FindOrigin.episode`), read from the origin's series
   * details: the root binds the CatalogueService's (the account in use, round 13), later
   * `AccountCatalogues.of(origin.accountId)` (ADR-0020 §12). Absent, null or failing: an episode
   * is found in no other account.
   */
  readonly episodePlace?: (origin: PlayOrigin, signal: AbortSignal) => Promise<EpisodePlace | null>;
  /**
   * The cards met in this session, and what decides the order of a card's copies (CORE-20). Absent, or
   * no card of what plays (one account chosen, a channel): every copy is another account's, as before.
   */
  readonly cards?: Pick<CardMemory, 'of'> & {
    readonly choice: (card: TitleCard) => CopyChoice;
    /** The same episode in another series of its card, read then (`CardEpisodes.same`). */
    readonly same: (
      episode: EpisodeRef,
      series: AccountItem,
      signal: AbortSignal,
    ) => Promise<EpisodeCopy | null>;
  };
  /** `salon-library`, for the setting record. */
  readonly db: Db;
  readonly clock: Clock;
  readonly log: Logger;
  readonly limits?: Partial<OtherSourcesLimits>;
}

// ---------------------------------------------------------------------------------------------
// The policy (PLY-28)
// ---------------------------------------------------------------------------------------------

type Failed = Extract<PlaybackState, { readonly s: 'failed' }>;

/** A try's end: its first frame, its failure, or a newer action before either. */
type Outcome =
  | { readonly kind: 'played' }
  | { readonly kind: 'failed'; readonly state: Failed }
  | { readonly kind: 'cancelled' };

/** A context the policy handed to `play()`, until its first frame or its failure. */
interface Pending {
  readonly ctx: PlayContext;
  readonly settle: (outcome: Outcome) => void;
}

/** One failure being handled. */
interface Run {
  /**
   * The next copy of its account that followed and failed too takes its place, and the origin's, when
   * what failed had never shown a picture (`played`; C20).
   */
  failure: FailedPlay;
  origin: PlayOrigin;
  /**
   * What failed is the copy that showed the last picture, here or in an earlier session: the title keeps
   * to it (OD-26).
   */
  readonly played: boolean;
  /** What failed had no `origin`, whatever it stands for: its account's next copy has none either. */
  readonly chosen: boolean;
  /**
   * Aborts the run's finds (a zap, Back, a newer play, a stop, a newer failure). An offer that is
   * chosen while they go on ends them too, and has its own for what follows.
   */
  ac: AbortController;
  /**
   * Where a film's copy and Try again start: where the failed play was, else where it was started
   * (ADR-0020 §3.3 item 3). Read once, when the run starts.
   */
  readonly startAt: number | undefined;
  /** Accounts tried, in order, once each: "Also tried". */
  readonly tried: AccountId[];
  /** `ask`: the account's own, then the others', as they are found; one that fails leaves (B7). */
  candidates: readonly SourceCandidate[];
  /** `ask`: the offers on the screen, each in its place. */
  offers: readonly SourceCandidate[];
  /** `ask`: those chosen that didn't play. */
  readonly dropped: CopyKey[];
  /** `ask`: the other accounts are being looked in. */
  finding: boolean;
  /** `ask`: the look ended with every place taken by a sure copy: accounts may be left. */
  isFull: boolean;
  /** Tries made: the `trying` state's number. */
  attempts: number;
  /** The copies whose stream or server failed in this run: the same server would give the same. */
  readonly refused: CopyKey[];
  /** One of them is named 4K: this device may not play such a file, or its network carry it. */
  has4KFailed: boolean;
  /** What the finds of this run left open. */
  doubt?: OtherSourcesDoubt;
}

/** A device `Setting` in `salon-library` (03 §5.2). */
interface SettingRecord {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

/** An account-wide failure's mark (`auto`). */
interface OutMark {
  readonly code: ErrorCode;
  /** `Clock.monotonic()` at which it lapses. */
  readonly until: number;
  /** The account's last answered check when it was marked: a newer one answering Active ends it. */
  readonly checkedAt: number;
}

/**
 * salon-library's `settings` store. Named here and checked against `LIBRARY_STORES` by its type
 * only: with a runtime import of library-db.ts, the bundler (rolldown 1.2) put this whole module
 * in the first download, though only the player's lazy chunks use it (US-65; observed, the cause
 * UNVERIFIED). A rename of the store fails the type check here.
 */
const SETTINGS_STORE: typeof LIBRARY_STORES.settings = 'settings';

const LEVEL_ORDER: Readonly<Record<MatchLevel, number>> = { exact: 0, likely: 1, differs: 2 };

/** Statuses that leave an account out of other sources (ADR-0020 §1.5): not `unknown` (OD-10). */
const LEFT_OUT: ReadonlySet<string> = new Set(['expired', 'banned', 'disabled']);

const isMode = (value: unknown): value is OtherSourcesMode =>
  (OTHER_SOURCES_MODES as readonly unknown[]).includes(value);

/** Whether an account takes part (ADR-0020 §1.5): not expired, banned or disabled, time left. */
const takesPart = (view: AccountView): boolean =>
  !LEFT_OUT.has(view.status.state) && view.countdown.band !== 'expired';

/** The item a context plays for the person: its origin, else itself. */
function originOf(ctx: PlayContext): PlayOrigin {
  if (ctx.origin !== undefined) return ctx.origin;
  const { accountId, itemKey, item, seriesId, langHint } = ctx;
  return {
    accountId,
    itemKey,
    item,
    ...(seriesId === undefined ? {} : { seriesId }),
    ...(langHint === undefined ? {} : { langHint }),
  };
}

/** Best level first; within a level the order given (saved order, then the provider's). */
function byLevel(candidates: readonly SourceCandidate[]): readonly SourceCandidate[] {
  return candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort(
      (a, b) =>
        LEVEL_ORDER[a.candidate.level] - LEVEL_ORDER[b.candidate.level] || a.index - b.index,
    )
    .map(({ candidate }) => candidate);
}

type CopyKey = Pick<SourceCandidate, 'accountId' | 'itemKey'>;
const serverOf = ({ itemKey }: CopyKey) => splitItemKey(itemKey)?.libraryKey;
const sameCopy = (a: CopyKey, b: CopyKey): boolean =>
  a.accountId === b.accountId && a.itemKey === b.itemKey;
/** Two subscriptions on one server share their keys, so a copy's name says its account too. */
const copyId = ({ accountId, itemKey }: CopyKey): string => `${accountId} ${itemKey}`;

const candidateAt =
  (level: MatchLevel) =>
  ({ accountId, item, itemKey, langHint }: AccountItem): SourceCandidate => ({
    accountId,
    item,
    itemKey,
    langHint,
    level,
  });

/** An account's row in the sheet, from the finder's answer. */
function rowOf(search: AccountSearch, busy: readonly AccountId[]): SourceAccountRow {
  const base = { accountId: search.accountId, busy: busy.includes(search.accountId) };
  switch (search.state) {
    case 'found':
      return { ...base, copies: search.candidates, word: null };
    case 'waiting':
    case 'looking':
      return { ...base, copies: [], word: 'looking' };
    case 'not-found':
      return { ...base, copies: [], word: search.partly === true ? 'partly' : 'not-found' };
    case 'too-large':
      return { ...base, copies: [], word: 'too-large' };
    case 'failed':
      return { ...base, copies: [], word: 'no-answer' };
    case 'skipped':
      return {
        ...base,
        copies: [],
        word: search.why === 'no-secrets' ? 'login-missing' : search.why,
      };
  }
}

export function createOtherSources(deps: OtherSourcesDeps): OtherSourcesHandle {
  const { playback, finder, accounts, db, clock, log } = deps;
  const limits: OtherSourcesLimits = { ...OTHER_SOURCES_LIMITS, ...deps.limits };

  const mode = writable<OtherSourcesMode>(DEFAULT_OTHER_SOURCES_MODE);
  const state = writable<OtherSourcesState>({ s: 'idle' });
  const notice = writable<AccountId | 'version' | null>(null);
  const busy = writable<readonly AccountId[]>([]);
  const busyTimers = new Map<AccountId, Unsubscribe>();
  const out = new Map<AccountId, OutMark>();

  let run: Run | null = null;
  let pending: Pending | null = null;
  /** The policy's own `play()` is under way: the intent it bumps is its own. */
  let own = false;
  /** A `setMode` was made: a stored value read later doesn't replace it. */
  let chosen = false;
  /** The copy the notice names, until another context shows or `noticeMs` ends. */
  let noticeCtx: PlayContext | null = null;
  let noticeTimer: Unsubscribe | null = null;
  /**
   * A film's last position seen while this play lasts, for the copy's start and Try again
   * (ADR-0020 §3.3 item 3: where the play that failed was). `forgetPosition` drops it when that
   * play ends.
   */
  let lastAt: { readonly ctx: PlayContext; readonly sec: number } | null = null;
  /**
   * A copy of the card that a person chose (`ctx`), until its first frame. It counts once it plays:
   * should it show no picture, `as` says which source it was chosen from, as for any other copy.
   */
  let unproven: { readonly ctx: PlayContext; readonly as: PlayContext } | null = null;
  /** The last play that showed a picture. Not `lastAt`: a start that never shows one may say a place. */
  let shown: PlayContext | null = null;
  /**
   * The films' and episodes' copies that failed since the person came to the player, played or not.
   * None starts by itself again, so two that both stop can't follow each other without end. A channel
   * isn't here: an evening of zapping never leaves the player, and a channel's source comes back.
   */
  const failedHere = new Set<string>();
  /** Those whose account was only in use elsewhere: left out while its busy mark lasts, no longer. */
  const busyHere = new Set<string>();

  const set = (next: OtherSourcesState): void => {
    state.set(next);
  };

  const saved = (): readonly AccountView[] => [...accounts.get()].sort((a, b) => a.order - b.order);
  const several = (): boolean => accounts.get().length >= 2;
  const viewOf = (id: AccountId): AccountView | undefined =>
    accounts.get().find((view) => view.id === id);
  const takingPart = (id: AccountId): boolean => {
    const view = viewOf(id);
    return view !== undefined && takesPart(view);
  };

  // --- marks -----------------------------------------------------------------------------------

  function markBusy(id: AccountId): void {
    busyTimers.get(id)?.();
    busyTimers.set(
      id,
      clock.after(limits.busySkipMs, () => {
        busyTimers.delete(id);
        busy.update((ids) => ids.filter((one) => one !== id));
      }),
    );
    if (!busy.get().includes(id)) busy.update((ids) => [...ids, id]);
  }

  /** The out mark of `id` while it lasts, else null (a lapsed one is dropped). */
  function outMark(id: AccountId): OutMark | null {
    const mark = out.get(id);
    if (mark === undefined) return null;
    if (clock.monotonic() < mark.until) return mark;
    out.delete(id);
    return null;
  }

  /** An account-wide failure in `auto` mode: out for `accountOutMs`; a mark that lasts isn't renewed. */
  function markOut(id: AccountId, code: ErrorCode): void {
    if (outMark(id) !== null) return;
    out.set(id, {
      code,
      until: clock.monotonic() + limits.accountOutMs,
      checkedAt: viewOf(id)?.status.checkedAt ?? 0,
    });
    log.info('other sources: account out', { code });
  }

  function endOut(id: AccountId): void {
    out.delete(id);
  }

  /** Not to be started by itself, now. */
  const hasFailed = (copy: CopyKey): boolean =>
    failedHere.has(copyId(copy)) ||
    (busyHere.has(copyId(copy)) && busy.get().includes(copy.accountId));

  /**
   * Every failed state seen: the copy, unless the device had no network or its account was in use
   * elsewhere (neither says anything of it), the busy mark (any mode, for the list) and the out mark
   * (`auto`).
   */
  function noteFailure(st: Failed): void {
    if (!several()) return;
    const { code } = st.error;
    if (st.ctx.item.kind !== 'live' && code !== 'DEVICE_OFFLINE') {
      (code === 'ACCOUNT_BUSY' ? busyHere : failedHere).add(copyId(st.ctx));
    }
    if (code === 'ACCOUNT_BUSY') markBusy(st.ctx.accountId);
    if (mode.get() === 'auto' && ACCOUNT_WIDE_FAILURES.includes(code)) {
      markOut(st.ctx.accountId, code);
    }
  }

  // --- the notice ------------------------------------------------------------------------------

  function clearNotice(): void {
    noticeTimer?.();
    noticeTimer = null;
    noticeCtx = null;
    notice.set(null);
  }

  /**
   * A copy that takes the place of one of its own account, by the card: another version of the film
   * (CORE-20). Without a card a copy is its account's, as before.
   */
  const isVersion = (copy: PlayOrigin, before: AccountId): boolean =>
    copy.accountId === before && cardOf(copy) !== undefined;

  /** `ctx` plays in the place of a copy of account `before`. */
  function showNotice(ctx: PlayContext, before: AccountId): void {
    clearNotice();
    noticeCtx = ctx;
    notice.set(isVersion(ctx, before) ? 'version' : ctx.accountId);
    noticeTimer = clock.after(limits.noticeMs, () => {
      noticeTimer = null;
      noticeCtx = null;
      notice.set(null);
    });
  }

  // --- runs ------------------------------------------------------------------------------------

  /** Ends the run (and a try under way) with no word: a newer action, a newer failure, a stop. */
  function cancelRun(): void {
    const was = run;
    run = null;
    const p = pending;
    pending = null;
    if (was !== null) {
      was.ac.abort();
      log.info('other sources: cancelled');
    }
    p?.settle({ kind: 'cancelled' });
    if (state.get().s !== 'idle') set({ s: 'idle' });
  }

  /** Where a film goes on from: where this play was seen, else where it was started. */
  function placeOf(ctx: PlayContext): number | undefined {
    if (ctx.item.kind === 'live') return undefined;
    if (lastAt !== null && sameChosen(lastAt.ctx, ctx)) return lastAt.sec;
    return ctx.startAtSec;
  }

  /** The place of the failure in hand: the run's, else where `base` (the play now) is. */
  const placeNow = (base: PlayContext): number | undefined =>
    run === null ? placeOf(base) : run.startAt;

  /** A copy's context (ADR-0020 §3.3 item 3): the candidate's item, the base's list, the origin. */
  function copyContext(
    base: PlayContext,
    candidate: SourceCandidate,
    origin: PlayOrigin,
    startAt: number | undefined,
  ): PlayContext {
    return {
      accountId: candidate.accountId,
      item: candidate.item,
      itemKey: candidate.itemKey,
      langHint: candidate.langHint,
      ...(candidate.seriesId === undefined ? {} : { seriesId: candidate.seriesId }),
      ...(base.zapList === undefined ? {} : { zapList: base.zapList }),
      ...(startAt === undefined ? {} : { startAtSec: startAt }),
      origin,
    };
  }

  /** The origin itself, from its own account, with no origin (Try again; ADR-0020 §3.3 item 6). */
  function originContext(base: PlayContext, origin: PlayOrigin, startAt?: number): PlayContext {
    const { accountId, itemKey, item, seriesId, langHint } = origin;
    return {
      accountId,
      item,
      itemKey,
      ...(seriesId === undefined ? {} : { seriesId }),
      ...(langHint === undefined ? {} : { langHint }),
      ...(base.zapList === undefined ? {} : { zapList: base.zapList }),
      ...(startAt === undefined ? {} : { startAtSec: startAt }),
    };
  }

  /** The card of what the person chose, an episode's series'; undefined without one. */
  function cardOf(origin: PlayOrigin): TitleCard | undefined {
    const key = cardKeyOf(origin);
    return key === null || origin.item.kind === 'live' ? undefined : deps.cards?.of(key);
  }

  /**
   * The household has begun its card with this copy, an episode's series: it has a record, whenever
   * that was. By its key alone, because two accounts on one server share the record.
   */
  function isBegun(ctx: PlayContext): boolean {
    const card = cardOf(ctx);
    const begun = card === undefined ? undefined : deps.cards?.choice(card).begun;
    return begun !== undefined && begun.itemKey === cardKeyOf(ctx);
  }

  /** A copy with no origin: its record is its own, and the list it came from goes on (`listWith`). */
  function ownContext(
    base: PlayContext,
    candidate: SourceCandidate,
    origin: PlayOrigin,
    startAt: number | undefined,
  ): PlayContext {
    const list = base.zapList;
    return {
      ...originContext(base, candidate, startAt),
      ...(list === undefined ? {} : { zapList: listWith(list, candidate, origin.accountId) }),
    };
  }

  /**
   * The context of a copy that a person chose. One of the card is what they chose (ADR-0020 §12.3): it
   * has no origin.
   */
  const chosenContext: typeof copyContext = (base, candidate, origin, startAt) => {
    const as = copyContext(base, candidate, origin, startAt);
    const key = cardKeyOf(candidate);
    if (cardOf(origin)?.sources.some(({ itemKey }) => itemKey === key) !== true) return as;
    const ctx = ownContext(base, candidate, origin, startAt);
    unproven = { ctx, as };
    return ctx;
  };

  /**
   * The context of the copy that follows one of its own account by itself (DESIGN.md §7's table): as
   * the one it follows, so with no origin when that one had none. After a copy that a person chose and
   * that showed no picture, it counts once it plays too: until then it stands for the same source.
   */
  const nextContext: typeof copyContext = (base, candidate, origin, startAt) => {
    const as = copyContext(base, candidate, origin, startAt);
    if (run?.chosen !== true) return as;
    const ctx = ownContext(base, candidate, origin, startAt);
    if (base.origin !== undefined) unproven = { ctx, as };
    return ctx;
  };

  /**
   * The copies of its own account that may follow a film's (DESIGN.md §7; OD-26), known without a
   * lookup; an episode's, the series that may have it ({@link inSeries}). `asked`: also those where one
   * of the two doesn't say its language, and those that failed before, which only a person may choose.
   * None without a card.
   */
  function nextOf(ctx: PlayContext, asked: boolean): readonly SourceCandidate[] {
    const { cards } = deps;
    const [card, key] = [cardOf(ctx), cardKeyOf(ctx)];
    const failed = card?.sources.find(
      ({ accountId, itemKey }) => accountId === ctx.accountId && itemKey === key,
    );
    if (cards === undefined || card === undefined || failed === undefined) return [];
    const choice = cards.choice(card);
    const next = nextCopies(card, failed, choice).map(candidateAt('exact'));
    if (!asked) return next.filter((copy) => !hasFailed(copy));
    return [...next, ...unstatedCopies(card, failed, choice).map(candidateAt('likely'))];
  }

  /** Those that follow this run's failure: none after one that the same account would repeat. */
  const nextIn = ({ failure }: Run, asked: boolean): readonly SourceCandidate[] =>
    NEXT_COPY_TRIGGERS.includes(failure.error.code) ? nextOf(failure.ctx, asked) : [];

  const isEpisode = ({ failure }: Run): boolean => failure.ctx.item.kind === 'episode';

  /**
   * The episode that failed, in each of those `series`, or in the first one that has it and where it
   * hasn't failed too.
   */
  async function inSeries(
    { failure, ac }: Run,
    series: readonly SourceCandidate[],
    all: boolean,
  ): Promise<readonly SourceCandidate[]> {
    const { accountId, itemKey, seriesId = '' } = failure.ctx;
    const sources = cardOf(failure.ctx)?.sources ?? [];
    const found: SourceCandidate[] = [];
    for (const next of series) {
      const copy = sources.find((one) => sameCopy(one, next));
      if (copy === undefined || deps.cards === undefined) continue;
      const same = await deps.cards.same({ accountId, itemKey, seriesId }, copy, ac.signal);
      if (same === null || (!all && hasFailed(same))) continue;
      found.push({ ...candidateAt(next.level)(same), seriesId: same.seriesId });
      if (!all) break;
    }
    return found;
  }

  /** One account's copies as the card orders them (its 4K one first); then the others, as found. */
  function inCardOrder(
    { origin }: Run,
    copies: readonly SourceCandidate[],
  ): readonly SourceCandidate[] {
    const card = origin.item.kind === 'movie' ? cardOf(origin) : undefined;
    if (card === undefined || deps.cards === undefined) return copies;
    const order = copiesInOrder(card, deps.cards.choice(card)).map(({ itemKey }) => itemKey);
    const place = ({ itemKey }: SourceCandidate): number =>
      order.includes(itemKey) ? order.indexOf(itemKey) : order.length;
    return [...copies].sort((a, b) => place(a) - place(b));
  }

  /** What a state's context stands for: a copy chosen that hasn't played yet is still a try. */
  const standing = (ctx: PlayContext): PlayContext =>
    unproven !== null && unproven.ctx === ctx ? unproven.as : ctx;

  /** The policy's own `play()`: the intent it bumps is its own. */
  function playOwn(ctx: PlayContext): void {
    own = true;
    try {
      void playback.play(ctx);
    } finally {
      own = false;
    }
  }

  /** Plays `ctx` and waits for its first frame or its failure, or a newer action. */
  function attempt(ctx: PlayContext): Promise<Outcome> {
    return new Promise<Outcome>((resolve) => {
      pending = { ctx, settle: resolve };
      playOwn(ctx);
    });
  }

  /**
   * What to look for (`FindOrigin`), for an episode once its place is read; null when it can't
   * be looked for (an episode with no series or place).
   */
  async function findOriginOf(origin: PlayOrigin, signal: AbortSignal): Promise<FindOrigin | null> {
    const { accountId, item, seriesId } = origin;
    if (item.kind !== 'episode') return { accountId, item };
    const placeOfEpisode = deps.episodePlace;
    if (placeOfEpisode === undefined || seriesId === undefined || seriesId === '') return null;
    try {
      const place = await placeOfEpisode(origin, signal);
      if (place === null) return null;
      return { accountId, item, episode: { seriesId, season: place.season, number: place.number } };
    } catch (caught) {
      log.debug('other sources: no episode place', { code: toAppError(caught, 'play').code });
      return null;
    }
  }

  /** A find for `origin`, an episode's place read first. Never rejects. */
  function startFind(
    origin: PlayOrigin,
    opts: FindOpts & { readonly signal: AbortSignal },
  ): FindRun {
    const others = saved().filter(
      (view) => view.id !== origin.accountId && !(opts.exclude ?? []).includes(view.id),
    );
    const results = writable<readonly AccountSearch[]>(
      others.map((view) => ({ state: 'waiting', accountId: view.id })),
    );
    const done = (async (): Promise<readonly AccountSearch[]> => {
      const what = await findOriginOf(origin, opts.signal);
      if (what === null) {
        const none = others.map((view): AccountSearch => ({
          state: 'not-found',
          accountId: view.id,
          partly: true,
        }));
        results.set(none);
        return none;
      }
      const inner = finder.find(what, opts);
      results.set(inner.results.get());
      const stop = inner.results.subscribe((rows) => {
        results.set(rows);
      });
      try {
        const rows = await inner.done;
        results.set(rows);
        return rows;
      } finally {
        stop();
      }
    })();
    return { results, done };
  }

  /** A grouped Live TV row's sources, without the failed account's (ADR-0020 §4.9); else none. */
  function rowSources({ failure: { ctx: base }, origin }: Run): readonly SourceCandidate[] {
    return (deps.sourcesOf?.(base) ?? []).filter(
      (source) => source.accountId !== origin.accountId && source.accountId !== base.accountId,
    );
  }

  /** Accounts left out of a run's finds besides the origin's: the copy's, when a copy failed (A15). */
  const baseExclude = (r: Run): AccountId[] =>
    r.failure.ctx.accountId === r.origin.accountId ? [] : [r.failure.ctx.accountId];

  /** A copy failed in this run: whether another server is worth trying before its own (CORE-21). */
  function noteRefusal(r: Run, { error, ctx }: Pick<Failed, 'error' | 'ctx'>): void {
    const { code } = error;
    if (NEXT_COPY_TRIGGERS.includes(code) || code === 'PROVIDER_UNREACHABLE') r.refused.push(ctx);
    if (NEXT_COPY_TRIGGERS.includes(code) && isNamed4K(ctx)) r.has4KFailed = true;
  }

  /** Those on the servers that haven't failed first, else in the order given. */
  function otherServersFirst(
    r: Run,
    candidates: readonly SourceCandidate[],
  ): readonly SourceCandidate[] {
    const refused = new Set(r.refused.map(serverOf));
    const isLast = (c: SourceCandidate): boolean => refused.has(serverOf(c));
    return [...candidates.filter((c) => !isLast(c)), ...candidates.filter(isLast)];
  }

  /** An account that a find couldn't look at whole, that didn't answer or was left out may have a copy. */
  function noteDoubt(r: Run, rows: readonly AccountSearch[]): void {
    const isPartly = (row: AccountSearch): boolean =>
      ['too-large', 'failed', 'skipped'].includes(row.state) ||
      (row.state === 'not-found' && row.partly === true);
    if (rows.some(isPartly)) r.doubt ??= 'partly';
  }

  /** The other accounts, but those `done`, that the run leaves out: they may have a copy too. */
  function leftOut(
    r: Run,
    isOut: (view: AccountView) => boolean,
    done?: ReadonlySet<AccountId>,
  ): readonly AccountId[] {
    const mine = [r.origin.accountId, r.failure.ctx.accountId];
    const views = accounts
      .get()
      .filter((view) => !mine.includes(view.id) && done?.has(view.id) !== true && isOut(view));
    if (views.length > 0) r.doubt ??= 'partly';
    return views.map(({ id }) => id);
  }

  /** `none`, and what may still be true (CORE-21). */
  function endWithNone(r: Run): void {
    const { failure, tried } = r;
    // After a try, the words are the names of those tried.
    const doubt = tried.length === 0 ? r.doubt : undefined;
    set({ s: 'none', failure, tried: [...tried], ...(doubt === undefined ? {} : { doubt }) });
  }

  /** `ask`: what every other account has, told to `found` account by account; a row's sources at once. */
  async function lookEverywhere(
    r: Run,
    found: (copies: readonly SourceCandidate[], isLast: boolean) => void,
  ): Promise<void> {
    const { signal } = r.ac;
    const inRow = rowSources(r).filter(({ accountId }) => takingPart(accountId));
    if (inRow.length > 0) {
      // After the controller's own turn: the failure is told first.
      await Promise.resolve();
      if (!signal.aborted) found(inRow, false);
      // Cancelled, or every place is taken.
      if (signal.aborted) return;
    }
    const find = startFind(r.origin, {
      mode: 'all',
      signal,
      exclude: [...baseExclude(r), ...new Set(inRow.map(({ accountId }) => accountId))],
      refused: r.refused.map(({ accountId }) => accountId),
      skipSilent: true,
      failure: r,
    });
    const seen = new Set<AccountId>();
    const take = (rows: readonly AccountSearch[], isLast: boolean): void => {
      if (signal.aborted) return;
      const answers = rows.filter((row) => row.state === 'found' && !seen.has(row.accountId));
      for (const { accountId } of answers) seen.add(accountId);
      found(
        answers.flatMap((row) => (row.state === 'found' ? inCardOrder(r, row.candidates) : [])),
        isLast,
      );
    };
    const isOpen = ({ state: answer }: AccountSearch): boolean =>
      answer === 'waiting' || answer === 'looking';
    const stop = find.results.subscribe((rows) => {
      // The last answer comes with the end: one change on the screen, not two.
      if (rows.some(isOpen)) take(rows, false);
    });
    const rows = await find.done;
    stop();
    take(rows, true);
    if (!signal.aborted) noteDoubt(r, rows);
  }

  /**
   * `ask` (ADR-0020 §3.4): every other account looked in, and up to `maxOffers` offers as they are found.
   * The account's own next copy is offered at once, an episode's once its series' lists are read. One of
   * them may be chosen before the others are found: the look stops, and goes on should it not play.
   */
  async function offer(r: Run): Promise<void> {
    const { signal } = r.ac;
    const add = (copies: readonly SourceCandidate[], isLast = false): void => {
      const isNew = (copy: SourceCandidate): boolean =>
        ![...r.candidates, ...r.dropped].some((one) => sameCopy(one, copy));
      const more = copies.filter(isNew);
      if (more.length === 0) return;
      r.candidates = [...r.candidates, ...more];
      if (isLast) return;
      showOffers(r);
      // With every place taken, nothing that comes now would be shown.
      if (r.offers.length < limits.maxOffers) return;
      r.ac.abort();
      r.isFull = true;
      endLook(r);
    };
    const next = nextIn(r, true);
    if (!isEpisode(r)) add(next);
    // Those known at one moment, the best first.
    const looking = lookEverywhere(r, (copies, isLast) => {
      const mayPlay = copies.filter((c) => takingPart(c.accountId));
      add(byLevel(otherServersFirst(r, mayPlay)), isLast);
    });
    if (isEpisode(r) && next.length > 0) {
      const own = await inSeries(r, next, true);
      if (signal.aborted) return;
      add(own);
    }
    await looking;
    if (!signal.aborted) endLook(r);
  }

  function endLook(r: Run): void {
    r.finding = false;
    showOffers(r);
  }

  /**
   * `offers` with what is left, else `none` (B1, B2, B7), or `looking` while they are looked for: one
   * "Play from ‹nickname›" per account, its best copy left, at most `maxOffers`. One that is there keeps
   * its place; the next go after it (CORE-21b): in the order they are found, the last place kept for a
   * sure one, then, once every account has answered, the best level first, another server first in it.
   */
  function showOffers(r: Run): void {
    const offers = r.offers.filter((offer) => r.candidates.some((one) => sameCopy(one, offer)));
    // Each account's are best first, so its first is its best.
    const others = r.finding ? r.candidates : byLevel(otherServersFirst(r, r.candidates));
    for (const copy of others) {
      const places = limits.maxOffers - (r.finding && copy.level !== 'exact' ? 1 : 0);
      if (offers.length >= places) continue;
      if (!offers.some(({ accountId }) => accountId === copy.accountId)) offers.push(copy);
    }
    const { failure, finding } = r;
    const before = state.get();
    const isSame =
      before.s === 'offers' &&
      (before.looking === true) === finding &&
      offers.length === r.offers.length &&
      offers.every((offer, at) => offer === r.offers[at]);
    r.offers = offers;
    if (isSame) return;
    if (offers.length === 0 && finding) {
      set({ s: 'looking', failure, offering: true });
      return;
    }
    log.info('other sources: offers', { offers: offers.length });
    if (offers.length === 0) endWithNone(r);
    else set({ s: 'offers', failure, offers, ...(finding ? { looking: true } : {}) });
  }

  /**
   * The next account's exact candidates in `auto` mode, or null when no account is left: a grouped row's
   * sources first, as they are known, then the finder's (CORE-21c). Among those found, another server
   * than the one that failed, then the one named 4K (OD-26), unless one failed already, then the saved
   * order (CORE-21b).
   */
  async function nextAccount(
    r: Run,
    done: ReadonlySet<AccountId>,
  ): Promise<{ readonly accountId: AccountId; readonly exact: readonly SourceCandidate[] } | null> {
    const isOut = (view: AccountView): boolean =>
      !takesPart(view) || outMark(view.id) !== null || busy.get().includes(view.id);
    const skip = new Set<AccountId>([...baseExclude(r), ...done, ...leftOut(r, isOut, done)]);
    const usable = (c: SourceCandidate): boolean => c.level === 'exact' && !skip.has(c.accountId);
    const sources = rowSources(r);
    const first = otherServersFirst(r, sources).find(usable);
    if (first !== undefined) {
      // After the controller's own turn: the failure is told first.
      await Promise.resolve();
      return {
        accountId: first.accountId,
        exact: sources.filter((c) => usable(c) && c.accountId === first.accountId),
      };
    }
    const rows = await startFind(r.origin, {
      mode: 'first',
      signal: r.ac.signal,
      exclude: [...skip],
      refused: r.refused.map(({ accountId }) => accountId),
      skipSilent: true,
      failure: r,
    }).done;
    noteDoubt(r, rows);
    const refused = new Set(r.refused.map(serverOf));
    let best: { readonly exact: readonly SourceCandidate[]; readonly rank: number } | null = null;
    for (const row of rows) {
      if (row.state !== 'found' || skip.has(row.accountId)) continue;
      const exact = inCardOrder(r, row.candidates.filter(usable));
      const [copy] = exact;
      if (copy === undefined) {
        r.doubt = 'unsure';
        continue;
      }
      const rank =
        (refused.has(serverOf(copy)) ? 2 : 0) + (isNamed4K(copy) === r.has4KFailed ? 1 : 0);
      if (best === null || rank < best.rank) best = { exact, rank };
    }
    const accountId = best?.exact[0]?.accountId;
    return best === null || accountId === undefined ? null : { accountId, exact: best.exact };
  }

  /**
   * `auto` (ADR-0020 §3.3): exact copies, account by account, 2 per account, 3 in all, the accounts of
   * a server that has just failed after the others (CORE-21). First the next
   * copy of the account that failed, whose second copy it is (OD-26). When it fails too, and the first
   * one had never shown a picture either, it is the one that the others take the place of: the failure
   * and the origin are its own. One that had played keeps its place. No copy that failed since the person
   * came to the player: an account that has no other was tried, and the panel says so.
   */
  async function switchOver(r: Run): Promise<void> {
    const copies = nextIn(r, false);
    const [next] = isEpisode(r) && copies.length > 0 ? await inSeries(r, copies, false) : copies;
    if (run !== r) return;
    if (next !== undefined) {
      // After the controller's own turn: the failure is told, then the next play starts.
      await Promise.resolve();
      const outcome = run === r ? await tryCopy(r, next, nextContext) : null;
      if (outcome === null) return;
      if (!r.played) {
        const { error, external } = outcome.state;
        const ctx = standing(outcome.state.ctx);
        r.failure = { ctx, error, external };
        r.origin = originOf(ctx);
      }
      set({ s: 'looking', failure: r.failure });
    }
    const done = new Set<AccountId>();
    while (r.attempts < limits.maxTries) {
      const next = await nextAccount(r, done);
      if (run !== r) return;
      if (next === null) break;
      const { accountId } = next;
      const exact = next.exact.filter((copy) => !hasFailed(copy));
      if (exact.length === 0 && !r.tried.includes(accountId)) r.tried.push(accountId);
      let tries = 0;
      for (const candidate of exact) {
        if (tries >= limits.maxTriesPerAccount || r.attempts >= limits.maxTries) break;
        tries += 1;
        const outcome = await tryCopy(r, candidate);
        if (outcome === null) return;
        // ACCOUNT_BUSY and the account-wide failures end the account's turn (A4, A9).
        const { code } = outcome.state.error;
        if (code === 'ACCOUNT_BUSY' || ACCOUNT_WIDE_FAILURES.includes(code)) break;
      }
      done.add(accountId);
    }
    log.info('other sources: none played', { tried: r.tried.length });
    endWithNone(r);
  }

  /**
   * One try of a run: `trying`, then `play()`, with the context that `contextOf` gives: a copy's, one
   * that a person chose, or the account's next. Null when it played (the run ended with the notice)
   * or the run was cancelled; else its failure.
   */
  async function tryCopy(
    r: Run,
    candidate: SourceCandidate,
    contextOf = copyContext,
  ): Promise<Extract<Outcome, { readonly kind: 'failed' }> | null> {
    r.attempts += 1;
    const n = r.attempts;
    const { failure } = r;
    const before = failure.ctx.accountId;
    const { accountId } = candidate;
    const version = isVersion(candidate, before);
    // Another version isn't "Also tried: ‹nickname›": the failure on screen is that account's.
    if (!version && !r.tried.includes(accountId)) r.tried.push(accountId);
    set({ s: 'trying', failure, accountId, attempt: n, ...(version ? { version } : {}) });
    log.info('other sources: trying', { try: n });
    const ctx = contextOf(r.failure.ctx, candidate, r.origin, r.startAt);
    const outcome = await attempt(ctx);
    if (run !== r || outcome.kind === 'cancelled') return null;
    if (outcome.kind === 'played') {
      run = null;
      // One of its own account's plays: the other accounts aren't looked in any more.
      r.ac.abort();
      log.info('other sources: switched', { try: n });
      set({ s: 'idle' });
      showNotice(ctx, before);
      return null;
    }
    log.info('other sources: try failed', { try: n, code: outcome.state.error.code });
    noteRefusal(r, outcome.state);
    return outcome;
  }

  /** A failed state that isn't a try of the policy: a new run, or nothing (ADR-0020 §3.2). */
  function startRun(st: Failed): void {
    cancelRun();
    const how = mode.get();
    const { code } = st.error;
    if (how === 'off' || !several() || !FALLBACK_TRIGGERS.includes(code)) return;
    const ctx = standing(st.ctx);
    const origin = originOf(ctx);
    const r: Run = {
      failure: { ctx, error: st.error, external: st.external },
      origin,
      played: (shown !== null && sameCopy(shown, st.ctx)) || isBegun(st.ctx),
      chosen: st.ctx.origin === undefined,
      ac: new AbortController(),
      startAt: placeOf(ctx),
      tried: [],
      candidates: [],
      offers: [],
      dropped: [],
      finding: how === 'ask',
      isFull: false,
      attempts: 0,
      refused: [],
      has4KFailed: false,
    };
    noteRefusal(r, st);
    run = r;
    set({ s: 'looking', failure: r.failure, ...(how === 'ask' ? { offering: true } : {}) });
    log.info('other sources: looking', { mode: how, kind: origin.item.kind, code });
    void (how === 'ask' ? offer(r) : switchOver(r));
  }

  /**
   * A candidate chosen during a run that offers or found nothing (B3, B7): a try of that run. A
   * chosen offer that fails brings the others back without it, under the run's failure.
   */
  async function chooseInRun(r: Run, candidate: SourceCandidate): Promise<void> {
    // Nothing is asked beside a picture that starts.
    r.ac.abort();
    r.ac = new AbortController();
    const outcome = await tryCopy(r, candidate, chosenContext);
    if (outcome === null || run !== r) return;
    r.candidates = r.candidates.filter((c) => !sameCopy(c, candidate));
    r.dropped.push(candidate);
    // What was found is remembered: the look goes on where it stopped.
    r.finding = r.finding || r.isFull;
    r.isFull = false;
    showOffers(r);
    if (r.finding) void offer(r);
  }

  /**
   * A candidate chosen with no run to keep (from ⋯ More while something plays, or while a run still
   * looks or tries): a play of its own. It plays: the notice. It fails: a run on its failure (A15).
   */
  function chooseAlone(ctx: PlayContext, before: AccountId): Promise<void> {
    return new Promise<void>((resolve) => {
      pending = {
        ctx,
        settle(outcome) {
          if (outcome.kind === 'played') showNotice(ctx, before);
          if (outcome.kind === 'failed') startRun(outcome.state);
          resolve();
        },
      };
      playOwn(ctx);
    });
  }

  // --- listening -------------------------------------------------------------------------------

  /**
   * A film's position belongs to one play (`lastAt`). It goes when nothing plays (a stop), and on
   * any state of a play that is neither the one it was seen in nor the policy's try under way:
   * another item, or the same film started again (Start over, a Resume elsewhere, a start refused
   * at once). Such a play starts at its own `startAtSec`. A recovery and a reopen keep their
   * context, and a copy's try is `pending` while the failed play's position is still the one to
   * use (a chosen copy that fails goes on from it).
   */
  function forgetPosition(st: PlaybackState): void {
    if (lastAt === null || st.s === 'releasing') return;
    if (st.s === 'idle' || (st.ctx !== lastAt.ctx && st.ctx !== pending?.ctx)) lastAt = null;
  }

  function onState(st: PlaybackState): void {
    forgetPosition(st);
    if (st.s === 'releasing') return;
    if (st.s === 'idle' || st.s === 'playing' || st.ctx !== unproven?.ctx) unproven = null;
    if (st.s === 'playing') shown = st.ctx;
    if (st.s === 'failed') noteFailure(st);
    if (noticeCtx !== null && (st.s === 'idle' || st.ctx !== noticeCtx)) clearNotice();
    const p = pending;
    if (p !== null && st.s !== 'idle' && st.ctx === p.ctx) {
      if (st.s === 'playing') {
        pending = null;
        p.settle({ kind: 'played' });
      } else if (st.s === 'failed') {
        pending = null;
        p.settle({ kind: 'failed', state: st });
      }
      return;
    }
    // Anything else is newer than the run: its failure starts a run of its own.
    if (st.s === 'failed') {
      startRun(st);
      return;
    }
    if (run !== null || pending !== null) cancelRun();
  }

  function onIntent(): void {
    if (own) return;
    if (noticeCtx !== null) clearNotice();
    const s = state.get().s;
    // While it looks or tries, a zap press, Back, a newer play or a stop ends it; offers and "none"
    // wait for the state (a zap's settle, Try again, a play).
    const under = s === 'looking' || s === 'trying' || run?.finding === true;
    if (under || (run === null && pending !== null)) cancelRun();
  }

  function onPosition(at: { readonly current: number }): void {
    const st = playback.state.get();
    if (st.s !== 'playing' && st.s !== 'recovering' && st.s !== 'starting') return;
    if (st.ctx.item.kind === 'live' || !(at.current > 0)) return;
    lastAt = { ctx: st.ctx, sec: at.current };
  }

  /** A newer check answering Active ends an account's out mark (ADR-0020 §3.3 item 8). */
  function onAccounts(views: readonly AccountView[]): void {
    for (const view of views) {
      const mark = out.get(view.id);
      if (mark === undefined) continue;
      if (view.status.state === 'active' && view.status.checkedAt > mark.checkedAt) endOut(view.id);
    }
  }

  const subscriptions: Unsubscribe[] = [
    playback.state.subscribe(onState),
    deps.intents.subscribe(onIntent),
    playback.position.subscribe(onPosition),
    accounts.subscribe(onAccounts),
    mode.subscribe(() => {
      // A run made under another mode isn't this one's.
      cancelRun();
    }),
  ];

  /** The context of the failure in hand: the run's, else the controller's (starting to failed). */
  function baseContext(): PlayContext | null {
    if (run !== null) return run.failure.ctx;
    const st = playback.state.get();
    return st.s === 'idle' || st.s === 'releasing' ? null : standing(st.ctx);
  }

  /** Try again (ADR-0020 §3.3 item 6): the origin from its own account; its out mark ends. */
  function retryOrigin(): Promise<void> {
    const base = baseContext();
    if (base === null) return Promise.resolve();
    const origin = originOf(base);
    const startAt = placeNow(base);
    endOut(origin.accountId);
    clearNotice();
    cancelRun();
    log.info('other sources: try again', { kind: origin.item.kind });
    own = true;
    try {
      return playback.play(originContext(base, origin, startAt));
    } finally {
      own = false;
    }
  }

  /** A list row or an offer (ADR-0020 §3.7): the lease, the film's position; its out mark ends. */
  function choose(candidate: SourceCandidate): Promise<void> {
    const base = baseContext();
    if (base === null) return Promise.resolve();
    const origin = originOf(base);
    if (sameCopy(candidate, origin)) return retryOrigin();
    endOut(candidate.accountId);
    clearNotice();
    const r = run;
    const s = state.get().s;
    if (r !== null && (s === 'offers' || s === 'none')) return chooseInRun(r, candidate);
    const startAt = placeNow(base);
    cancelRun();
    return chooseAlone(chosenContext(base, candidate, origin, startAt), base.accountId);
  }

  return {
    mode,
    state,
    notice,
    busy,

    async load() {
      try {
        const record = await db.get<SettingRecord>(SETTINGS_STORE, OTHER_SOURCES_SETTING);
        const value = record?.value;
        if (!chosen && isMode(value)) mode.set(value);
      } catch (caught) {
        log.warn('other sources: the setting was not read', {
          code: toAppError(caught, 'load-library').code,
        });
      }
    },

    setMode(next) {
      const before = mode.get();
      chosen = true;
      mode.set(next);
      const record: SettingRecord = {
        key: OTHER_SOURCES_SETTING,
        value: next,
        updatedAt: clock.now(),
      };
      return new Promise<void>((resolve) => {
        resolve(db.put<SettingRecord>(SETTINGS_STORE, record));
      }).then(
        () => undefined,
        (caught: unknown) => {
          const error = toAppError(caught, 'save-settings');
          log.warn('other sources: the setting was not saved', { code: error.code });
          if (mode.get() === next) mode.set(before);
          throw new AppFailure(error);
        },
      );
    },

    list(signal) {
      const st = playback.state.get();
      const base = baseContext();
      if (base === null || !several()) return null;
      const origin = originOf(base);
      const playing =
        st.s === 'starting' || st.s === 'playing' || st.s === 'recovering'
          ? { accountId: st.ctx.accountId, itemKey: st.ctx.itemKey }
          : null;
      // An episode's copies aren't its card's: they are looked for in each account.
      const card = origin.item.kind === 'movie' ? cardOf(origin) : undefined;
      let found: FindRun;
      if (card !== undefined && deps.cards !== undefined) {
        const { choice } = deps.cards;
        const copies = createCardCopies({ accounts, finder }, card, origin, choice(card));
        found = copies.list(signal);
      } else {
        // A grouped row's accounts first: what is found in the others moves none of them.
        const sources = deps.sourcesOf?.(base) ?? [];
        const inRow = saved().flatMap(({ id: accountId }): readonly AccountSearch[] => {
          const candidates = byLevel(sources.filter((source) => source.accountId === accountId));
          const isOther = candidates.length > 0 && accountId !== origin.accountId;
          return isOther ? [{ state: 'found', accountId, candidates }] : [];
        });
        const exclude = inRow.map(({ accountId }) => accountId);
        const others = startFind(origin, { mode: 'all', signal, exclude });
        found = {
          results: derived([others.results], ([rows]) => [...inRow, ...rows]),
          done: others.done.then((rows) => [...inRow, ...rows]),
        };
      }
      const rows = derived([found.results, busy], ([searches, ids]) =>
        searches.map((search) => rowOf(search, ids)),
      );
      return {
        origin,
        playing,
        rows,
        done: found.done.then((searches) => searches.map((search) => rowOf(search, busy.get()))),
      };
    },

    refuse(ctx) {
      if (mode.get() !== 'auto' || !several()) return null;
      const mark = outMark(ctx.accountId);
      if (mark === null) return null;
      log.info('other sources: start refused, account out', { code: mark.code });
      return appError(mark.code, 'play');
    },

    movesOn(ctx) {
      const how = mode.get();
      if (how === 'off' || !several()) return false;
      if (run === null) return nextOf(ctx, how === 'ask').length > 0;
      // Only Ask me has candidates: under Switch automatically one follows by itself, and it is `ctx`.
      return run.candidates.some((c) => c.accountId === ctx.accountId && !sameCopy(c, ctx));
    },

    choose,
    retryOrigin,

    leave() {
      failedHere.clear();
      busyHere.clear();
    },

    dispose() {
      for (const off of subscriptions.splice(0)) off();
      cancelRun();
      clearNotice();
      for (const cancel of busyTimers.values()) cancel();
      busyTimers.clear();
    },
  };
}
