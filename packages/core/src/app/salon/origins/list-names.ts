// The lists of an account that no index answers for, by what their names say (US-74; ADR-0024 §1.1, §6.1).
// The rules that read a name are 20 KB and take the main thread 0.25 ms a name on a laptop, so they are
// loaded only when such an account is there, and read a slice at a time. Main thread.
import type {
  AccountId,
  CatalogueKind,
  Category,
  LangTag,
  Origin,
  SmartKind,
} from '../../../domain/index.ts';
import type { Clock, Unsubscribe } from '../../../ports/index.ts';
import type { SalonRailsDeps } from '../rails.ts';
import type { ContentLanguageState } from '../../languages/types.ts';
import { categoriesShown, isAdult } from '../../sources/shown.ts';
import type { SalonRails } from '../types.ts';
import { namedList, type NamedList } from './held.ts';

/** Where a list's name, and its language tags, say that its titles were made (domain/salon). */
type ReadsOrigin = (name: string, kind: CatalogueKind, tags: readonly LangTag[]) => Origin;

export interface ListNamesDeps extends Pick<SalonRailsDeps, 'account' | 'languages' | 'log'> {
  readonly rail: Pick<SalonRails, 'categories'>;
  /** Loads the rules. One that fails is asked for again at the next opening. */
  readonly readNames: () => Promise<ReadsOrigin>;
  readonly clock: Pick<Clock, 'after' | 'monotonic'>;
  readonly sliceMs: number;
}

export interface ListNames {
  /**
   * The account's lists that show, without the adult ones; undefined: their names are being read, and
   * `changed` is called once they are. None for an account whose lists or choices aren't known.
   */
  of(id: AccountId, changed: () => void): readonly NamedList[] | undefined;
  /** The names that couldn't be read are asked for again. */
  again(): void;
  dispose(): void;
}

export function createListNames(kind: SmartKind, deps: ListNamesDeps): ListNames {
  const { rail, account, languages, clock } = deps;
  /** By the list's name: its tags are in it. */
  const origins = new Map<string, Origin>();
  const made = new Map<
    AccountId,
    {
      readonly of: readonly Category[];
      readonly by: ContentLanguageState;
      readonly lists: readonly NamedList[];
    }
  >();
  let waiting: (() => void)[] = [];
  let rules: Promise<ReadsOrigin> | undefined;
  /** They didn't load: such an account gives nothing, and the foot names it all the same. */
  let hasFailed = false;
  const left = new Map<string, readonly LangTag[]>();
  let stopNext: Unsubscribe | undefined;

  function ended(): void {
    const all = waiting;
    waiting = [];
    for (const changed of all) changed();
  }

  function goOn(read: ReadsOrigin): void {
    const until = clock.monotonic() + deps.sliceMs;
    do {
      const [next] = left;
      if (next === undefined) {
        stopNext = undefined;
        ended();
        return;
      }
      const [name, tags] = next;
      left.delete(name);
      origins.set(name, read(name, kind, tags));
    } while (clock.monotonic() < until);
    stopNext = clock.after(0, () => goOn(read));
  }

  function start(lists: readonly Category[], changed: () => void): void {
    if (!waiting.includes(changed)) waiting.push(changed);
    for (const { name, langTags } of lists) left.set(name, langTags);
    if (stopNext !== undefined || rules !== undefined) return;
    rules = deps.readNames();
    rules.then(
      (read) => {
        rules = undefined;
        goOn(read);
      },
      () => {
        rules = undefined;
        hasFailed = true;
        left.clear();
        deps.log.warn('Salon’s rail by language: the names’ rules did not load', { kind });
        ended();
      },
    );
  }

  return {
    of(id, changed) {
      const one = account(id);
      const of = rail.categories(id);
      const by = one && languages.of(one.libraryKey).state.get();
      if (one === undefined || by?.loaded !== true || of.length === 0) return [];
      const before = made.get(id);
      if (before?.of === of && before.by === by) return before.lists;
      const isShown = categoriesShown(by, kind, of);
      const shown = of.filter((category) => isShown(category) && !isAdult(category));
      const unread = shown.filter(({ name }) => !origins.has(name));
      if (unread.length > 0) {
        if (hasFailed) return [];
        start(unread, changed);
        return undefined;
      }
      const lists = shown.flatMap((category): NamedList[] => {
        const origin = origins.get(category.name);
        const { libraryKey } = one;
        const member = { accountId: id, libraryKey, category, visible: true };
        return origin === undefined ? [] : [namedList(kind, member, origin)];
      });
      made.set(id, { of, by, lists });
      return lists;
    },
    again() {
      hasFailed = false;
    },
    dispose() {
      stopNext?.();
      stopNext = undefined;
      left.clear();
      waiting = [];
    },
  };
}
