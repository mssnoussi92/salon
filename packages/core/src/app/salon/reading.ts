// The reading of an entry of Salon's own list (US-72 PR 3a, 3b; ADR-0024 §5): up to a hundred lists of
// several accounts, read one after another into rows that keep still. Main thread, in short tasks. What
// a list becomes is its kind's (`Reading`): the rows of Live TV are ./live-reading.ts's, the cards of
// films and series ./title-reading.ts's.
//
// - **What is asked** (AGENTS.md rule 5): the entry's visible categories, one at a time a server and two
//   servers at once, three from the first one that is late for `askNextAfterMs`, the late ones apart
//   (ADR-0020 §1.6); each through the byte guard; never another category, never `listAllItems`. Each
//   call is in the account's turn (../sources/turns.ts) and under a `read` hold.
// - **In which order:** ./plan.ts. The rows are in that order whoever answers first, except behind a
//   server that lets `overtakeAfterMs` go by: the others' go before its own.
// - **How far:** channels are read by themselves to the bound. Films and series (`ahead`) are read while
//   fewer cards than that come after those the person has reached (`hold`): then one list is asked, and
//   its cards say whether another one is. A second server is asked beside it only when the first is slow
//   or the last list asked didn't come, and then whichever comes first goes in.
// - **Accounts with the same lists** (./same-lists.ts) are asked once. The first list that has channels
//   is asked of each, and that says it. When they differ, each is read, so that no channel is missing.
//   When the first one refuses, the next one is asked in its place.
// - **The device's cache** (12 h) answers with no request. A list that is older is asked for again here,
//   in its server's turn, and not behind (`answerWithinMs`): a hundred old lists would be a burst. The
//   very first one shows meanwhile. If it has changed, the rows are made again.
// - **While something plays** each server gives one list, and no more by itself. What was on its way is
//   asked again once nothing plays, the new copy of an old list that shows too.
// - **The bound** is in channels, or copies of titles, as they are read, before equal ones are joined. A twin's aren't counted:
//   it shares its neighbour's.
// - A server that says nothing goes last, with a longer wait; then only the cache can answer for its
//   other lists, however old (`cacheAnswerMs`). Those it doesn't have are given up, and the notes name
//   their accounts. No other retry: the person has "Try again".
// - What a library hides isn't there (`itemsShown`).
// - One entry is kept, the last: opened again within 12 h it goes on where it was, and asks again for the
//   lists that didn't come. What the household hid or showed meanwhile, a list or adult titles, counts
//   from then on.
// - **May the rows be drawn now?** `mayShow` says it at every drawing, from what is in them and from the
//   choices of this moment, and nothing else remembers it. Not while a library whose adult titles are in
//   them hides these, or has its choices read (then nobody knows), nor with a list that left while the
//   entry was closed. The state is then `loading`, and `mayShow` has started what ends it:
//
//   | What happens | To the rows | To the state |
//   |---|---|---|
//   | Opened, or opened again | they go on; a list that left: made again | drawn at once |
//   | Left | a join or a remake is cut, and goes on or starts again later | as it was |
//   | Another account in use | as they were | `loading` at the next drawing, until the choices are read |
//   | The choices are read, or changed | made again when they were made by others | `loading` at once if they may not show |
//   | A list came | its channels go in, by the choices of now | drawn, if they may show |
// - Logs carry counts, times and codes: never a name, an account or a host.
import {
  type AccountId,
  type AppError,
  type CatalogueKind,
  type ErrorCode,
  type ItemSummary,
  type LibraryKey,
  type SourceKey,
} from '../../domain/index.ts';
import type { LoadOpts } from '../../data/index.ts';
import {
  writable,
  type PlaybackState,
  type ReadableStore,
  type Unsubscribe,
} from '../../ports/index.ts';
import { failAs } from '../accounts/rules.ts';
import type { AccountServices } from '../accounts/index.ts';
import type { ContentLanguageState } from '../languages/types.ts';
import { SILENT_CODES } from '../sources/limits.ts';
import { lookUp } from '../sources/lookup.ts';
import { itemsShown } from '../sources/shown.ts';
import type {
  CategoryGroup,
  CategoryGroupMember,
  GroupedListsDeps,
  GroupNote,
} from '../sources/types.ts';
import { SALON_READING } from './limits.ts';
import { planReads } from './plan.ts';
import { createSameLists, type SameLists } from './same-lists.ts';
import type {
  ReadingLimits,
  ReadingState,
  SalonRails,
  SalonReadState,
  SalonReadVisit,
  ServerMember,
} from './types.ts';

