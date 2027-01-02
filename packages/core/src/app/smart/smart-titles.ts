// Smart categories on the device (US-64; DESIGN.md §5, §6): the entries of each rail, the one that is
// open, a row of Home and the counts of a filter that is being made. ./smart-list.ts is the one that
// is open, ./account-titles.ts asks one account, ./rails.ts has the entries. Main thread.
import { fail, type SmartFilter, type SmartKind } from '../../domain/index.ts';
import { derived, writable, type ReadableStore } from '../../ports/index.ts';
import { keyCopies } from '../sources/cards/join.ts';
import { joinsCopies } from '../sources/taking-part.ts';
import { createAccountTitles, isSameIndex, type AccountPage } from './account-titles.ts';
import { askedAccounts } from './household.ts';
import { SMART_PAGES } from './limits.ts';
import { mergePages } from './merge.ts';
import { createSmartRails } from './rails.ts';
import { createSmartList, type SmartList } from './smart-list.ts';
import type {
  AccountCount,
  SmartEntry,
  SmartPages,
  SmartTitles,
  SmartTitlesDeps,
} from './types.ts';

const NONE: readonly SmartEntry[] = [];

export function createSmartTitles(deps: SmartTitlesDeps): SmartTitles {
  const { clock } = deps;
  const pages: SmartPages = { ...SMART_PAGES, ...deps.pages };
  const titles = createAccountTitles(deps);
  const rails = createSmartRails(deps);
  const asked = askedAccounts(deps);
  const joins = joinsCopies(deps.view);

  /** Decided when the section opens, like its rail: a companion that comes later changes nothing. */
  const isOffered = { movie: writable(titles.isThere()), series: writable(titles.isThere()) };
  const entriesOf = (kind: SmartKind): ReadableStore<readonly SmartEntry[]> =>
    derived([isOffered[kind], rails.entries[kind]], ([is, entries]) => (is ? entries : NONE));

  let kept: { readonly key: string; readonly list: SmartList } | undefined;

  /** The first page of each account that has an index and answers in time, in the accounts' order. */
  async function firstPages(filter: SmartFilter, limit: number, signal: AbortSignal) {
    const stop = new AbortController();
    const abort = (): void => {
      stop.abort();
    };
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort);
    const stopWaiting = clock.after(pages.answerMs, abort);
    const answers = await Promise.all(
      asked.get().map(async (accountId) => {
        const account = deps.account(accountId);
        const ref = titles.refOf(accountId);
        let page: AccountPage | null = null;
        try {
          if (account !== undefined) {
            page = await titles.of(account, filter).page(0, limit, stop.signal);
          }
        } catch {
          // Nothing waits for it, and nothing names it: a row and a count go without.
        }
        return page === null ? [] : [{ accountId, ref, page }];
      }),
    );
    stopWaiting();
    signal.removeEventListener('abort', abort);
    return answers.flat();
  }
  const countsOf = (answers: Awaited<ReturnType<typeof firstPages>>): readonly AccountCount[] =>
    answers.map(({ accountId, page: { total } }) => ({ accountId, total }));

  return {
    entries: { movie: entriesOf('movie'), series: entriesOf('series') },

    opened(kind) {
      rails.opened(kind);
      isOffered[kind].set(titles.isThere());
    },

    open(entry) {
      const key = JSON.stringify([entry.id, entry.filter]);
      if (kept?.key !== key) {
        kept?.list.drop();
        const list = createSmartList({
          ...{ deps: { ...deps, view: { ...deps.view, together: joins } }, pages, titles, asked },
          of: (account) => titles.of(account, entry.filter),
          answered: (counts) => {
            rails.answered(entry, counts);
          },
        });
        kept = { key, list };
      }
      return kept.list.open();
    },

    async row(entry, signal) {
      const answers = await firstPages(entry.filter, pages.homeCards, signal);
      if (signal.aborted) return null;
      // As in the open list: an index that was built again since hasn't answered.
      const ofNow = answers.filter(({ accountId, ref }) =>
        isSameIndex(ref, titles.refOf(accountId)),
      );
      rails.answered(entry, countsOf(ofNow));
      const { cards } = mergePages(
        answers.map(({ accountId, page: { copies, given, total } }) => ({
          accountId,
          copies: keyCopies(copies),
          hasMore: given < total,
        })),
        {
          together: joins.get(),
          wanted: pages.homeCards,
          maxCards: pages.homeCards,
        },
      );
      return cards.length === 0 ? null : cards;
    },

    async count(filter, signal) {
      const answers = await firstPages(filter, 1, signal);
      if (signal.aborted) throw fail('UNKNOWN', 'search');
      return countsOf(answers);
    },

    dispose() {
      kept?.list.drop();
      kept = undefined;
      titles.dispose();
    },
  };
}
