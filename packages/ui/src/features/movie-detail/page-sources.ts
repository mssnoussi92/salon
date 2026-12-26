// Sources on a film's and a series' page (US-71 AC6; 05 §4.8, §4.9, §4.11.7; core's sources/cards/DESIGN.md
// §7): every copy of the title's card, the one that is open first, then account by account. Framework-free;
// both pages use it.
// - It is there from two copies on, also when both are one account's. The card's copies need no request, and
//   show as soon as the list opens: the other sources' parts load with such a page.
//   An account that has none is looked in when the list opens, and no more once it closes.
// - A copy that this device is known not to play (OD-26): its account's other version, and whether Play
//   starts it by itself or offers it, as "When a stream fails" says (`instead`).
// - What is done with the copy chosen is the page's: a film plays it, a series shows its seasons.
// Nothing here logs: a card's key and a copy's name are made of a title.
import type {
  AccountItem,
  AccountSearch,
  OtherSourcesMode,
  SourceCandidate,
} from '@salon/core/app';
import type { AccountId, Codecs } from '@salon/core/domain';
import {
  derived,
  writable,
  type PlayOrigin,
  type ReadableStore,
  type Unsubscribe,
} from '@salon/core/ports';
import { copyLabel, type CopyLabel } from '../player/sources-model.ts';
import type { PageTitle } from './title.ts';
import type { SourceLists } from './types.ts';

/** What an account without a copy to choose says at the row's end. */
export type SourceRowWord =
  | 'looking'
  | 'not-found'
  | 'partly'
  | 'too-large'
  | 'no-answer'
  | 'expired'
  | 'disabled'
  | 'login-missing';

export type SourceRow =
  /** The copy that the page shows. `name`: its own, where its account has another. */
  | { readonly kind: 'open'; readonly accountId: AccountId; readonly name: string | null }
  | {
      readonly kind: 'copy';
      readonly accountId: AccountId;
      readonly candidate: SourceCandidate;
      /** Its own, where its account has several, or when it isn't a sure match (`label`). */
      readonly name: string | null;
      readonly label: CopyLabel | null;
    }
  | { readonly kind: 'account'; readonly accountId: AccountId; readonly word: SourceRowWord };

export interface OpenSources {
  readonly rows: ReadableStore<readonly SourceRow[]>;
  /** The list closed: the accounts that haven't answered aren't waited for. */
  stop(): void;
}

/** The version that Play has instead of the page's copy, which this device is known not to play. */
export interface VersionInstead {
  readonly copy: AccountItem;
  /** Switch automatically: Play starts it. Else "Play another version" does (Ask me). */
  readonly byItself: boolean;
}

export interface PageSources {
  /** Two copies or more: the page has Sources. */
  readonly several: ReadableStore<boolean>;
  /** The list, opened. */
  open(): OpenSources;
  readonly choose: (candidate: SourceCandidate) => void;
  /** The row of the page's own copy: a film's plays it, known not to play here or not. */
  readonly playOpen: () => void;
  /** Null while nothing says that the page's copy doesn't play here, with Do nothing, or without another. */
  instead(codecs: ReadableStore<Codecs | undefined>): ReadableStore<VersionInstead | null>;
  /** The page's copy has played here: its page says neither a badge nor Try here anyway. */
  readonly played: ReadableStore<boolean>;
  /** The parts, once they are there. */
  loaded(): SourceLists | null;
  dispose(): void;
}

const NO_ROWS: readonly SourceRow[] = [];

function wordOf(search: Exclude<AccountSearch, { readonly state: 'found' }>): SourceRowWord {
  switch (search.state) {
    case 'waiting':
    case 'looking':
      return 'looking';
    case 'not-found':
      return search.partly === true ? 'partly' : 'not-found';
    case 'too-large':
      return 'too-large';
    case 'failed':
      return 'no-answer';
    case 'skipped':
      return search.why === 'no-secrets' ? 'login-missing' : search.why;
  }
}

