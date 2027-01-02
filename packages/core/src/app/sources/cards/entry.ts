// The entry of Movies or Series that is open (CORE-20; DESIGN.md §3, §4): one category of each
// account, read one account after another, several side by side once one is late (ADR-0020 §1.6),
// joined into cards that keep still, and kept for a Back.
// Main thread, in short tasks.
//
// - It reads its own visible categories and nothing else, each through `GroupedTitles.items`: the byte
//   guard, the library's adult switch, the accounts' turns (AGENTS.md rule 5).
// - A list that doesn't fit, or doesn't come, is apart and says why; the others are joined all the same.
// - The join takes one list at a time, whichever came first (`inTurn`), and an account's lists
//   together: without a year, what an account has twice decides (./join.ts).
// - Logs carry counts and a time: never a title, a category, an account or a host.
import { itemKeyOf, type AccountId, type ItemSummary } from '../../../domain/index.ts';
import { writable } from '../../../ports/index.ts';
import { failAs } from '../../accounts/rules.ts';
import type { CategoryGroupMember, TitleKind } from '../types.ts';
import { createCardJoin, keyCopies, type KeyedCopy } from './join.ts';
import { placeCards } from './place.ts';
import type {
  EntryCards,
  ItemOrder,
  MemberApart,
  TitleCard,
  TitleCardsDeps,
  TitleCardsVisit,
} from './types.ts';

export interface Entry {
  /** Opens it, or opens it again as it was left. The visit before does nothing any more. */
  open(order: ItemOrder): TitleCardsVisit;
  /** Accounts that answered since: their lists are read after those it has, and nothing moves. */
  add(members: readonly CategoryGroupMember[]): void;
  /** The cards as they are shown, also once the visit is closed. */
  cards(): readonly TitleCard[];
  /** Lets everything go. */
  drop(): void;
}

type Items = readonly ItemSummary[];
/** Why a list isn't among the cards. */
type Why = Omit<MemberApart, 'member'>;

/** A list's films as the provider orders them, and with their keys as they are joined. */
interface List {
  readonly items: Items;
  readonly keyed: readonly KeyedCopy[];
}

/** One category of one account. With neither `list` nor `apart` it is still to come. */
interface Part {
  readonly member: CategoryGroupMember;
  /** To be read: at first, at a Try again, and when its category changed behind. */
  todo: boolean;
  /** Being read: asked for, and not among the cards yet. */
  asked: boolean;
  /** The one that was joined: what is shown is put in order by it. */
  list: List | null;
  /** The one read since: it takes the place of `list` once all are joined again. */
  newer: List | null;
  apart: MemberApart | null;
}

/** The reading of an open entry. */
interface Reading {
  readonly stop: AbortController;
  running: boolean;
  /** Tells it, while it waits for an answer, that there may be more to read. */
  wake: () => void;
}

const TO_READ = { todo: true, asked: false, list: null, newer: null, apart: null };
const LOADING: EntryCards = { s: 'loading' };
/** Names read between two looks at the clock. */
const AT_ONCE = 10;
const nothing = (): void => undefined;

