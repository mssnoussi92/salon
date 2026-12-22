// Movies and Series across the accounts (S11 under All accounts; US-69; ADR-0020 §11, §12.2; 05
// §4.7): one rail over the taking-part accounts, one account's grid at a time. Framework-free, over
// GroupedTitles (CORE-19f). The rail is grouped Live TV's (../live/grouped-rail.ts: its parts, its
// notes, Hide this category); the grid is the one-account screen's (./browse-grid.ts).
// - The member shown: the source chosen in the entry, else the account in use's, else the first
//   account that has it. GroupedTitles keeps the choice, by entry, until the view leaves All accounts.
//   The one on screen stays when an account answers later (the account in use's too): the list
//   doesn't change under the eyes, and that is no choice. One that failed gives way to it.
// - One category of one account at a time (AGENTS.md rule 5): another source, or another entry, drops
//   the list on screen and aborts its call before the next.
// - The route names the member shown (`/movies/c/:catId?acc=`), so a reload comes back to it; Back
//   does from the snapshot, which names the member too. Both wait for that account's answer (a
//   second at most, ../live/parts.ts).
// - The first entry shown: what Back brings back, else the entry that holds the route's category,
//   else where the section was left in the session, else the first (Favourites when there are some).
// - Favourites: every taking-part account's, not merged (§11.1), each card its own account's; one
//   saved before clean titles is cleaned for the screen (US-29b).
// - A card opens its account's page (§11.3), over the grid's films: the next film stays in that
//   account's category (US-70 AC2, OD-17). Ticks and bars come from that account's library.
import type {
  AccountItem,
  CategoryGroup,
  CategoryGroupMember,
  CategorySource,
} from '@salon/core/app';
import {
  itemKeyOf,
  parseAccountId,
  type AccountId,
  type ItemKey,
  type ItemSummary,
} from '@salon/core/domain';
import { derived, writable, type Unsubscribe } from '@salon/core/ports';
import { ACCOUNT_PARAM, accountPath } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, TogetherLists } from '../../shell/types.ts';
import { createGroupedRail, type AskedEntry, type RailEntry } from '../live/grouped-rail.ts';
import { FAVOURITES_ID, isFavourites } from '../live/lists.ts';
import { createSelectOnFocus, openLanguages } from '../live/live-view.ts';
import { createPosterGrid, isSaved, openPoster, type Saved } from './browse-grid.ts';
import type { AcrossTitles, BrowseModel, SourceShown } from './browse-view.ts';
import { favouriteChips, listChips, NO_CHIPS, tagIndexOf } from './chips.ts';
import { cleanSaved } from './raw-name.ts';
import type { BrowseSection, BrowseShared } from './types.ts';

/** An entry as it is open: with the member whose category the grid shows; null in Favourites. */
interface OpenEntry extends RailEntry {
  readonly member: CategoryGroupMember | null;
}

/** An account's category, by its ID. */
interface MemberRef {
  readonly accountId: AccountId;
  readonly categoryId: string;
}

/** What Back gives back: the entry, and whose category it showed. */
interface GroupedSaved extends Saved {
  readonly source: MemberRef | null;
}

const NO_FAVOURITES: readonly AccountItem[] = [];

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