/** The list's rows: `open`, its account's other copies right under it, then the other accounts. */
export function sourceRows(
  open: PlayOrigin,
  found: readonly AccountSearch[],
): readonly SourceRow[] {
  const isMine = ({ accountId }: AccountSearch): boolean => accountId === open.accountId;
  const mine = found.some((search) => isMine(search) && search.state === 'found');
  return [
    { kind: 'open', accountId: open.accountId, name: mine ? open.item.name : null },
    ...found.flatMap((search): readonly SourceRow[] => {
      const { accountId } = search;
      if (search.state !== 'found') return [{ kind: 'account', accountId, word: wordOf(search) }];
      const several = isMine(search) || search.candidates.length > 1;
      return search.candidates.map((candidate) => {
        const label = copyLabel(candidate, open);
        const name = several || label !== null ? candidate.item.name : null;
        return { kind: 'copy', accountId, candidate, name, label };
      });
    }),
  ];
}

/** Null where the title is one account's alone, as with one saved account. */
export function pageSources(
  title: PageTitle | null,
  load: (() => Promise<SourceLists | null>) | undefined,
  choose: (candidate: SourceCandidate, lists: SourceLists) => void,
  playOpen: () => void = () => undefined,
): PageSources | null {
  if (title === null || load === undefined) return null;
  let lists: SourceLists | null = null;
  const there = writable(false);
  /** The setting, once the parts are there. */
  const mode = writable<OtherSourcesMode>('off');
  let unfollowMode: Unsubscribe | undefined;
  let disposed = false;
  let coming: Promise<void> | null = null;
  const several = derived([title.shown], ([now]) => (now?.card.sources.length ?? 0) > 1);
  /** The parts come with the page, so that the copies are there as soon as the list opens. */
  function bring(): Promise<void> {
    coming ??=
      load?.().then((brought) => {
        lists = brought;
        // The next opening tries again.
        if (brought === null) coming = null;
        else if (!disposed) {
          there.set(true);
          unfollowMode = brought.mode.subscribe(() => mode.set(brought.mode.get()));
          mode.set(brought.mode.get());
        }
      }) ?? null;
    return coming ?? Promise.resolve();
  }
  const warm = (): void => {
    if (several.get()) void bring();
  };
  const unfollow = several.subscribe(warm);
  warm();
  return {
    several,
    open() {
      const now = title.shown.get();
      const rows = writable(NO_ROWS);
      if (now === null) return { rows, stop: () => undefined };
      const { card, copy } = now;
      const ac = new AbortController();
      let stop: Unsubscribe | undefined;
      const list = (): void => {
        if (lists === null || ac.signal.aborted) return;
        const { results } = lists.copies(card, copy).list(ac.signal);
        const show = (): void => rows.set(sourceRows(copy, results.get()));
        stop = results.subscribe(show);
        show();
      };
      rows.set(sourceRows(copy, []));
      if (lists === null) void bring().then(list);
      else list();
      return {
        rows,
        stop() {
          ac.abort();
          stop?.();
        },
      };
    },
    choose(candidate) {
      if (lists !== null) choose(candidate, lists);
    },
    playOpen,
    instead: (codecs) =>
      derived(
        // `begun`: a copy that has played isn't one known not to, and the libraries may be read later.
        [title.shown, mode, codecs, title.begun],
        ([now, setting, known]): VersionInstead | null => {
          if (now === null || setting === 'off') return null;
          const copy = lists?.versionInstead(now.card, now.copy, known) ?? null;
          return copy === null ? null : { copy, byItself: setting === 'auto' };
        },
        (a, b) => a?.copy.itemKey === b?.copy.itemKey && a?.byItself === b?.byItself,
      ),
    played: derived(
      [title.shown, there],
      ([now]) => now !== null && lists?.hasPlayed(now.copy) === true,
    ),
    loaded: () => lists,
    dispose() {
      disposed = true;
      unfollow();
      unfollowMode?.();
    },
  };
}