export function createEntry(
  { titles, limits, clock, log, rules }: TitleCardsDeps,
  kind: TitleKind,
  members: readonly CategoryGroupMember[],
  /** False: each film is a card, HD and 4K two. */
  joins: boolean,
): Entry {
  const lists = titles[kind];
  const state = writable(LOADING);
  const parts = members.map((member): Part => ({ member, ...TO_READ }));
  const isComing = ({ list, apart }: Part): boolean => list === null && apart === null;

  /** The parts among the cards, in the order they came. */
  let joined: readonly Part[] = [];
  let join = createCardJoin();
  /** The account in the join that may have another list to come. */
  let unended: AccountId | null = null;
  /** The first list was joined in the order chosen then, not in its provider's. */
  let sorted = false;
  /** The first list, while its names are read: its cards are shown before it is among `joined`. */
  let growing: Part | null = null;
  /** A list was read again since it was joined: a part has a `newer` one. */
  let outdated = false;

  let shown: readonly TitleCard[] = [];
  let waiting = 0;
  let held = 0;
  let order: ItemOrder = null;
  /** The join has more than what is shown. */
  let behind = false;
  /** A card isn't in its place, for the sake of those held. */
  let untidy = false;

  /** The visit that is open, and what it reads. */
  let current: object | null = null;
  let reading: Reading | null = null;

  const sizeOf = ({ list, newer }: Part): number => (newer ?? list)?.items.length ?? 0;
  const copies = (): number => joined.reduce((sum, part) => sum + sizeOf(part), 0);
  /** Lets the page draw, and answer a key or a finger. */
  const pause = (): Promise<void> => new Promise((resolve) => clock.after(0, resolve));

  // --- What the grid draws ----------------------------------------------------------------------
  function show(): void {
    const coming = [...new Set(parts.filter(isComing).map(({ member }) => member.accountId))];
    const apart = parts.flatMap((part) => part.apart ?? []);
    const first = coming.length === 0 ? apart[0] : undefined;
    if (joined.length > 0 || shown.length > 0) {
      state.set({ s: 'ready', cards: shown, waiting, coming, apart });
    } else if (first?.error !== undefined) {
      state.set({ s: 'failed', error: first.error, accountId: first.member.accountId });
    } else {
      state.set(LOADING);
    }
  }

  /** The cards as the providers order them, the first list having been joined in another order. */
  function asGiven(cards: readonly TitleCard[]): readonly TitleCard[] {
    const places = new Map<ItemSummary, number>();
    for (const { list } of joined) {
      for (const item of list?.items ?? []) places.set(item, places.size);
    }
    const placeOf = ({ sources: [first] }: TitleCard): number => places.get(first.item) ?? 0;
    return [...cards].sort((a, b) => placeOf(a) - placeOf(b));
  }

  /**
   * The cards that may be shown: those of an account that has more to come wait for its last list.
   * While a list left half read is read again, the join has none, and those shown are all there is.
   * Once it is in and has no film any more, there is none.
   */
  function ended(): readonly TitleCard[] {
    const found = join.cards();
    if (found.length === 0 && growing !== null) return shown;
    return unended === null ? found : found.slice(0, shown.length + waiting);
  }

  function place(found: readonly TitleCard[]): void {
    const given = order === null && sorted ? asGiven(found) : found;
    ({ cards: shown, waiting } = placeCards(shown, given, held, order));
    behind = false;
    // In Provider order nothing waits, but those held may be as another order had them.
    const inPlace = order !== null || given.every((card, at) => card === shown[at]);
    untidy = held > 0 && (untidy || waiting > 0 || !inPlace);
    show();
  }

  // --- Joining: one list at a time --------------------------------------------------------------
  let queue: Promise<unknown> = Promise.resolve();
  function inTurn(work: () => Promise<void>): Promise<void> {
    const done = queue.then(work);
    queue = done.catch(nothing);
    return done;
  }

  /**
   * The account in the join has given all it has: its cards may be shown. Three tasks: in a sorted
   * grid its new cards are sorted before they go among the others, or the last task is too long.
   */
  async function endAccount(signal: AbortSignal): Promise<void> {
    if (signal.aborted || unended === null) return;
    join.endAccount();
    unended = null;
    behind = true;
    await pause();
    if (signal.aborted) return;
    let found = join.cards();
    const compare = order;
    if (compare !== null) {
      const before = shown.length + waiting;
      const more = found
        .slice(before)
        .sort(({ sources: [a] }, { sources: [b] }) => compare(a.item, b.item));
      await pause();
      if (signal.aborted) return;
      if (order === compare) found = [...found.slice(0, before), ...more];
    }
    place(found);
  }

  /** `part` is in, or apart. Its account ends with its last one; `draw` until then. */
  async function settled(part: Part, signal: AbortSignal, draw = show): Promise<void> {
    part.asked = false;
    const { accountId } = part.member;
    const more = parts.some((one) => one.member.accountId === accountId && isComing(one));
    if (accountId === unended && !more) await endAccount(signal);
    else draw();
  }

  async function setApart(part: Part, why: Why, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    // A list that was read before stays as it was.
    if (part.list === null) part.apart = { member: part.member, ...why };
    await settled(part, signal);
  }

  /** Reads the names of a list, a slice in each task; null once the visit is over. */
  async function namesOf(
    { member: { accountId, libraryKey, category } }: Part,
    items: Items,
    signal: AbortSignal,
    each: (slice: readonly KeyedCopy[], read: number) => void = nothing,
  ): Promise<readonly KeyedCopy[] | null> {
    const keyed: KeyedCopy[] = [];
    while (keyed.length < items.length) {
      await pause();
      if (signal.aborted) return null;
      const from = keyed.length;
      const to = Math.min(from + limits.sliceItems, items.length);
      const until = clock.monotonic() + limits.sliceMs;
      do {
        const some = items.slice(keyed.length, Math.min(keyed.length + AT_ONCE, to));
        const copiesOf = some.map((item) => ({
          accountId,
          libraryKey,
          item,
          itemKey: itemKeyOf(libraryKey, item.kind, item.id),
          langHint: category.langTags,
        }));
        keyed.push(
          ...(joins ? keyCopies(copiesOf, rules) : copiesOf.map((copy) => ({ copy, match: null }))),
        );
      } while (keyed.length < to && clock.monotonic() < until);
      each(keyed.slice(from), keyed.length);
    }
    await pause();
    return signal.aborted ? null : keyed;
  }

  /** A list that came goes among the cards, or takes the place of the one read before it. */
  async function putIn(part: Part, items: Items, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    const others = copies() - sizeOf(part);
    if (others > 0 && others + items.length > limits.maxCopies) {
      return setApart(part, { why: 'too-many' }, signal);
    }
    if (part.list !== null) {
      const keyed = await namesOf(part, items, signal);
      if (keyed === null) return;
      part.newer = { items, keyed };
      part.asked = false;
      outdated = true;
      return;
    }

    if (unended !== part.member.accountId) await endAccount(signal);
    let inOrder = items;
    if (others === 0 && order !== null) {
      const compare = order;
      await pause();
      inOrder = [...items].sort(compare);
      sorted = true;
    }
    // While there is nothing to look at, its films show as their names are read.
    const grows = others === 0 && shown.length === 0;
    if (grows) growing = part;
    let last = -limits.publishEveryMs;
    const keyed = await namesOf(part, inOrder, signal, (slice, read) => {
      if (!grows) return;
      join.add(slice);
      // The first films together, enough for a screen, however short the first tasks are.
      if (read < Math.min(limits.sliceItems, items.length)) return;
      if (clock.monotonic() - last < limits.publishEveryMs) return;
      last = clock.monotonic();
      place(join.cards());
    });
    if (keyed === null) {
      // Half a list is no use to the join: the next visit reads it again, before any other.
      if (grows) {
        join = createCardJoin();
        unended = null;
      }
      return;
    }
    growing = null;
    if (!grows) join.add(keyed);
    part.list = { items, keyed };
    joined = [...joined, part];
    unended = part.member.accountId;
    // None of the first cards can go on another's, whatever its account has to come.
    await settled(part, signal, others === 0 ? () => place(join.cards()) : show);
  }

  /** Joins every list again, some having been read again: in the order they came the first time. */
  async function joinAgain(signal: AbortSignal): Promise<void> {
    const again = createCardJoin();
    for (const [at, { member, list, newer }] of joined.entries()) {
      again.add((newer ?? list)?.keyed ?? []);
      if (joined[at + 1]?.member.accountId !== member.accountId) again.endAccount();
      await pause();
      if (signal.aborted) return;
    }
    join = again;
    for (const part of joined) {
      part.list = part.newer ?? part.list;
      part.newer = null;
    }
    outdated = false;
    untidy = true;
    place(join.cards());
  }

  // --- Reading: one list after another ----------------------------------------------------------
  /** `answer`: its account did; `done`: its films are in, or it is apart. Neither rejects. */
  function take(part: Part, signal: AbortSignal) {
    part.todo = false;
    part.asked = true;
    // Nothing more fits: it isn't asked for.
    const full = part.list === null && copies() >= limits.maxCopies;
    const priority = part === parts[0] ? 'user' : 'visible';
    const answer: Promise<Items | Why> = full
      ? Promise.resolve({ why: 'too-many' })
      : lists.items(part.member, { priority, signal }).catch((caught: unknown): Why => {
          const { error } = failAs(caught, 'load-category');
          return { why: error.code === 'CATEGORY_TOO_LARGE' ? 'too-large' : 'failed', error };
        });
    const done = answer.then((given) =>
      inTurn(() => ('why' in given ? setApart(part, given, signal) : putIn(part, given, signal))),
    );
    return { answer, done };
  }

  /** Whether an account takes so long to answer that what it gave before is shown meanwhile. */
  const isSlow = (answer: Promise<unknown>): Promise<boolean> =>
    new Promise((resolve) => {
      const cancel = clock.after(limits.overtakeAfterMs, () => resolve(true));
      void answer.then(() => {
        cancel();
        resolve(false);
      });
    });

  async function read(visit: Reading): Promise<void> {
    const { signal } = visit.stop;
    const started = clock.monotonic();
    /** What is being read, the late ones too: those that the next ones don't wait for. */
    const running = new Set<Part>();
    const late = new Set<Part>();
    let atOnce = 1;

    /** Reads `part`; `visit.wake` says that it is done, or late. */
    function begin(part: Part): void {
      const { answer, done } = take(part, signal);
      running.add(part);
      const cancel = clock.after(limits.askNextAfterMs, () => {
        late.add(part);
        atOnce = limits.askedAtOnce;
        visit.wake();
      });
      void done.then(() => {
        cancel();
        running.delete(part);
        late.delete(part);
        visit.wake();
      });
      // What its account gave already doesn't wait for it either.
      void isSlow(answer).then((slow) => {
        if (slow) void inTurn(() => endAccount(signal));
      });
    }

    function nextPart(): Part | undefined {
      if (running.size - late.size >= atOnce) return undefined;
      const busy = [...running];
      const isAsked = ({ member: { accountId } }: Part): boolean =>
        busy.some((one) => one.member.accountId === accountId);
      const next = parts.filter(({ todo, asked }) => todo && !asked);
      // First the list that was left half read: its cards are shown, and only it gives them again.
      // Then what is new, before what is read again; of an account that is late, last.
      return (
        next.find((one) => one === growing) ??
        next.find((one) => isComing(one) && !isAsked(one)) ??
        next.find(isComing) ??
        next[0]
      );
    }

    while (!signal.aborted) {
      const part = nextPart();
      if (part !== undefined) {
        begin(part);
      } else if (running.size > 0) {
        await new Promise<void>((resolve) => (visit.wake = resolve));
      } else if (outdated) {
        await inTurn(() => joinAgain(signal));
      } else {
        visit.running = false;
        log.info('title cards: an entry is whole', {
          kind,
          lists: joined.length,
          apart: parts.length - joined.length,
          copies: copies(),
          cards: shown.length,
          ms: Math.round(clock.monotonic() - started),
        });
        return;
      }
    }
  }

  function start(): void {
    if (reading === null) return;
    if (reading.running) {
      reading.wake();
    } else if (outdated || parts.some(({ todo }) => todo)) {
      reading.running = true;
      void read(reading);
    }
  }

  function stop(): void {
    reading?.stop.abort();
    reading = null;
    for (const part of parts) {
      part.todo ||= part.asked;
      part.asked = false;
    }
  }

  const unfollow = lists.onChanged((change) => {
    if (change.what !== 'items') return;
    for (const part of parts) {
      const { accountId, category } = part.member;
      if (accountId !== change.accountId || category.id !== change.categoryId) continue;
      if (part.apart === null) part.todo = true;
    }
    start();
  });

  // --- The visit --------------------------------------------------------------------------------
  function sort(next: ItemOrder): void {
    order = next;
    held = 0;
    if (shown.length === 0) return;
    const found = ended();
    // Equal ones go by the providers' order, not by the one before.
    shown = [];
    place(found);
  }

  function settle(): void {
    held = 0;
    if (behind || untidy) place(ended());
  }

  function retry(): void {
    const all = state.get().s === 'failed';
    for (const part of parts) {
      if (part.apart === null || !(all || part.apart.why === 'failed')) continue;
      part.apart = null;
      part.todo = true;
    }
    show();
    start();
  }

  return {
    add(more) {
      parts.push(...more.map((member): Part => ({ member, ...TO_READ })));
      show();
    },

    open(next) {
      const visit = {};
      const back = current === null;
      current = visit;
      if (next !== order) sort(next);
      else if (back) settle();
      reading ??= { stop: new AbortController(), running: false, wake: nothing };
      start();
      /** Does nothing once the entry was opened again, or let go. */
      const whileOpen =
        <A extends readonly unknown[]>(act: (...args: A) => void) =>
        (...args: A): void => {
          if (current === visit) act(...args);
        };
      return {
        state,
        hold: whileOpen((count: number) => {
          held = count;
        }),
        sort: whileOpen(sort),
        settle: whileOpen(settle),
        retry: whileOpen(retry),
        close: whileOpen(() => {
          current = null;
          stop();
        }),
      };
    },

    cards() {
      const now = state.get();
      return now.s === 'ready' ? now.cards : [];
    },

    drop() {
      stop();
      unfollow();
      current = null;
      join = createCardJoin();
      joined = [];
      shown = [];
      for (const part of parts) part.list = part.newer = null;
      state.set(LOADING);
    },
  };
}