export interface ReadingDeps
  extends
    Pick<GroupedListsDeps, 'pool' | 'data' | 'languages' | 'turns' | 'account' | 'clock' | 'log'>,
    Pick<AccountServices, 'replacedSince'> {
  /** Salon's rail of the kind: which accounts have the same categories. */
  readonly rails: Pick<SalonRails, 'categories'>;
  /** What plays or starts on this screen. */
  readonly playback: ReadableStore<Pick<PlaybackState, 's'>>;
  readonly limits?: Partial<ReadingLimits>;
  /** What is known of two accounts' lists, when another reader needs it too. */
  readonly sameLists?: SameLists;
}

export type Items = readonly ItemSummary[];

/** A list that goes among the rows. */
interface ReadList {
  /** The same as long as it is this list of this account on this server. */
  readonly key: string;
  readonly member: CategoryGroupMember;
  readonly server: SourceKey;
  /** As its provider gives them: the same array each time, for a twin too. */
  readonly given: Items;
  /** Those that its library shows. */
  readonly shown: Items;
  /** The account that was asked for them, when another one's answer stands for this list. */
  readonly twinOf: AccountId | undefined;
  /** Its account has no other list in the entry. */
  readonly isOnly: boolean;
}

/**
 * Runs `each` over all of them in short tasks. False: the entry was closed, or was let go. What isn't
 * whole then is given again, from its beginning.
 */
type InSlices = <T>(
  all: readonly T[],
  each: (one: T) => void,
  afterSlice?: () => void,
) => Promise<boolean>;

/** The rows that the lists of an entry become, one list after another. */
export interface Shelf<Row> {
  /** Adds rows at the end, or sources to rows that are there. `draw`: what is in may show already. */
  add(list: ReadList, inSlices: InSlices, draw: () => void): Promise<boolean>;
  /** So far. No array that was given is changed. */
  rows(): readonly Row[];
  /** False: another shelf would join them by another rule now. Absent: there is one rule. */
  readonly isCurrent?: () => boolean;
  /**
   * False: a list was added while its account was alone in the entry (`ReadList.isOnly`), or wasn't, and
   * that is otherwise now. Asked at each opening only, so that no row changes under the person.
   */
  readonly isAsRead?: (isOnly: (id: AccountId) => boolean) => boolean;
}

/** What a kind makes of its lists. */
export interface Reading<Row> {
  readonly kind: CatalogueKind;
  /** For the log. */
  readonly what: string;
  /** Channels, or copies of titles, of one entry. */
  readonly maxItems: number;
  /** So many rows are kept ready after those held; null: all is read by itself. */
  readonly ahead: number | null;
  readonly createShelf: () => Shelf<Row>;
  /** The rows in the order to show them, while the person is among the first `held` of `shown`. */
  readonly place?: (shown: readonly Row[], found: readonly Row[], held: number) => readonly Row[];
}

/** The entries of one kind, one at a time. */
export interface EntryReader<Row> {
  open(lists: CategoryGroup): SalonReadVisit<Row>;
  /** Lets the one that is open, or kept, go. */
  forget(): void;
}

/** One category of one account. */
interface Part {
  readonly key: string;
  readonly member: CategoryGroupMember;
  readonly server: SourceKey;
  /**
   * `todo`: to be asked; `asked`; `here`: it has come, and waits for its place among the rows; `in`: its
   * channels are in the rows; `failed`; `over`: past the bound.
   */
  s: 'todo' | 'asked' | 'here' | 'in' | 'failed' | 'over';
  /** As its provider gives them, whatever its library hides; null while they aren't here. */
  items: Items | null;
  /** Its list is this one's, account by account: `items` stays null. */
  twinOf: Part | null;
  error: AppError | null;
  /** The parts of the same category of accounts that may have the same lists, itself too. */
  same: readonly Part[];
}

