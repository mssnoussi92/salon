// Other sources in the player (US-65; 05 §4.11.7; ADR-0020 §3): what the screen reads of PLY-28's
// policy, with two or more saved accounts. The policy (core/app/playback/other-sources.ts) decides
// and plays, through the one PlaybackController lease; this part only says, for this screen:
// - whether a run is this screen's (`ownRun`): the policy keeps a run's failure until it ends, and
//   its offers and "none" wait for the controller's next state, so a zap pressed meanwhile (the
//   banner on another channel at once) leaves the run behind before the policy has seen it;
// - the account in use, for the source line ("‹title› · ‹nickname›", 05 §4.11.3, §4.11.4): the
//   failure's while a run lasts, the controller's while it plays this screen's item, a press's
//   target while a zap waits;
// - the labels of the copies that aren't sure matches (`copyLabel`), and the sheet's rows.
// Nicknames are the accounts' as every screen shows them (US-10: the host partly hidden, the
// account's own credentials masked); nothing here reads a credential or a stream URL, or logs.
import {
  chosenOf,
  sameChosen,
  type AccountView,
  type lineOf,
  type FailedPlay,
  type OtherSourcesList,
  type OtherSourcesState,
  type SourceAccountRow,
  type SourceCandidate,
  type SourceWord,
} from '@salon/core/app';
import {
  itemFactsOf,
  sayTheSame,
  type AccountId,
  type AppError,
  type ErrorCode,
  type ItemKey,
} from '@salon/core/domain';
import type { ChannelBanner, PlaybackState, PlayContext, ReadableStore } from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import type { NextElsewhere } from './next-elsewhere.ts';

/** A run of the policy: every state but `idle`. */
export type SourcesRun = Exclude<OtherSourcesState, { readonly s: 'idle' }>;

/** What an account tried did (05 §4.14): it is starting, or why it doesn't play. */
type StopState =
  'starting' | 'silent' | 'busy' | 'removed' | 'expired' | 'disabled' | 'refused' | 'format';

/** One of the accounts tried after a failure, in the order they were. */
export interface Stop {
  readonly accountId: AccountId;
  readonly state: StopState;
}

const STOP_OF: Partial<Readonly<Record<ErrorCode, StopState>>> = {
  ACCOUNT_BUSY: 'busy',
  TITLE_REMOVED: 'removed',
  ACCOUNT_EXPIRED: 'expired',
  ACCOUNT_DISABLED: 'disabled',
  AUTH_REFUSED: 'refused',
  FORMAT_UNSUPPORTED: 'format',
};

/** An error that says nothing of the account or the title: it doesn't answer. */
const stopOf = (error: AppError): StopState => STOP_OF[error.code] ?? 'silent';

/**
 * The accounts tried since a failure, each with what its own try did. The policy names them; why one
 * didn't play is the controller's `failed` for it, so they are followed together: `next` is called at
 * every state of either, in order.
 */
export function stopsFollower(): (state: PlaybackState, run: SourcesRun | null) => readonly Stop[] {
  let failure: FailedPlay | null = null;
  let stops: readonly Stop[] = [];
  const mark = (accountId: AccountId, state: StopState): void => {
    const at = stops.findIndex((stop) => stop.accountId === accountId);
    if (at < 0) stops = [...stops, { accountId, state }];
    else if (stops[at]?.state !== state) {
      stops = stops.map((stop, i) => (i === at ? { accountId, state } : stop));
    }
  };
  return (state, run) => {
    if (run === null) {
      failure = null;
      stops = [];
      return stops;
    }
    if (failure !== run.failure) {
      failure = run.failure;
      stops = [{ accountId: failure.ctx.accountId, state: stopOf(failure.error) }];
    }
    if (run.s === 'trying') mark(run.accountId, 'starting');
    if (state.s === 'failed' && state.error !== failure.error) {
      mark(state.ctx.accountId, stopOf(state.error));
    }
    if (run.s !== 'trying') {
      if (run.s === 'none') {
        for (const id of run.tried) if (!stops.some((s) => s.accountId === id)) mark(id, 'silent');
      }
      for (const stop of stops) if (stop.state === 'starting') mark(stop.accountId, 'silent');
    }
    return stops;
  };
}

