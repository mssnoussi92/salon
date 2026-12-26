// Which accounts of one server have the same lists (US-72 PR 3a; ADR-0024 §5.1), so that a hundred
// lists aren't asked of each. Main thread, one kind each: the same channels say nothing of the films.
//
// - **Two accounts are candidates** when they are on one server (`sourceKey`) and their categories are
//   equal, IDs and names. That is no proof: a smaller package may be sold under the same names.
// - **They are the same** once a list that both were asked for has the same streams, IDs and names. An
//   empty one is equal to any other empty one, and proves nothing; one that is empty on one side only
//   is a difference. **Any difference wins** over what was equal.
// - **Nothing is trusted for good.** What was learnt goes `keptForMs` (12 h) after the list was read,
//   when the account's categories change (one more, another name), and when its server or its user
//   name is replaced. The next list that is opened is then asked of both again.
// - It is in memory only. A page that starts asks again, which costs one list for each account, and no
//   request while the device's cache has it.
import type { AccountId, Category, ItemSummary, SourceKey } from '../../domain/index.ts';
import { contentHash } from '../../data/index.ts';
import type { Clock } from '../../ports/index.ts';

export interface SameListsDeps {
  /** Every category of the account, the hidden ones too; empty: not known. */
  readonly categories: (id: AccountId) => readonly Category[];
  readonly server: (id: AccountId) => SourceKey | undefined;
  /** Its host or its user name was replaced since (`AccountServices.replacedSince`). */
  readonly replacedSince: (id: AccountId, at: number) => boolean;
  readonly clock: Pick<Clock, 'monotonic'>;
  readonly keptForMs: number;
}

export interface SameLists {
  /** One server, and equal categories. */
  areCandidates(a: AccountId, b: AccountId): boolean;
  /** `account` was asked for this list, or its index this question, and this is what it gave. */
  note(account: AccountId, list: string, items: readonly Pick<ItemSummary, 'id' | 'name'>[]): void;
  /** `unknown`: no list that both were asked for says it. */
  compare(a: AccountId, b: AccountId): 'same' | 'different' | 'unknown';
}

/** What an account gave, as long as it is that account with those categories. */
interface Seen {
  readonly server: SourceKey;
  readonly names: string;
  readonly since: number;
  /** By category. `streams` is '' for an empty list. */
  readonly lists: Map<string, { readonly streams: string; readonly at: number }>;
}

const hashOf = (all: readonly { readonly id: string; readonly name: string }[]): string =>
  contentHash(all.map(({ id, name }) => `${id}\t${name}`).join('\n'));

export function createSameLists(deps: SameListsDeps): SameLists {
  const { clock, keptForMs } = deps;
  const seen = new Map<AccountId, Seen>();
  const hashes = new WeakMap<readonly Category[], string>();

  /** The account's categories as one text; undefined: they aren't known. */
  function namesOf(id: AccountId): string | undefined {
    const categories = deps.categories(id);
    if (categories.length === 0) return undefined;
    let hash = hashes.get(categories);
    if (hash === undefined) {
      hash = hashOf([...categories].sort((a, b) => (a.id < b.id ? -1 : 1)));
      hashes.set(categories, hash);
    }
    return hash;
  }

  /** What is still true of what it gave. */
  function seenOf(id: AccountId): Seen | undefined {
    const before = seen.get(id);
    if (before === undefined) return undefined;
    const isIt =
      before.server === deps.server(id) &&
      before.names === namesOf(id) &&
      !deps.replacedSince(id, before.since);
    if (!isIt) {
      seen.delete(id);
      return undefined;
    }
    const now = clock.monotonic();
    for (const [list, { at }] of before.lists) if (now - at >= keptForMs) before.lists.delete(list);
    return before;
  }

  function areCandidates(a: AccountId, b: AccountId): boolean {
    const server = deps.server(a);
    if (server === undefined || server !== deps.server(b)) return false;
    const names = namesOf(a);
    return names !== undefined && names === namesOf(b);
  }

  return {
    areCandidates,

    note(id, list, items) {
      const server = deps.server(id);
      const names = namesOf(id);
      if (server === undefined || names === undefined) return;
      const now = clock.monotonic();
      const lists = (seenOf(id) ?? { lists: new Map() }).lists;
      const since = seen.get(id)?.since ?? now;
      seen.set(id, { server, names, since, lists });
      lists.set(list, { streams: items.length === 0 ? '' : hashOf(items), at: now });
    },

    compare(a, b) {
      if (!areCandidates(a, b)) return 'different';
      const theirs = seenOf(b)?.lists;
      let answer: 'same' | 'unknown' = 'unknown';
      for (const [list, { streams }] of seenOf(a)?.lists ?? []) {
        const other = theirs?.get(list)?.streams;
        if (other === undefined) continue;
        if (other !== streams) return 'different';
        if (streams !== '') answer = 'same';
      }
      return answer;
    },
  };
}