/** How a server behaves, for as long as its entry is kept. */
interface Server {
  busy: boolean;
  /** What is asked of it hasn't come for `askNextAfterMs`: another server is asked meanwhile. */
  isLate: boolean;
  /** What is asked of it hasn't come for `overtakeAfterMs`: the rows of the others don't wait. */
  isSlow: boolean;
  /** It let its time go by once: it is asked after all the others, and has longer to answer. */
  isLast: boolean;
  /** Nothing came of what it was asked last. */
  isSilent: boolean;
  /** Nor the time after: its other lists are looked for in the cache, and not waited for. */
  isGone: boolean;
}

/** What says that nobody is there, and not that one account is refused. */
const NOBODY: readonly ErrorCode[] = ['PROVIDER_UNREACHABLE', 'PROVIDER_DOWN', 'DEVICE_OFFLINE'];

const keyOf = ({ accountId, libraryKey, category }: CategoryGroupMember, server: SourceKey) =>
  [accountId, server, libraryKey, category.id, category.name, category.langTags.join()].join('|');

const hasSameItems = (a: Items, b: Items): boolean =>
  a.length === b.length && a.every(({ id, name }, at) => id === b[at]?.id && name === b[at].name);

/** An entry that is read, or was. */
interface Entry<Row> {
  readonly key: string;
  readonly startedAt: number;
  /** It shows a list that is out of date, and was left before the new one came. */
  readonly isOld: () => boolean;
  open(lists: CategoryGroup): SalonReadVisit<Row>;
  /** Lets everything go. */
  drop(): void;
}