/** What the player's views read of other sources (`PlayerModel.sources`). */
export interface PlayerSourcesModel {
  /** Two or more saved accounts now: the source line and ⋯ More's Other sources (05 §4.11.7). */
  readonly several: ReadableStore<boolean>;
  /** The policy's run while it is this screen's failure's; `idle` otherwise. */
  readonly run: ReadableStore<OtherSourcesState>;
  /** The accounts tried for this failure, the first one's own included (05 §4.14); empty without a run. */
  readonly stops: ReadableStore<readonly Stop[]>;
  /** The source line's nickname: the account in use; null with one saved account. */
  readonly source: ReadableStore<string | null>;
  /**
   * The account in use, and the one of the source that was chosen first, which a copy stands in for: the
   * options sheet's rows before any account is asked (05 §4.11.3).
   */
  readonly on: ReadableStore<{ readonly playing: AccountId; readonly origin: AccountId }>;
  /**
   * "Now playing from ‹nickname›", for 4 s once a copy plays; '' for another version of the same
   * account (CORE-20); null otherwise.
   */
  readonly notice: ReadableStore<string | null>;
  /** The saved accounts, for the offers' and the sheet's nicknames (US-10). */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** The panel's line for a run (the policy's `lineOf`). */
  readonly lineOf: typeof lineOf;
  /**
   * ⋯ More has a sheet to open (CHORE-PLAYER-13: under a failure too): not once another app or a
   * copied link ended a run whose copy the controller was on (it has stopped then, so the policy
   * has nothing to list from), until something starts here again.
   */
  listable(): boolean;
  /**
   * The sheet's model (ADR-0020 §3.7): a find over every other account, aborted by `signal` (the
   * sheet closed). Null when nothing plays or failed.
   */
  list(signal: AbortSignal): OtherSourcesList | null;
  /**
   * An offer or a sheet row: the playing or failed stream stops first (the lease), then the copy
   * plays; the notice and the source line follow (05 §4.11.7). Nothing once the screen has gone.
   */
  choose(candidate: SourceCandidate): void;
  /** The sheet's first row when it failed: Try again (the first source, from its own account). */
  retry(): void;
  /**
   * The next episode that only another account has (CORE-20): the end screen's offer once the last
   * one here has ended; null otherwise. Nothing starts it but `playNext`.
   */
  readonly next: ReadableStore<NextElsewhere | null>;
  /** That offer's OK: the episode plays from its account, and the series goes on there. */
  playNext(): void;
}

/** A source's word under a copy that isn't a sure match (05 §4.11.7 "The labels"). */
export type CopyLabel = 'year' | 'language' | 'channel' | 'version';

export const COPY_LABEL_KEYS = {
  year: 'player.sources.label.year',
  language: 'player.sources.label.language',
  channel: 'player.sources.label.channel',
  version: 'player.sources.label.version',
} as const satisfies Readonly<Record<CopyLabel, MessageKey>>;

/** An account's one word when it lists no copy (05 §4.11.7). */
export const SOURCE_WORD_KEYS = {
  looking: 'player.sources.word.looking',
  'not-found': 'player.sources.word.notfound',
  partly: 'player.sources.word.partly',
  'too-large': 'player.sources.word.toolarge',
  'no-answer': 'player.sources.word.noanswer',
  expired: 'player.sources.word.expired',
  disabled: 'player.sources.word.disabled',
  'login-missing': 'player.sources.word.loginmissing',
} as const satisfies Readonly<Record<SourceWord, MessageKey>>;

/**
 * Why a copy isn't a sure match (CORE-19b's levels, matching/compare.ts): `differs` is another
 * language version; `likely` is a year unknown on one side, or on both when they name the same language
 * ("Year unknown"), else no language that both name ("Language not stated"; two that say only
 * "subtitled" too), worked out again from both names, years and category tags. A channel has no year:
 * when both name the same language, something else says that it may be another one: its country, a `+`,
 * a list of events (CORE-21c). An episode's facts are its series' (not on the candidate): "Language not
 * stated", the likelier reason (UNVERIFIED with real catalogues). Null for a sure match.
 */
export function copyLabel(
  candidate: Pick<SourceCandidate, 'item' | 'level' | 'langHint'>,
  origin: {
    readonly item: SourceCandidate['item'];
    readonly langHint?: SourceCandidate['langHint'];
  },
): CopyLabel | null {
  if (candidate.level === 'exact') return null;
  if (candidate.level === 'differs') return 'version';
  const mine = itemFactsOf(origin.item, origin.langHint ?? []);
  const theirs = itemFactsOf(candidate.item, candidate.langHint);
  if (mine === null || theirs === null) return 'language';
  const isOneYear = (mine.year === undefined) !== (theirs.year === undefined);
  if (!isOneYear && !sayTheSame(mine, theirs)) return 'language';
  return mine.kind === 'live' ? 'channel' : 'year';
}