export function createGroupedModel(
  ctx: AppContext,
  shared: BrowseShared,
  section: BrowseSection,
  { library, titles: ofKind }: TogetherLists,
  params: RouteParams,
): BrowseModel {
  const { kind } = section;
  const titles = ofKind[kind];
  const inUse = () => shared.session.active.get()?.id;

  // Where this section was left in the session, when it showed the accounts together then too.
  const visit = shared.visits[kind]?.accountId === 'all' ? shared.visits[kind] : undefined;
  if (visit === undefined) delete shared.visits[kind];

  /** The favourites of every taking-part library, as last read, and the account of each item. */
  const favourites = writable(NO_FAVOURITES);
  let accountOf: ReadonlyMap<ItemSummary, AccountItem> = new Map();

  /** The member Back comes back to, until the first entry opens. */
  let backTo: MemberRef | null = null;
  const selected = writable<OpenEntry | null>(null);
  const grid = createPosterGrid<OpenEntry>({
    ctx,
    shared,
    section,
    selected,
    // An account numbers its own categories, so a list is one account's.
    listOf: ({ member }) =>
      member === null ? FAVOURITES_ID : `${member.accountId} ${member.category.id}`,
    keyOf,
    place: visit?.place ?? null,
  });
  const { list } = grid;
  const entries = createGroupedRail<AccountItem>({
    ctx,
    lists: titles,
    first: () => shared.takingPart?.get()[0] ?? inUse() ?? null,
    open: () => selected.get(),
    asked: askedFirst(),
    // An emptied Favourites stays while it is open ("No favourite films yet", 05 §4.15.2).
    favouritesStay: (asked) => asked || isFavourites(selected.get()),
    onFavourites(saved) {
      // Cleaned as they are drawn, never in the library, as `summaryOf` does with one account's.
      const latest = saved.map((each) => ({ ...each, item: cleanSaved(each.item) }));
      accountOf = new Map(latest.map((each) => [each.item, each]));
      favourites.set(latest);
      if (isFavourites(selected.get())) grid.give(latest.map(({ item }) => item));
    },
    onEntries: follow,
  });
  const { rail } = entries;
  const pause = createSelectOnFocus(ctx.clock, () => selected.get()?.id, select);

  function askedFirst(): AskedEntry | null {
    const categoryId = params['catId'];
    // `acc`: absent, the account in use (ADR-0020 §12.2).
    const named = params[ACCOUNT_PARAM];
    const accountId = named === undefined ? (inUse() ?? null) : parseAccountId(named);
    if (categoryId !== undefined && accountId !== null) return { accountId, categoryId };
    return visit === undefined ? null : { key: visit.categoryId, accountId: visit.source };
  }

  /** An item's key in its list: two servers can number two favourites the same. */
  function keyOf(item: ItemSummary): string {
    return accountOf.get(item)?.itemKey ?? item.id;
  }

  /** What is open now, in the address bar too. */
  function shows(entry: OpenEntry): void {
    selected.set(entry);
    const { member } = entry;
    ctx.navigation.locate(
      member === null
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

  /** Opens an entry: Favourites at once, else one member's list, the one the entry shows. */
  function open(
    entry: RailEntry,
    member = entry.group === null ? null : titles.shown(entry.group),
  ): void {
    pause.cancel();
    shows({ ...entry, member });
    if (member === null) {
      grid.give(favourites.get().map(({ item }) => item));
      return;
    }
    load(member, false);
    entries.leftFavourites();
  }

  /** The rail's entries changed: the entry to have open, and what it shows when that changed. */
  function follow(
    keep: RailEntry | null,
    { asked, reread }: { asked: AskedEntry | null; reread: boolean },
  ): void {
    const current = selected.get();
    if (keep === null) {
      selected.set(null);
      grid.clear();
      ctx.navigation.locate(null);
      return;
    }
    const { group } = keep;
    // The route's own category, whichever member the entry would show.
    if (group !== null && asked !== null && 'categoryId' in asked) {
      titles.choose(group, asked.accountId, asked.categoryId);
    }
    if (keep.id !== current?.id) {
      const back = group === null || backTo === null ? undefined : memberIn(group, backTo);
      backTo = null;
      open(keep, back);
      return;
    }
    // Favourites' cards follow the favourites themselves (`onFavourites`).
    if (group === null || current.member === null) return;
    const now = list.get().s;
    const member = memberIn(group, refOf(current.member));
    if (member === undefined || (now === 'failed' && !same(titles.shown(group), member))) {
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
    if (current !== null) open(current, current.member);
    entries.askMissing();
  }

  const across: AcrossTitles = {
    source: derived([selected, list], ([entry, { s }]): SourceShown | null => {
      if (entry === null || entry.group === null || entry.member === null) return null;
      const { member } = entry;
      // `shown`: the one on screen, which can be another than the entry would open on now (the
      // account in use that answered later).
      const sources = titles
        .sources(entry.group)
        .map((each) => ({ ...each, shown: same(each.member, member) }));
      const shown = sources.find((each) => each.shown);
      if (shown === undefined) return null;
      const other = member.accountId !== inUse();
      return {
        nickname: shown.nickname,
        ...(shown.category === undefined ? {} : { category: shown.category }),
        other,
        named: sources.length > 1 || other || s === 'failed',
        choices: sources.length > 1 ? sources : [],
      };
    }),
    notes: entries.notes,
    awaiting: entries.partial,
    failing: derived([rail, list, selected], ([of, on, entry]) => {
      if (of.s === 'failed') return entries.failing();
      return on.s === 'failed' ? (entry?.member?.accountId ?? null) : null;
    }),
    show({ member }: CategorySource) {
      const current = selected.get();
      if (current === null || current.group === null || current.member === null) return;
      const now = list.get().s;
      if (same(current.member, member) && now !== 'failed' && now !== 'cancelled') return;
      open(current, titles.choose(current.group, member.accountId, member.category.id));
    },
  };

  // The rail too: the categories of an account that answers later name its favourites' languages.
  const chips = derived([selected, favourites, rail], ([entry]) => {
    if (entry === null) return NO_CHIPS;
    const { member } = entry;
    const tagsOf = (accountId: AccountItem['accountId']) =>
      tagIndexOf(titles.categories(accountId));
    return member === null
      ? favouriteChips(accountOf, tagsOf)
      : listChips(tagsOf(member.accountId), member.category.langTags);
  });

  /** An item's account and library: its own in Favourites, else the member's. */
  function ownerOf(
    item: ItemSummary,
  ): Pick<CategoryGroupMember, 'accountId' | 'libraryKey'> | null {
    return selected.get()?.member ?? accountOf.get(item) ?? null;
  }
  function badgeKey(item: ItemSummary): ItemKey | null {
    const owner = ownerOf(item);
    return owner === null ? null : itemKeyOf(owner.libraryKey, item.kind, item.id);
  }

  const stops: Unsubscribe[] = [
    titles.onChanged((change) => {
      if (change.what === 'rail') entries.load(true);
      // The rail's change may be a library's choices, or the accounts taking part: Favourites too.
      if (change.what !== 'items') {
        entries.loadFavourites();
        return;
      }
      const member = selected.get()?.member ?? null;
      if (member === null || list.get().s !== 'ready') return;
      if (change.accountId === member.accountId && change.categoryId === member.category.id) {
        load(member, true);
      }
    }),
  ];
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
      const owner = ownerOf(item);
      const member = selected.get()?.member ?? null;
      openPoster(ctx, shared, item, {
        account: owner === null ? null : { id: owner.accountId, libraryKey: owner.libraryKey },
        ...(owner === null || owner.accountId === inUse() ? {} : { page: owner.accountId }),
        // None for Favourites: a film's own category (US-70 AC2).
        ...(kind === 'movie' && member !== null
          ? { list: grid.filmsAt(item, member.libraryKey, member.category) }
          : {}),
      });
    },

    badgeKey,

    progressOf(item) {
      const key = badgeKey(item);
      return key === null ? undefined : library.progressOf(key);
    },

    remember: grid.remember,
    entryIndex: grid.entryIndex,
    landing: grid.landing,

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
        // The source chosen in it, not one that is on screen while another answers.
        source: current.group === null ? undefined : titles.shown(current.group).accountId,
      };
    },
  };
}