export function createEntryReader<Row>(deps: ReadingDeps, reading: Reading<Row>): EntryReader<Row> {
  const { rails, playback, languages, turns, clock, log } = deps;
  const { kind, maxItems, ahead } = reading;
  const limits = { ...SALON_READING, ...deps.limits };
  const sameLists =
    deps.sameLists ??
    createSameLists({
      categories: rails.categories,
      server: (id) => deps.account(id)?.sourceKey,
      replacedSince: deps.replacedSince,
      clock,
      keptForMs: limits.keptForMs,
    });
  const isPlaying = (): boolean => !['idle', 'failed'].includes(playback.get().s);
  /** Lets the page draw, and answer a key or a finger. */
  const pause = (): Promise<void> => new Promise((resolve) => clock.after(0, resolve));

  /** The visible lists, each with its server and the first account that may have the same. */
  function membersOf({ members }: CategoryGroup): readonly ServerMember[] {
    const accounts = [...new Set(members.map(({ accountId }) => accountId))];
    const first = new Map(
      accounts.map((id) => [id, accounts.find((one) => sameLists.areCandidates(one, id)) ?? id]),
    );
    return members.flatMap((member): ServerMember[] => {
      const server = deps.account(member.accountId)?.sourceKey;
      if (server === undefined || !member.visible) return [];
      return [{ member, server, listsOf: first.get(member.accountId) ?? member.accountId }];
    });
  }

  function createEntry(key: string): Entry<Row> {
    const startedAt = clock.monotonic();
    const state = writable<SalonReadState<Row>>({ s: 'loading' });
    const servers = new Map<SourceKey, Server>();
    /** In the order of the plan. */
    let parts: readonly Part[] = [];
    /** Those in the rows, in the order they came. */
    let joined: readonly Part[] = [];
    /** Some of their channels are in the rows, not all: the join goes on, or a close has cut it. */
    const begun = new Set<Part>();
    /** Whether each library showed the titles marked as adult when its channels went into `rows`. */
    let adultIn = new Map<LibraryKey, boolean>();
    /** The same of the rows that are being made again; null: none are. */
    let adultInNext: Map<LibraryKey, boolean> | null = null;
    let rows = reading.createShelf();
    /** What is in them, before equal ones are joined. */
    let size = 0;
    /** What the screen drew last, for `Reading.place`. */
    let shown: readonly Row[] = [];
    /** The person is among the first so many. */
    let held = 0;
    let isOver = false;
    /** A list in the rows was changed or is gone, or a library shows other channels. */
    let isOutdated = false;
    /** Those of the rows that left while the entry was closed: hidden, or marked as adult since. */
    let gone: readonly Part[] = [];
    /** Libraries whose choices are being read, for `mayShow`. */
    const awaited = new Set<LibraryKey>();
    let isJoining = false;
    /** The visit that is open; null: the entry is closed. */
    let current: object | null = null;
    const asking = new Map<Part, AbortController>();
    let stops: readonly Unsubscribe[] = [];
    let stopDrawing: Unsubscribe | null = null;
    /** The log has said that it is read. */
    let isSaid = false;
    /** The old list that shows until it has been asked for again: left so, the entry isn't kept. */
    let old: Part | null = null;
    /** The last list that was asked for didn't come. */
    let isMissing = false;

    const serverOf = (server: SourceKey): Server => {
      const known = servers.get(server) ?? {
        busy: false,
        isLate: false,
        isSlow: false,
        isLast: false,
        isSilent: false,
        isGone: false,
      };
      servers.set(server, known);
      return known;
    };
    const isLeft = ({ s }: Part): boolean => s === 'todo' || s === 'asked' || s === 'here';
    const hasCome = ({ s }: Part): boolean => s === 'here' || s === 'in';
    /** The account has one list in the entry. */
    const isOnly = (id: AccountId): boolean =>
      parts.filter(({ member }) => member.accountId === id).length === 1;
    /** Beside a picture: the first list of each server, and no more. */
    const mayAsk = ({ server }: Part): boolean =>
      !isPlaying() || !parts.some((part) => part.server === server && hasCome(part));

    /** Those that have come reach the bound: no more is asked. */
    const isEnough = (): boolean =>
      parts.reduce((sum, { items }) => sum + (items?.length ?? 0), 0) >= maxItems;
    /** The person is near enough to the end of the rows for the next list. */
    const isNear = (): boolean => ahead === null || rows.rows().length < held + ahead;

    // --- What the screen draws ------------------------------------------------------------------
    function readingNow(): ReadingState {
      const left = parts.filter(isLeft);
      const restOf = (): ReadingState['rest'] => {
        if (isOver) return 'over';
        if (left.length === 0) return 'none';
        if (left.some(({ s }) => s !== 'todo')) return 'coming';
        if (!isNear()) return 'below';
        return left.some(mayAsk) ? 'coming' : 'paused';
      };
      return {
        read: parts.filter(({ s }) => s === 'in').length,
        lists: parts.length,
        rest: restOf(),
      };
    }

    /** A library's choices once they are read; null: the entry was closed. A switch may move it meanwhile. */
    async function choicesOf(libraryKey: LibraryKey): Promise<ContentLanguageState | null> {
      for (;;) {
        const library = languages.of(libraryKey);
        await library.ready();
        if (current === null) return null;
        const choices = library.state.get();
        if (choices.loaded && languages.of(libraryKey) === library) return choices;
        await pause();
      }
    }

    /** Those of a library that nobody tells of when they have come. */
    async function drawOnceRead(libraryKey: LibraryKey): Promise<void> {
      if (awaited.has(libraryKey)) return;
      awaited.add(libraryKey);
      await choicesOf(libraryKey);
      awaited.delete(libraryKey);
      draw();
    }

    /** The one rule for the rows of now (the header). It also starts what makes them right again. */
    function mayShow(): boolean {
      const isGone = gone.some((part) => joined.includes(part) || begun.has(part));
      if (isGone && adultInNext === null) isOutdated = true;
      let may = !isGone;
      for (const [libraryKey, hasAdult] of adultIn) {
        const { loaded, showAdult } = languages.of(libraryKey).state.get();
        if (!loaded) void drawOnceRead(libraryKey);
        if (hasAdult && !(loaded && showAdult)) may = false;
      }
      for (const [libraryKey, was] of adultInNext ?? adultIn) {
        const { loaded, showAdult } = languages.of(libraryKey).state.get();
        if (loaded && showAdult !== was) isOutdated = true;
      }
      if (isOutdated) void joinAll();
      return may;
    }

    function draw(): void {
      stopDrawing?.();
      stopDrawing = null;
      if (current === null) return;
      if (!mayShow()) {
        if (state.get().s !== 'loading') state.set({ s: 'loading' });
        return;
      }
      const notes = new Map<AccountId, GroupNote>();
      for (const { error, member } of parts) {
        const { accountId } = member;
        if (error !== null && !notes.has(accountId)) notes.set(accountId, { accountId, error });
      }
      const now = readingNow();
      const found = rows.rows();
      const all = reading.place?.(shown, found, held) ?? found;
      shown = all;
      const [first] = notes.values();
      if (all.length === 0 && now.rest === 'coming') state.set({ s: 'loading' });
      else if (first !== undefined && now.read === 0 && all.length === 0) {
        state.set({ s: 'failed', ...first });
      } else state.set({ s: 'ready', rows: all, reading: now, notes: [...notes.values()] });
      const isRead = now.rest === 'none' || now.rest === 'over';
      if (isRead && !isSaid) {
        log.info(`Salon’s ${reading.what}: an entry is read`, {
          ...now,
          [reading.what]: size,
          rows: all.length,
          ms: Math.round(clock.monotonic() - startedAt),
        });
      }
      isSaid = isRead;
    }

    /** The first channels at once, then several lists in one drawing. */
    function drawSoon(): void {
      if (state.get().s !== 'ready' || !parts.some(isLeft)) draw();
      else stopDrawing ??= clock.after(limits.drawEveryMs, draw);
    }

    // --- Joining: one list at a time ------------------------------------------------------------
    const inSlices: InSlices = async (all, each, afterSlice) => {
      const into = rows;
      for (let at = 0; at < all.length;) {
        await pause();
        if (current === null || into !== rows) return false;
        const until = clock.monotonic() + limits.sliceMs;
        const end = Math.min(at + limits.sliceItems, all.length);
        do {
          for (const one of all.slice(at, Math.min(at + 10, end))) each(one);
          at = Math.min(at + 10, end);
        } while (at < end && clock.monotonic() < until);
        afterSlice?.();
      }
      return current !== null;
    };

    /** The channels of a part that its library shows, among `into`. */
    async function addTo(
      into: Shelf<Row>,
      part: Part,
      adultBy: Map<LibraryKey, boolean>,
      drawIt: () => void,
    ): Promise<boolean> {
      const { accountId, libraryKey, category } = part.member;
      const choices = await choicesOf(libraryKey);
      if (choices === null) return false;
      const items = (part.twinOf ?? part).items ?? [];
      // It has changed since the library's list before this one.
      const was = adultBy.get(libraryKey);
      if (was !== undefined && was !== choices.showAdult) isOutdated = true;
      // Once they are in, they are until the rows are made again.
      adultBy.set(libraryKey, was === true || choices.showAdult);
      const list: ReadList = {
        key: part.key,
        member: part.member,
        server: part.server,
        given: items,
        shown: itemsShown(choices, category, items),
        twinOf: part.twinOf?.member.accountId,
        isOnly: isOnly(accountId),
      };
      return into.add(list, inSlices, drawIt);
    }

    /** The next list that has its place now: none is before it that may still come soon. */
    function nextIn(): Part | undefined {
      const isAsking = !isEnough();
      // Cards of a list that a close has cut show already: the others' go after all of its own.
      const cut = ahead === null ? undefined : parts.find((part) => begun.has(part));
      if (cut?.s === 'here') return cut;
      // One server has had its 3 s: each of the others that is late isn't given them again.
      const isOnceSlow = [...servers.values()].some((how) => how.isSlow || how.isLast);
      for (const part of parts) {
        if (part.s === 'here' && (part.twinOf === null || part.twinOf.s === 'in')) return part;
        const { isLate, isSlow, isLast } = serverOf(part.server);
        const isAwaited =
          ahead === null
            ? part.s === 'asked' || (part.s === 'todo' && isAsking && mayAsk(part))
            : part.s === 'asked' && !isMissing;
        if (isAwaited && !isSlow && !isLast && !(isLate && isOnceSlow)) return undefined;
      }
      return undefined;
    }

    /** Nothing more fits: a part of a list would be no use, and the next ones aren't asked. */
    function stopAtBound(): void {
      isOver = true;
      // One that had begun before the entry was closed: what it has in the rows goes.
      if (begun.size > 0) isOutdated = true;
      for (const part of parts) {
        if (!isLeft(part)) continue;
        asking.get(part)?.abort();
        if (part === old) old = null;
        part.s = 'over';
        part.items = null;
      }
    }

    async function putIn(part: Part): Promise<void> {
      const more = part.items?.length ?? 0;
      if (size > 0 && size + more > maxItems) return stopAtBound();
      // Its channels show as they are added: they are at the end, or beside one that is there.
      begun.add(part);
      if (!(await addTo(rows, part, adultIn, drawSoon))) return;
      if (!parts.includes(part)) {
        // The household hid it meanwhile.
        isOutdated = true;
        return;
      }
      begun.delete(part);
      part.s = 'in';
      size += more;
      joined = [...joined, part];
    }

    /** Every list again, in the order they came; those shown stay until all are. */
    async function joinAgain(): Promise<void> {
      isOutdated = false;
      const adultBy = new Map<LibraryKey, boolean>();
      adultInNext = adultBy;
      const again = reading.createShelf();
      const all = joined.filter((part) => parts.includes(part));
      for (const part of all) {
        if (!(await addTo(again, part, adultBy, () => undefined))) {
          isOutdated = true;
          adultInNext = null;
          return;
        }
      }
      rows = again;
      adultIn = adultBy;
      adultInNext = null;
      begun.clear();
      joined = all;
      size = all.reduce((sum, { items }) => sum + (items?.length ?? 0), 0);
    }

    async function joinAll(): Promise<void> {
      if (isJoining) return;
      isJoining = true;
      while (current !== null) {
        const part = isOutdated ? undefined : nextIn();
        if (isOutdated) await joinAgain();
        else if (part !== undefined) await putIn(part);
        else break;
        drawSoon();
      }
      isJoining = false;
      if (current === null) return;
      if (size >= maxItems && parts.some(isLeft)) {
        stopAtBound();
        if (isOutdated) return joinAll();
        drawSoon();
      }
      askMore();
    }

    // --- Asking ---------------------------------------------------------------------------------
    /** Those that a neighbour has answered for. */
    function answerForTwins(): void {
      for (const part of parts) {
        if (part.s !== 'todo') continue;
        const twin = part.same.find(
          (one) =>
            one.items !== null &&
            sameLists.compare(one.member.accountId, part.member.accountId) === 'same',
        );
        if (twin === undefined) continue;
        part.twinOf = twin;
        part.s = 'here';
      }
    }

    function came(part: Part, items: Items): void {
      isMissing = false;
      const { accountId, category } = part.member;
      if (part.same.length > 1) sameLists.note(accountId, category.id, items);
      const before = part.items;
      const twin = part.same.find(
        (one) => one !== part && one.items !== null && hasSameItems(one.items, items),
      );
      // Not kept twice, nor its names read twice. An empty list is its own.
      if (before === null && twin !== undefined && items.length > 0) part.twinOf = twin;
      else part.items = items;
      if (part.s === 'asked') part.s = 'here';
      // Its channels are in the rows, or on their way: those of an old list.
      else if (before !== null && !hasSameItems(before, items)) isOutdated = true;
    }

    function failed(part: Part, error: AppError): void {
      const { member, server, same } = part;
      const { code } = error;
      const giveUp = (which: (one: Part) => boolean): void => {
        for (const one of parts) {
          if (one.s !== 'todo' || !which(one)) continue;
          one.s = 'failed';
          one.error = error;
        }
      };
      isMissing = true;
      part.s = 'todo';
      if (NOBODY.includes(code)) {
        const how = serverOf(server);
        // The others may be in the cache: each is asked for, and fails by itself.
        if (how.isSilent) {
          how.isGone = true;
          giveUp((one) => one === part);
        }
        how.isLast = true;
        how.isSilent = true;
      } else if (SILENT_CODES.includes(code)) {
        giveUp((one) => one.member.accountId === member.accountId);
      } else {
        // The same list is as large for its neighbours.
        giveUp((one) => one === part || (code === 'CATEGORY_TOO_LARGE' && same.includes(one)));
      }
      log.warn(`Salon’s ${reading.what}: a list did not come`, { code, op: error.op });
    }

    /** Asks for a list; for `old`, which is among the rows or on its way there, for its new copy. */
    async function ask(part: Part): Promise<void> {
      const { accountId, category } = part.member;
      const how = serverOf(part.server);
      const stop = new AbortController();
      const { signal } = stop;
      asking.set(part, stop);
      if (part !== old) part.s = 'asked';
      how.busy = true;
      const cancels = [
        clock.after(limits.askNextAfterMs, () => {
          how.isLate = true;
          askMore();
          void joinAll();
        }),
        clock.after(limits.overtakeAfterMs, () => {
          how.isSlow = true;
          void joinAll();
        }),
      ];
      const load: LoadOpts = {
        priority: part === parts[0] ? 'user' : 'visible',
        signal,
        answerWithinMs: how.isGone
          ? limits.cacheAnswerMs
          : how.isLast
            ? limits.lastAnswerMs
            : limits.overtakeAfterMs,
      };
      const read = (more: LoadOpts = {}) =>
        lookUp(deps, accountId, 'load-category', signal, (catalogue) =>
          catalogue.items(kind, category.id, { ...load, ...more }),
        );
      await turns.run(accountId, signal, async () => {
        try {
          let kept: { readonly data: Items } = { data: part.items ?? [] };
          if (part !== old) {
            const first = await read();
            if (signal.aborted) return;
            if (first.origin === 'network') how.isSilent = how.isGone = false;
            if (!first.stale || how.isSilent) {
              came(part, first.data);
              return;
            }
            kept = first;
            if (joined.length === 0 && !parts.some(hasCome)) {
              old = part;
              part.items = first.data;
              part.s = 'here';
              void joinAll();
            }
          }
          const fresh = await read({ forceRefresh: true }).catch((caught: unknown) => {
            if (NOBODY.includes(failAs(caught, 'load-category').error.code)) {
              how.isLast = true;
              how.isSilent = true;
            }
            return kept;
          });
          if (signal.aborted) return;
          if (part === old) old = null;
          came(part, fresh.data);
        } catch (caught) {
          if (!signal.aborted) failed(part, failAs(caught, 'load-category').error);
        }
      });
      for (const cancel of cancels) cancel();
      how.busy = false;
      how.isLate = false;
      how.isSlow = false;
      asking.delete(part);
      if (part.s === 'asked') part.s = 'todo';
      goOn();
    }

    /** The next lists, unless those that have come are enough for the bound; `old` in any case. */
    function askMore(): void {
      const mayGoOn =
        !isOver &&
        !isEnough() &&
        // What has come may be enough.
        (ahead === null || (isNear() && !parts.some(({ s }) => s === 'here')));
      const isFree = (part: Part): boolean =>
        (part === old || (part.s === 'todo' && mayGoOn)) &&
        !serverOf(part.server).busy &&
        mayAsk(part);
      const asked = [...servers.values()].filter((how) => how.busy);
      const busy = (): number =>
        [...servers.values()].filter((how) => how.busy && !how.isLate).length;
      const isMore = isMissing || asked.some((how) => how.isLate || how.isLast);
      const atOnce = asked.some((how) => how.isLate)
        ? limits.serversOnceLate
        : ahead === null || isMore
          ? limits.serversAtOnce
          : 1;
      while (busy() < atOnce) {
        const free = parts.filter(isFree);
        const part = free.find(({ server }) => !serverOf(server).isLast) ?? free[0];
        if (part === undefined) break;
        void ask(part);
      }
    }

    /** What has come goes in, and more is asked. */
    function goOn(): void {
      if (current === null) return;
      answerForTwins();
      askMore();
      void joinAll();
      drawSoon();
    }

    // --- The entry as the rail has it -----------------------------------------------------------
    function take(lists: CategoryGroup): void {
      const before = new Map(parts.map((part) => [part.key, part]));
      const members = membersOf(lists);
      const serverBy = new Map(members.map(({ member, server }) => [member, server]));
      parts = planReads(members).flatMap(({ member, twins }) => {
        const same = [member, ...twins].map((one): Part => {
          const server = serverBy.get(one) ?? ('' as SourceKey);
          const partKey = keyOf(one, server);
          const known = before.get(partKey);
          before.delete(partKey);
          return (
            known ?? {
              key: partKey,
              member: one,
              server,
              s: 'todo',
              items: null,
              twinOf: null,
              error: null,
              same: [],
            }
          );
        });
        for (const part of same) part.same = same;
        return same;
      });
      if (rows.isCurrent?.() === false) isOutdated = true;
      if (before.size === 0) return;
      // Those that are left are in the entry no more.
      for (const part of parts) {
        if (part.twinOf === null || parts.includes(part.twinOf)) continue;
        part.items = part.twinOf.items;
        part.twinOf = null;
      }
      for (const gone of before.values()) asking.get(gone)?.abort();
      if ([...joined, ...begun].some((part) => !parts.includes(part))) isOutdated = true;
      if (isOver && isOutdated) {
        isOver = false;
        for (const part of parts) {
          if (part.s !== 'over') continue;
          part.s = 'todo';
          // Whether its neighbour's list is the same is asked anew: the proof may have ended.
          part.twinOf = null;
        }
      }
    }

    /** Those that didn't come are asked for again, and each server has its usual time. */
    function askFailedAgain(): void {
      for (const how of servers.values()) how.isLast = how.isSilent = how.isGone = false;
      for (const part of parts) {
        if (part.s !== 'failed') continue;
        part.s = 'todo';
        part.error = null;
      }
    }

    function follow(): void {
      stops = [
        playback.subscribe(() => {
          for (const [part, stop] of asking) if (!mayAsk(part)) stop.abort();
          goOn();
        }),
        languages.onChanged(() => {
          if (!mayShow()) draw();
        }),
      ];
      gone = [...joined, ...begun].filter((part) => !parts.includes(part));
    }

    function close(): void {
      current = null;
      for (const stop of stops) stop();
      stops = [];
      for (const stop of asking.values()) stop.abort();
      stopDrawing?.();
      stopDrawing = null;
    }

    return {
      key,
      startedAt,
      isOld: () => old !== null && current === null,
      open(lists) {
        const visit = {};
        const isAgain = current !== null;
        current = visit;
        held = 0;
        take(lists);
        if (rows.isAsRead?.(isOnly) === false) isOutdated = true;
        if (!isAgain) {
          askFailedAgain();
          follow();
        }
        // At once: the state is still the one that was left, and the rows may be others since.
        draw();
        goOn();
        const whileOpen =
          <A extends readonly unknown[]>(act: (...args: A) => void) =>
          (...args: A): void => {
            if (current === visit) act(...args);
          };
        return {
          state,
          update: whileOpen((next: CategoryGroup) => {
            take(next);
            goOn();
          }),
          hold: whileOpen((count: number) => {
            const { rest } = readingNow();
            held = count;
            // At each step of the focus: only when it changes what is asked.
            if (readingNow().rest !== rest) goOn();
          }),
          retry: whileOpen(() => {
            askFailedAgain();
            goOn();
          }),
          close: whileOpen(close),
        };
      },
      drop() {
        close();
        parts = [];
        joined = [];
        rows = reading.createShelf();
        shown = [];
      },
    };
  }

  /** The last one that was opened. */
  let kept: Entry<Row> | null = null;

  /** It isn't too old, and its accounts are those of then. */
  const isGood = (
    { key, startedAt, isOld }: Entry<Row>,
    { key: next, members }: CategoryGroup,
  ): boolean =>
    key === next &&
    !isOld() &&
    clock.monotonic() - startedAt < limits.keptForMs &&
    !members.some(({ accountId }) => deps.replacedSince(accountId, startedAt));

  return {
    open(lists) {
      if (kept === null || !isGood(kept, lists)) {
        kept?.drop();
        kept = createEntry(lists.key);
      }
      return kept.open(lists);
    },
    forget() {
      kept?.drop();
      kept = null;
    },
  };
}