/** An account's nickname as screens show it (US-10); '' while the account is unknown here. */
export function nicknameOf(accounts: readonly AccountView[], id: AccountId): string {
  return accounts.find((view) => view.id === id)?.nickname ?? '';
}

/**
 * The run when it is this screen's: its failure is the item the screen is on (`screen`: a film's
 * or an episode's own context, a channel's last tuned one), and no zap was pressed since (`left`:
 * the failure a press left behind). A copy counts as the item the person chose (`sameChosen`), and so
 * does the account's next copy, which followed by itself and failed too (`picked`; CORE-20).
 */
export function ownRun(
  state: OtherSourcesState,
  left: FailedPlay | null,
  screen: PlayContext,
  picked: ItemKey | null = null,
): SourcesRun | null {
  if (state.s === 'idle' || state.failure === left) return null;
  const { ctx } = state.failure;
  return sameChosen(ctx, screen) || chosenOf(ctx).itemKey === picked ? state : null;
}

/** The controller's context for this screen's item: its own, or a copy of it (ADR-0020 §3.9). */
export function isOurs(ctx: PlayContext, mine: ItemKey): boolean {
  return ctx.itemKey === mine || chosenOf(ctx).itemKey === mine;
}

/** The context in the controller's state, if any. */
export const contextOf = (state: PlaybackState): PlayContext | null =>
  state.s === 'idle' || state.s === 'releasing' ? null : state.ctx;

/**
 * The account a zap's target plays from, while the press waits (05 §4.11.3: the top bar follows
 * the press at once): its list entry's (`ZapEntry.accountId`, grouped Live TV), else the list's
 * (`origin?.accountId ?? accountId`). Null when the target isn't in that list (Last channel's).
 */
export function pressAccount(banner: ChannelBanner, base: PlayContext): AccountId | null {
  const entry = base.zapList?.entries.find((one) => one.itemKey === banner.itemKey);
  if (entry === undefined) return null;
  return entry.accountId ?? base.origin?.accountId ?? base.accountId;
}

/**
 * One row of the sheet, top to bottom (05 §4.11.7's frame). `key` stays the row's while results
 * fill in (a copy's focus ID): the accounts' order is fixed when the sheet opens, and an account's
 * copies come together.
 */
export type SheetRow =
  /** The source chosen first, in its own account: "Playing", or "Try again" (choosing it). */
  | {
      readonly kind: 'origin';
      readonly key: string;
      readonly accountId: AccountId;
      readonly playing: boolean;
    }
  /** Another account's name, with its one word when it lists no copy ("In use elsewhere" too). */
  | {
      readonly kind: 'account';
      readonly key: string;
      readonly accountId: AccountId;
      readonly word: SourceAccountRow['word'];
      readonly busy: boolean;
    }
  /** One of its copies, under its own name, labelled when it isn't a sure match. */
  | {
      readonly kind: 'copy';
      readonly key: string;
      readonly candidate: SourceCandidate;
      readonly label: CopyLabel | null;
      readonly playing: boolean;
    };

/**
 * The sheet's rows: the first source, its own account's other versions right under it (CORE-20), then
 * every other account in the saved order, as found.
 */
export function sheetRows(
  list: Pick<OtherSourcesList, 'origin' | 'playing'>,
  rows: readonly SourceAccountRow[],
): readonly SheetRow[] {
  const { origin, playing } = list;
  const isPlaying = (accountId: AccountId, itemKey: ItemKey): boolean =>
    playing !== null && playing.accountId === accountId && playing.itemKey === itemKey;
  const out: SheetRow[] = [
    {
      kind: 'origin',
      key: 'origin',
      accountId: origin.accountId,
      playing: isPlaying(origin.accountId, origin.itemKey),
    },
  ];
  rows.forEach((row, a) => {
    if (row.accountId !== origin.accountId) {
      out.push({
        kind: 'account',
        key: `account-${String(a)}`,
        accountId: row.accountId,
        word: row.word,
        busy: row.busy,
      });
    }
    row.copies.forEach((candidate, c) => {
      out.push({
        kind: 'copy',
        key: `copy-${String(a)}-${String(c)}`,
        candidate,
        label: copyLabel(candidate, origin),
        playing: isPlaying(candidate.accountId, candidate.itemKey),
      });
    });
  });
  return out;
}
