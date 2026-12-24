// The smart categories of each rail (US-64; DESIGN.md §6, §7): the presets of the household's
// languages, then its own. Main thread; `SmartTitles.entries` and `opened` are these.
//
// - A rail is decided when its section opens, and stays: only what the household does to its smart
//   categories shows in between, because a person just did it.
// - A preset without a title leaves once that is sure, and comes back when what it was sure of has
//   changed. That is kept in memory only: a new start asks again.
import { presetsFor, type SmartKind, type SmartPreset } from '../../domain/index.ts';
import { derived, writable, type ReadableStore } from '../../ports/index.ts';
import type { AccountIndexes } from '../search/types.ts';
import { askedAccounts } from './household.ts';
import type { AccountCount, SmartEntry, SmartTitles, SmartTitlesDeps } from './types.ts';

export interface SmartRailsDeps extends Pick<
  SmartTitlesDeps,
  'setting' | 'household' | 'accounts' | 'account' | 'view' | 'languages'
> {
  readonly indexes: Pick<AccountIndexes, 'refOf'>;
}

export interface SmartRails extends Pick<SmartTitles, 'entries' | 'opened'> {
  /**
   * How many titles the accounts have for an entry: those that answered, whole, for what is shown
   * now, by the index they have now. One that has no index, failed, wasn't asked or whose index was
   * built again since isn't among them, and then nothing is sure.
   */
  answered(entry: SmartEntry, counts: readonly AccountCount[]): void;
}

const sameEntries = (a: readonly SmartEntry[], b: readonly SmartEntry[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export function createSmartRails(deps: SmartRailsDeps): SmartRails {
  const { setting, household, account, languages, indexes } = deps;
  const asked = askedAccounts(deps);
  /** The presets that no account has a title for, by what that was drawn from. */
  const empty = new Map<string, string>();

  /** Who is asked, each one's index as this device knows it, and what its library shows. */
  const drawnFrom = (kind: SmartKind): string =>
    JSON.stringify(
      // The account in use comes first: a switch is no other household.
      [...asked.get()].sort().map((id) => {
        const libraryKey = account(id)?.libraryKey;
        if (libraryKey === undefined) return [id];
        const { selection, showAdult, overrides } = languages.of(libraryKey).state.get();
        const ticks = overrides[kind].map((one) => `${one.categoryId} ${one.visibility}`);
        // In no order: they stand as they were made, and after a switch as the store has them.
        return [id, indexes.refOf(id)?.builtAt, selection, showAdult, ticks.sort()];
      }),
    );

  const decide = (kind: SmartKind): readonly SmartPreset[] => {
    const now = drawnFrom(kind);
    return presetsFor(household.get()).filter(
      ({ id, filter }) => filter.kind === kind && empty.get(id) !== now,
    );
  };
  const offered = { movie: writable(decide('movie')), series: writable(decide('series')) };

  const entriesOf = (kind: SmartKind): ReadableStore<readonly SmartEntry[]> =>
    derived(
      [offered[kind], setting.value],
      ([presets, { own, hidden }]) => [
        ...presets
          .filter(({ id }) => !hidden.includes(id))
          .map(({ id, filter }) => ({ id, name: null, filter })),
        ...own.filter(({ filter }) => filter.kind === kind),
      ],
      sameEntries,
    );

  return {
    entries: { movie: entriesOf('movie'), series: entriesOf('series') },

    opened(kind) {
      offered[kind].set(decide(kind));
    },

    answered({ id, filter }, counts) {
      const totals = new Map(counts.map(({ accountId, total }) => [accountId, total]));
      const ids = asked.get();
      const isEmpty = ids.length > 0 && ids.every((one) => totals.get(one) === 0);
      if (isEmpty) empty.set(id, drawnFrom(filter.kind));
      else if (counts.some(({ total }) => total > 0)) empty.delete(id);
    },
  };
}
