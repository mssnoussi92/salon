// Movies and Series across the accounts (S11 under All accounts; US-69, US-71; ADR-0020 §11 to §13; 05
// §4.7): one rail over the taking-part accounts, and in an entry one card for each film or series,
// whichever accounts have it. Framework-free, over GroupedTitles (CORE-19f) and TitleCards (CORE-20,
// core/app/sources/cards/DESIGN.md). The rail is grouped Live TV's (../live/grouped-rail.ts: its parts,
// its notes, Hide this category); the grid is the one-account screen's (./browse-grid.ts).
// - An entry's cards come account by account, the account in use's first; nothing that is on screen moves
//   (`hold`, `settle`). One category at a time (AGENTS.md rule 5): the core reads one list after another,
//   within the device's bound, and another entry lets the one before go.
// - An account that couldn't join (too many films, a list too large, or that failed) is one press away,
//   in From (US-71 AC11): its own grid takes the place of the cards. Without one there is no From.
//   So is one still awaited after ten seconds, and the foot names it: a server may take the call and
//   never answer (`late`).
// - The route names the entry's first member, or the account whose own grid is shown (`?acc=`). Back
//   finds the entry as it was left: the core keeps the last one.
// - The first entry shown: what Back brings back, else the entry that holds the route's category,
//   else where the section was left in the session, else the first (Favourites when there are some).
// - Favourites: each title once, by the libraries read by title (AC7); one saved before clean titles is
//   cleaned for the screen (US-29b).
// - A card opens one of its copies, in its account's page (`TogetherLists.copyOf`, AC5), over the grid's
//   cards: the next film is the next card (US-70 AC2). Its tick and its bar are its newest record's.
// - The card opened is noted (`CardMemory`): the page has one star and one minute for the title, and a
//   film left keeps its minute in each account that has it (AC8, AC9).
import {
  zapEntryOf,
  type AccountItem,
  type CategoryGroup,
  type CategoryGroupMember,
  type TitleCard,
} from '@salon/core/app';
import {
  appError,
  itemKeyOf,
  parseAccountId,
  type Favourite,
  type ItemKey,
  type ItemSummary,
  type LangTag,
  type Progress,
} from '@salon/core/domain';
import { derived, writable, type Unsubscribe } from '@salon/core/ports';
import { ACCOUNT_PARAM, accountPath } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, TogetherLists } from '../../shell/types.ts';
import { summaryOf } from '../home/rows.ts';
import { createGroupedRail, type AskedEntry, type RailEntry } from '../live/grouped-rail.ts';
import { FAVOURITES_ID, isFavourites, zapListIdOf } from '../live/lists.ts';
import { createSelectOnFocus, openLanguages } from '../live/live-view.ts';
import { createPosterGrid, isSaved, openPoster, type Saved } from './browse-grid.ts';
import type {
  AcrossTitles,
  BrowseModel,
  SourceChoice,
  SourceShown,
  TitleNote,
} from './browse-view.ts';
import { cardChips, itemTags, listChips, NO_CHIPS, tagIndexOf } from './chips.ts';
import type { BrowseSection, BrowseShared, FilmList } from './types.ts';

/** An entry as it is open. `member`: the account whose own grid is shown; null: the cards, or Favourites. */
interface OpenEntry extends RailEntry {
  readonly member: CategoryGroupMember | null;
}

/** An account's category, by its ID. */
type MemberRef = NonNullable<NonNullable<BrowseShared['visits']['movie']>['source']>;

/** What Back gives back: the entry, and the account whose own grid it showed. */
interface GroupedSaved extends Saved {
  readonly source: MemberRef | null;
}

const NO_CARDS: readonly TitleCard[] = [];

/**
 * How far from the film that is opened the player's Next and Previous film know the copy to play
 * (US-71 AC5): choosing one reads the names of a card's copies. Further, it is the one the card shows.
 */
const NEIGHBOURS = 50;

/** An account still awaited after this is named at the foot, and From has it (05 §4.7). */
const LATE_MS = 10_000;

const NOBODY: readonly AccountItem['accountId'][] = [];

