// The channel watched last on this device (CORE-11e; OD-22, J1; 05 §4.5; 03 §5.2): when there is one
// to remember, and when it is forgotten. One record per device, never a history: Home places it by
// its date in the row "Continue". Main thread. No UI.
//
// - It counts once it has played {@link LAST_CHANNEL_AFTER_MS}, the time after which a film counts as
//   begun (US-40 AC2), so a zap leaves nothing behind. A recovery doesn't start the count again;
//   another channel, a pause (a start the browser refused is one), a stop or a failure does. One
//   write per count: a device plays one thing at a time, so that moment sorts among the films' as
//   the end of the watch would.
// - It is the channel the person chose: another account's copy counts as its origin, as for resume
//   points (ADR-0020 §3.9). Its snapshot is cleaned as every library record's is (records.ts).
// - It says which list it was watched from, so that Up and Down walk that one when it is resumed. A
//   list that joins later, or another one that the same channel was chosen in, takes its place; a
//   channel resumed without its list keeps the one it had.
// - It belongs to its server (LibraryKey), as the library's records do: it goes when no saved account
//   is on that server any more (deleted, replaced by another server, Remove all accounts). Clear
//   watch progress and Reset app are the root's (data-privacy.ts).
// - The root holds and stores it (a device `Setting`), and logs a write that fails. Who may see it is
//   LibraryService.lastChannel and AccountsLibrary.lastChannel.
import {
  PROGRESS_RULE,
  splitItemKey,
  type Account,
  type AccountId,
  type LastChannel,
  type LibraryKey,
} from '../../domain/index.ts';
import type {
  Clock,
  PlaybackState,
  PlayContext,
  ReadableStore,
  Unsubscribe,
} from '../../ports/index.ts';
import { chosenOf, sameChosen } from '../playback/zap.ts';
import { cleanSnapshot, isFiniteNumber, isRecord, isText } from './records.ts';
import { itemSnapshotOf } from './snapshot.ts';

/** The device `Setting` that holds it (03 §5.2): a {@link LastChannel}, or null once cleared. */
export const LAST_CHANNEL_SETTING = 'live.lastChannel';

/** A channel counts as watched after this long: what makes a film "begun" (US-40 AC2). */
export const LAST_CHANNEL_AFTER_MS = PROGRESS_RULE.startedAfterSec * 1000;

export interface LastChannelDeps {
  /** The record as the root holds and stores it: `set` logs its own failure. */
  readonly kept: {
    readonly value: ReadableStore<LastChannel | null>;
    readonly set: (next: LastChannel | null) => Promise<void>;
  };
  /** `PlaybackController.state`. */
  readonly playback: ReadableStore<PlaybackState>;
  readonly clock: Pick<Clock, 'now' | 'after'>;
  /** The saved accounts (CORE-11a). Absent for the page session, which saves none. */
  readonly services?: {
    readonly session: { readonly accounts: ReadableStore<readonly { readonly id: AccountId }[]> };
    readonly account: (id: AccountId) => Pick<Account, 'libraryKey'> | undefined;
  };
}

/** A stored value that is a last channel: its key names its server and a channel, it has a title. */
export function isLastChannel(value: unknown): value is LastChannel {
  if (!isRecord(value) || !isText(value.itemKey)) return false;
  const parts = splitItemKey(value.itemKey);
  return (
    value.kind === 'live' &&
    parts?.kind === 'live' &&
    parts.libraryKey === value.libraryKey &&
    isFiniteNumber(value.watchedAt) &&
    (value.listId === undefined || isText(value.listId)) &&
    cleanSnapshot(value.snapshot) !== null
  );
}

/** The record for the channel `ctx` plays, after `before`; null when its key isn't a channel's. */
function lastChannelOf(
  ctx: PlayContext,
  before: LastChannel | null,
  now: number,
): LastChannel | null {
  const { item, itemKey, langHint } = ctx.origin ?? ctx;
  const parts = splitItemKey(itemKey);
  const snapshot = cleanSnapshot(
    itemSnapshotOf(item, langHint === undefined ? {} : { langTags: langHint }),
  );
  if (parts?.kind !== 'live' || snapshot === null) return null;
  const listId = ctx.zapList?.listId ?? (before?.itemKey === itemKey ? before.listId : undefined);
  return {
    itemKey,
    libraryKey: parts.libraryKey,
    kind: 'live',
    snapshot,
    watchedAt: now,
    ...(listId === undefined ? {} : { listId }),
  };
}

/** Follows the player and the saved accounts until the returned function is called. */
export function followLastChannel(deps: LastChannelDeps): Unsubscribe {
  const { kept, playback, clock, services } = deps;
  const accounts = services?.session.accounts;
  /** The channel being counted, or counted already; null while none plays. */
  let on: PlayContext | null = null;
  let isCounted = false;
  let stopCount: Unsubscribe | undefined;

  const isSaved = (libraryKey: LibraryKey): boolean =>
    services === undefined ||
    accounts?.get().some(({ id }) => services.account(id)?.libraryKey === libraryKey) === true;
  const save = (next: LastChannel | null): void => {
    kept.set(next).catch(() => undefined);
  };

  function seen(state: PlaybackState): void {
    const plays = state.s === 'recovering' || (state.s === 'playing' && !state.paused);
    const ctx = plays && state.ctx.item.kind === 'live' ? state.ctx : null;
    if (ctx !== null && on !== null && sameChosen(ctx, on)) {
      on = ctx;
      if (isCounted) relisted(ctx);
      return;
    }
    stopCount?.();
    stopCount = undefined;
    isCounted = false;
    on = ctx;
    if (ctx === null) return;
    stopCount = clock.after(LAST_CHANNEL_AFTER_MS, () => {
      isCounted = true;
      const record = lastChannelOf(on ?? ctx, kept.value.get(), clock.now());
      if (record !== null && isSaved(record.libraryKey)) save(record);
    });
  }

  /** The channel that counted goes on in another list: its date stays. */
  function relisted({ zapList }: PlayContext): void {
    const record = kept.value.get();
    const key = on === null ? undefined : chosenOf(on).itemKey;
    if (record === null || record.itemKey !== key) return;
    if (zapList === undefined || zapList.listId === record.listId) return;
    save({ ...record, listId: zapList.listId });
  }

  seen(playback.get());
  const stops = [
    playback.subscribe(seen),
    accounts?.subscribe(() => {
      const record = kept.value.get();
      if (record !== null && !isSaved(record.libraryKey)) save(null);
    }),
  ];
  return () => {
    for (const stop of stops) stop?.();
    stopCount?.();
  };
}