const refOf = ({ accountId, category }: CategoryGroupMember): MemberRef => ({
  accountId,
  categoryId: category.id,
});

const same = (a: CategoryGroupMember, b: CategoryGroupMember): boolean =>
  a.accountId === b.accountId && a.category.id === b.category.id;

/** The entry's visible member that is that category; undefined once it is hidden, or gone. */
const memberIn = (group: CategoryGroup, { accountId, categoryId }: MemberRef) =>
  group.members.find(
    (each) => each.visible && each.accountId === accountId && each.category.id === categoryId,
  );

const visibleIn = ({ members }: CategoryGroup) => members.filter(({ visible }) => visible);

/** A title's stars as a card: the first one was added first. Null when its records are damaged. */
function favouriteCard(records: readonly (Favourite & Pick<AccountItem, 'accountId'>)[]) {
  const sources = records.flatMap((record): AccountItem[] => {
    const item = summaryOf(record);
    if (item === null) return [];
    const { accountId, libraryKey, itemKey, snapshot } = record;
    return [{ accountId, libraryKey, item, itemKey, langHint: snapshot.langTags ?? [] }];
  });
  const [first, ...others] = sources;
  return first === undefined ? null : { key: first.itemKey, sources: [first, ...others] as const };
}

export function createGroupedModel(
  ctx: AppContext,
  shared: BrowseShared,
  section: BrowseSection,
  { library, titles: ofKind, titleCards, cards: byTitle, cardMemory, copyOf }: TogetherLists,
  params: RouteParams,
): BrowseModel {
  const { kind } = section;
  const titles = ofKind[kind];
  const inUse = () => shared.session.active.get()?.id;

  // Where this section was left in the session, when it showed the accounts together then too.
  const visit = shared.visits[kind]?.accountId === 'all' ? shared.visits[kind] : undefined;
  if (visit === undefined) delete shared.visits[kind];

  const favourites = writable(NO_CARDS);
  /** By the item that a favourite's card shows. */
  let favouriteBy: ReadonlyMap<ItemSummary, TitleCard> = new Map();

  /** The account whose own grid Back, or the last visit, comes back to, until the first entry opens. */
  let backTo: MemberRef | null = visit?.source ?? null;
  /** The accounts that weren't with the others in an entry, when one of them was opened by itself. */
  let aside: { readonly entry: string; readonly members: readonly CategoryGroupMember[] } | null =
    null;
  const selected = writable<OpenEntry | null>(null);
  const grid = createPosterGrid<OpenEntry>({
    ctx,
    shared,
    section,
    selected,
    // An account numbers its own categories. The entry's key is the same whoever answers later.
    listOf: ({ id, group, member }) =>
      group === null
        ? FAVOURITES_ID
        : member === null
          ? `all ${id}`
          : `${member.accountId} ${member.category.id}`,
    keyOf,
    places: {
      of: (item) => copiesOf(item)[0]?.itemKey ?? item.id,
      is: (item, place) => copiesOf(item).some(({ itemKey }) => itemKey === place),
    },
    place: visit?.place ?? null,
  });
  const { list } = grid;
  const stops: Unsubscribe[] = [];
  const entries = createGroupedRail<TitleCard>({
    ctx,
    lists: {
      rail: (o) => titles.rail(o),
      hide: (group) => titles.hide(group),
      favourites: readFavourites,
    },
    first: () => shared.takingPart?.get()[0] ?? inUse() ?? null,
    open: () => selected.get(),
    asked: askedFirst(),
    // An emptied Favourites stays while it is open ("No favourite films yet", 05 §4.15.2).
    favouritesStay: (asked) => asked || isFavourites(selected.get()),
    onFavourites(saved) {
      favouriteBy = new Map(saved.map((card) => [card.sources[0].item, card]));
      favourites.set(saved);
      if (isFavourites(selected.get())) giveFavourites();
    },
    onEntries: follow,
  });
  const { rail } = entries;
  const awaiting = derived(
    [entries.partial, grid.cards],
    ([partial, state]) => partial || (state?.s === 'ready' && state.coming.length > 0),
  );
  /** What is awaited has been for long. It counts again for another entry, and after a Try again. */
  const long = writable(false);
  let counting: Unsubscribe | undefined;
  const count = derived([awaiting, selected], ([waits, entry]) => (waits ? entry?.id : undefined));

  /** The accounts still awaited after that time: their films of the entry, or their categories. */
  const late = derived(
    [long, entries.partial, entries.notes, rail, grid.cards],
    ([isLong, partial, notes, of, state]) => {
      if (!isLong) return NOBODY;
      const ids = new Set(state?.s === 'ready' ? state.coming : NOBODY);
      if (partial && of.s === 'ready') {
        const answered = new Set([
          ...of.shown.flatMap(({ group }) => group?.members ?? []).map((one) => one.accountId),
          ...notes.map((note) => note.accountId),
        ]);
        for (const id of shared.takingPart?.get() ?? []) if (!answered.has(id)) ids.add(id);
      }
      return [...ids];
    },
  );
  /** The members of the entry that aren't with the others: they couldn't join, or are late. */
  function asideNow(group: CategoryGroup): readonly CategoryGroupMember[] {
    const state = grid.cards.get();
    if (state?.s !== 'ready') return [];
    const slow = late.get().filter((id) => state.coming.includes(id));
    const awaited = visibleIn(group).filter(({ accountId }) => slow.includes(accountId));
    return [...state.apart.map((one) => one.member), ...awaited];
  }

  const pause = createSelectOnFocus(ctx.clock, () => selected.get()?.id, select);

  function askedFirst(): AskedEntry | null {
    const categoryId = params['catId'];
    // `acc`: absent, the account in use (ADR-0020 §12.2).
    const named = params[ACCOUNT_PARAM];
    const accountId = named === undefined ? (inUse() ?? null) : parseAccountId(named);
    if (categoryId !== undefined && accountId !== null) return { accountId, categoryId };
    return visit === undefined
      ? null
      : { key: visit.categoryId, accountId: visit.source?.accountId };
  }

  /** The libraries' stars by title, once they are read: the rail waits for them the first time. */
  function readFavourites(): Promise<readonly TitleCard[]> {
    const read = () => byTitle.favourites[kind].get().flatMap((one) => favouriteCard(one) ?? []);
    if (byTitle.state.get().loaded) return Promise.resolve(read());
    return new Promise((resolve) => {
      const stop = byTitle.state.subscribe(({ loaded }) => {
        if (!loaded) return;
        stop();
        resolve(read());
      });
      stops.push(stop);
    });
  }

  const giveFavourites = (): void =>
    grid.give(favourites.get().map(({ sources: [{ item }] }) => item));

  /** The card that shows an item; undefined in an account's own grid. */
  function cardOf(item: ItemSummary): TitleCard | undefined {
    const entry = selected.get();
    if (entry === null || entry.member !== null) return undefined;
    return entry.group === null ? favouriteBy.get(item) : grid.cardOf(item);
  }

  /** The copies of what a poster shows: its card's, or the one of the account whose grid it is. */
  function copiesOf(item: ItemSummary): readonly AccountItem[] {
    const member = selected.get()?.member ?? null;
    if (member === null) return cardOf(item)?.sources ?? [];
    const { accountId, libraryKey, category } = member;
    const itemKey = itemKeyOf(libraryKey, item.kind, item.id);
    return [{ accountId, libraryKey, item, itemKey, langHint: category.langTags }];
  }

  /** An item's key in its list. */
  function keyOf(item: ItemSummary): string {
    return cardOf(item)?.key ?? item.id;
  }

  /** What is open now, in the address bar too. */
  function shows(entry: OpenEntry): void {
    selected.set(entry);
    const member = entry.member ?? (entry.group === null ? undefined : visibleIn(entry.group)[0]);
    ctx.navigation.locate(
      member === undefined
        ? section.path
        : accountPath(
            `${section.path}/c/${encodeURIComponent(member.category.id)}`,
            member.accountId,
            inUse(),
          ),
    );
  }

  const load = (member: CategoryGroupMember, quiet: boolean): void =>
    grid.load((signal) => titles.items(member, { priority: 'user', signal }), quiet);

  /** The entry's cards. `again`: it is on screen, and its accounts may have changed. */
  function join(group: CategoryGroup, again: boolean): void {
    grid.follow((order) => titleCards.open(kind, group, order, entries.partial.get()), again);
  }

  /** Opens an entry: Favourites at once, else its cards, or the own grid of one of its accounts. */
  function open(entry: RailEntry, member: CategoryGroupMember | null = null): void {
    pause.cancel();
    shows({ ...entry, member });
    if (entry.group === null) {
      giveFavourites();
      return;
    }
    if (member === null) join(entry.group, false);
    else load(member, false);
    entries.leftFavourites();
  }

  /** The rail's entries changed: the entry to have open, and what it shows when that changed. */
  function follow(keep: RailEntry | null, { reread }: { reread: boolean }): void {
    const current = selected.get();
    if (keep === null) {
      selected.set(null);
      grid.clear();
      ctx.navigation.locate(null);
      return;
    }
    const { group } = keep;
    if (keep.id !== current?.id) {
      const back = group === null || backTo === null ? undefined : memberIn(group, backTo);
      backTo = null;
      open(keep, back);
      return;
    }
    // Favourites' cards follow the favourites themselves (`onFavourites`).
    if (group === null) return;
    const now = list.get().s;
    if (current.member === null) {
      shows({ ...keep, member: null });
      // Those that joined come after what is shown; one that was stopped stays so.
      if (now !== 'cancelled') join(group, true);
      return;
    }
    const member = memberIn(group, refOf(current.member));
    if (member === undefined) {
      open(keep);
      return;
    }
    shows({ ...keep, member });
    // One being read is judged by the choices of now as it comes; one that was stopped stays so.
    if (reread && now === 'ready') load(member, true);
    if (reread && now === 'failed') load(member, false);
  }

  function select(entryId: string): void {
    pause.cancel();
    const entry = entries.find(entryId);
    if (entry === undefined) return;
    const current = selected.get();
    if (entry.id !== current?.id) {
      open(entry);
      return;
    }
    // OK on the entry that failed, or was stopped, is a Try again.
    const now = list.get().s;
    if (now === 'failed' || now === 'cancelled') retry();
  }

  function retry(): void {
    if (rail.get().s === 'failed') {
      entries.load(false);
      return;
    }
    const current = selected.get();
    if (current !== null) {
      if (grid.cards.get() === null) open(current, current.member);
      else grid.retry();
    }
    entries.askMissing();
  }

  /** What From offers: the accounts together, then each one that isn't with them (AC11). */
  function choicesOf(
    group: CategoryGroup,
    apart: readonly CategoryGroupMember[],
    coming: readonly AccountItem['accountId'][],
    shown: CategoryGroupMember | null,
  ): readonly SourceChoice[] {
    const rows = titles.sources(group);
    const isApart = (each: CategoryGroupMember): boolean => apart.some((one) => same(one, each));
    const joined = rows.filter(
      ({ member }) => !isApart(member) && !coming.includes(member.accountId),
    );
    const alone = rows
      .filter(({ member }) => isApart(member))
      .map(({ member, nickname, category }): SourceChoice => ({
        nicknames: [nickname],
        together: false,
        category,
        member,
        shown: shown !== null && same(member, shown),
      }));
    if (joined.length === 0) return alone;
    const nicknames = [...new Set(joined.map(({ nickname }) => nickname))];
    return [{ nicknames, together: true, member: null, shown: shown === null }, ...alone];
  }

  const across: AcrossTitles = {
    source: derived([selected, grid.cards, late], ([entry, state]): SourceShown | null => {
      if (entry === null || entry.group === null) return null;
      const { group, member, id } = entry;
      if (member === null && state?.s === 'failed') {
        const { accountId } = state;
        const failed = titles.sources(group).find((each) => each.member.accountId === accountId);
        if (failed === undefined) return null;
        const nicknames = [failed.nickname];
        return { nicknames, together: false, other: accountId !== inUse(), choices: [] };
      }
      const apart =
        member !== null ? (aside?.entry === id ? aside.members : [member]) : asideNow(group);
      if (apart.length === 0) return null;
      const coming = state?.s === 'ready' ? state.coming : [];
      const choices = choicesOf(group, apart, coming, member);
      const shown = choices.find((each) => each.shown);
      if (shown === undefined) return null;
      return {
        ...shown,
        other: member !== null && member.accountId !== inUse(),
        choices: choices.length > 1 ? choices : [],
      };
    }),
    notes: derived([entries.notes, grid.cards], ([rest, state]): readonly TitleNote[] => {
      if (state?.s !== 'ready' || state.apart.length === 0) return rest;
      const notes = new Map<string, TitleNote>(rest.map((note) => [note.accountId, note]));
      for (const { member, why, error } of state.apart) {
        const { accountId } = member;
        notes.set(accountId, {
          accountId,
          error: error ?? appError('CATEGORY_TOO_LARGE', 'load-category'),
          ...(why === 'too-many' ? { tooMany: true } : {}),
        });
      }
      return [...notes.values()];
    }),
    awaiting,
    late,
    failing: derived([rail, list, selected, grid.cards], ([of, on, entry, state]) => {
      if (of.s === 'failed') return entries.failing();
      if (on.s !== 'failed') return null;
      return entry?.member?.accountId ?? (state?.s === 'failed' ? state.accountId : null);
    }),
    show({ member }: SourceChoice) {
      const current = selected.get();
      if (current === null || current.group === null) return;
      const now = list.get().s;
      const stays = now !== 'failed' && now !== 'cancelled';
      if (member === null) {
        if (current.member === null && stays) return;
        open(current);
        // Those that failed are asked again: that is what one comes back for.
        grid.retry();
        return;
      }
      if (current.member !== null && same(current.member, member) && stays) return;
      if (grid.cards.get()?.s === 'ready') {
        aside = { entry: current.id, members: asideNow(current.group) };
      }
      open(current, member);
    },
  };

  // The rail too: the categories of an account that answers later name its films' languages.
  const chips = derived([selected, favourites, rail, grid.cards], ([entry]) => {
    if (entry === null) return NO_CHIPS;
    const { group, member } = entry;
    const indexes = new Map<string, ReturnType<typeof tagIndexOf>>();
    const tagsIn = (accountId: AccountItem['accountId']) => {
      const index = indexes.get(accountId) ?? tagIndexOf(titles.categories(accountId));
      indexes.set(accountId, index);
      return index;
    };
    if (member !== null) return listChips(tagsIn(member.accountId), member.category.langTags);
    const ofCategories = ({ accountId, item }: AccountItem): readonly LangTag[] =>
      itemTags(tagsIn(accountId), item.categoryIds);
    if (group === null) {
      return cardChips(cardOf, (copy) =>
        copy.langHint.length > 0 ? copy.langHint : ofCategories(copy),
      );
    }
    const [first, ...others] = visibleIn(group).map(({ category }) => category.langTags);
    const shared = (first ?? []).filter((tag) => others.every((tags) => tags.includes(tag)));
    return cardChips(cardOf, (copy) => [...copy.langHint, ...ofCategories(copy)], shared);
  });

  /** The newest record of a title, of any of its copies (AC4). */
  function newestOf(item: ItemSummary): Progress | undefined {
    let newest: Progress | undefined;
    for (const { itemKey } of copiesOf(item)) {
      const record = library.progressOf(itemKey);
      if (record !== undefined && record.updatedAt > (newest?.updatedAt ?? -1)) newest = record;
    }
    return newest;
  }
  const badgeKey = (item: ItemSummary): ItemKey | null =>
    newestOf(item)?.itemKey ?? copiesOf(item)[0]?.itemKey ?? null;

  /** The cards as they stand, for Previous film and Next film (US-70 AC2), `copy` being opened. */
  function filmsAt(item: ItemSummary, copy: AccountItem, entryId: string): FilmList {
    const shown = grid.items.get();
    const index = shown.indexOf(item);
    const entries = shown.flatMap((one, at) => {
      const card = cardOf(one);
      if (card === undefined) return [];
      const chosen = card.sources.length > 1 && Math.abs(at - index) <= NEIGHBOURS;
      return [zapEntryOf(at === index ? copy : chosen ? copyOf(card) : card.sources[0])];
    });
    return { listId: zapListIdOf(`all ${entryId}`), entries, index };
  }

  stops.push(
    count.subscribe((entryId) => {
      counting?.();
      counting = undefined;
      long.set(false);
      if (entryId !== undefined) counting = ctx.clock.after(LATE_MS, () => long.set(true));
    }),
    () => counting?.(),
    byTitle.favourites[kind].subscribe(() => entries.loadFavourites()),
    titles.onChanged((change) => {
      if (change.what === 'rail') entries.load(true);
      // The cards follow their own lists; Favourites, the libraries.
      const member = selected.get()?.member ?? null;
      if (change.what !== 'items' || member === null || list.get().s !== 'ready') return;
      if (change.accountId === member.accountId && change.categoryId === member.category.id) {
        load(member, true);
      }
    }),
  );
  entries.load(false);
  entries.loadFavourites();

  return {
    section,
    rail,
    selected,
    list,
    items: grid.items,
    order: grid.order,
    gridId: grid.gridId,
    badges: library.badges,
    chips,
    start: params['catId'] !== undefined || visit !== undefined ? 'grid' : 'rail',
    across,
    keyOf,

    select,
    focusCategory: pause.focus,
    chooseOrder: grid.chooseOrder,

    retry,

    cancel: grid.cancel,

    open(item) {
      const entry = selected.get();
      const card = cardOf(item);
      const copy = card === undefined ? copiesOf(item)[0] : copyOf(card);
      if (entry === null || copy === undefined) return;
      if (card !== undefined) cardMemory.note(card);
      const { accountId, libraryKey } = copy;
      const { member, group } = entry;
      openPoster(ctx, shared, copy.item, {
        account: { id: accountId, libraryKey },
        ...(accountId === inUse() ? {} : { page: accountId }),
        // None for Favourites: a film's own category (US-70 AC2).
        ...(kind === 'series' || group === null
          ? {}
          : {
              list:
                member === null
                  ? filmsAt(item, copy, entry.id)
                  : grid.filmsAt(item, libraryKey, member.category),
            }),
      });
    },

    badgeKey,
    progressOf: newestOf,

    remember: grid.remember,
    entryIndex: grid.entryIndex,
    landing: grid.landing,
    hold: grid.hold,
    settle: grid.settle,

    back() {
      ctx.navigation.back();
    },

    canHide: (entry) => entry !== null && !isFavourites(entry),

    hide({ id }) {
      const state = rail.get();
      const entry = state.s === 'ready' ? state.shown.find((each) => each.id === id) : undefined;
      if (entry !== undefined) entries.hide(entry);
    },

    openLanguages: () => openLanguages(ctx),

    snapshot(): GroupedSaved {
      const current = selected.get();
      return {
        ...grid.saved(current?.id ?? entries.askedKey()),
        source: current === null ? backTo : current.member && refOf(current.member),
      };
    },

    restore(saved) {
      if (!isSaved(saved)) return;
      // One account's screen saved no source: its category is no entry's key.
      backTo = (saved as Partial<GroupedSaved>).source ?? null;
      if (saved.categoryId !== null) {
        entries.ask({ key: saved.categoryId, accountId: backTo?.accountId });
      }
      grid.restore(saved);
    },

    dispose() {
      for (const stop of stops.splice(0)) stop();
      pause.cancel();
      entries.dispose();
      grid.dispose();
      const current = selected.get();
      if (current === null) return;
      shared.visits[kind] = {
        accountId: 'all',
        categoryId: current.id,
        place: grid.place(),
        source: current.member === null ? undefined : refOf(current.member),
      };
    },
  };
}
