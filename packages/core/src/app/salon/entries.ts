// The entries of Salon's own list (US-72; ADR-0024 §1 to §4): which of them there are, and which lists of
// every account are in each. Pure: ./rails.ts gives it what the accounts have answered.
//
// - One rule holds everything: a list that its library shows is in one entry at least, and one that it
//   hides is in none. What shows is `isCategoryVisible`'s answer, asked where every rail asks it
//   (../sources/account-categories.ts), and nothing here asks again.
// - What a name says comes with the list (`Category.about`, read in the data worker). A list that nobody
//   has read yet is in "Others" of the languages that its tags say: it is never left out.
// - An adult list is known by the rule of every list (`isAdult`: the provider's mark, or the name), and
//   not by the theme that a word gave. It is in `‹kind›/all/adult` alone.
// - Within an entry the accounts come as they are given, the account in use first, and each one's lists in
//   its provider's order; the lists that a signal placed come after the others.
import {
  COUNTRY_IDS,
  DEFAULT_SALON_CHOICES,
  FILM_YEARS,
  FOLDS_FIRST,
  MAX_ENTRIES_PER_LANGUAGE,
  NO_VOICE,
  placeByLetters,
  placeOf,
  PLATFORM_IDS,
  SALON_GROUPS,
  salonCategory,
  salonCategoryOf,
  SIGNAL_RULES,
  THEMES_OF,
  withVoice,
  type AccountId,
  type CatalogueKind,
  type Category,
  type ContentLanguageSelection,
  type FilmYear,
  type SalonCategory,
  type SalonCategoryId,
  type SalonChoices,
  type SalonGroup,
  type SignalRules,
  type ThemeId,
  type TrackLang,
  type Voices,
} from '../../domain/index.ts';
import { groupCategories, memberOf, type AccountCategories } from '../sources/grouping.ts';
import { isAdult } from '../sources/shown.ts';
import type { CategoryGroup, CategoryGroupMember } from '../sources/types.ts';
import { whereOfEntry } from './questions.ts';
import { saidGroups, standsIn } from './stands.ts';
import type {
  IndexEntries,
  SalonBlock,
  SalonEntry,
  SalonPlace,
  SalonRail,
  SalonRow,
} from './types.ts';

/** One account's lists of the kind, each judged by its library, and what else may place them. */
export interface SalonAccount extends AccountCategories {
  /** The languages that its library shows. */
  readonly shows: ContentLanguageSelection;
  /**
   * What the titles or channels of a list say (`voicesOfItems`), by the category's ID: known once the
   * list was read, so nobody gives it before PR 3a reads lists.
   */
  readonly items?: ReadonlyMap<string, Voices>;
}

type RailEntries = Pick<SalonRail, 'blocks' | 'yearsByLanguage' | 'adult'>;

export interface RailOptions {
  readonly kind: CatalogueKind;
  readonly choices: Pick<SalonChoices, 'languages' | 'hidden'>;
  /** This year, by the home server's clock when it is known. */
  readonly year: FilmYear;
  /** The entry that is open: it doesn't fold. */
  readonly open?: SalonCategoryId | null;
  /** The rail as it was. An entry that didn't change stays the same object. */
  readonly before?: RailEntries | undefined;
  /**
   * `before` is settled: its entries stay, but for those that the household has taken off since, and
   * no other comes. One whose lists are all gone keeps those it had, but for what the household has
   * hidden since: that is in no entry, settled or not.
   */
  readonly isSettled?: boolean;
  readonly signals?: SignalRules;
  /** Films and series: the entries that an index says and no list (`IndexEntries.now`). */
  readonly byIndex?: ReturnType<IndexEntries['now']>;
}

export interface ArrangedRail extends RailEntries {
  /** Settled: the accounts with a list for an entry that isn't there. */
  readonly late: readonly AccountId[];
}

/** A list that shows, and what places it. */
interface Placed {
  readonly member: CategoryGroupMember;
  readonly from: AccountCategories['categories'][number];
  /** By `isAdult`: it has one entry, whatever its name says. */
  readonly isAdult: boolean;
  readonly groups: readonly SalonGroup[];
  /** Its name doesn't say the language: a signal does. */
  readonly isGuessed: boolean;
}

/** The themes that have an entry in this kind; `other` for a name that says none of them. */
function themesOf(kind: CatalogueKind, { about }: Category): readonly ThemeId[] {
  const themes = THEMES_OF[kind].filter((theme) => about?.themes.includes(theme));
  return themes.length > 0 ? themes : ['other'];
}

/** The language that an account's other lists say, for one whose name says none. */
function saidByAccount({ categories }: SalonAccount, signals: SignalRules): SalonGroup | undefined {
  if (!signals.account.isOn) return undefined;
  const voices = categories
    .filter(({ category }) => !isAdult(category))
    .reduce((all, { category }) => withVoice(all, saidGroups(category)), NO_VOICE);
  // The list has no say in its own place.
  return placeOf(withVoice(voices, ['unsaid'], -1), signals.account);
}

/**
 * What was placed, by account: the same object as long as its lists and its library's choices are the
 * same. The rail is arranged again each time that one of 22 answers.
 */
const known = new WeakMap<
  SalonAccount,
  { readonly by: SignalRules; readonly lists: readonly Placed[] }
>();

function placedIn(account: SalonAccount, signals: SignalRules): readonly Placed[] {
  const before = known.get(account);
  if (before?.by === signals) return before.lists;
  const lists = placed(account, signals);
  known.set(account, { by: signals, lists });
  return lists;
}

/** The account's lists that show, each with its groups: one at least. */
function placed(account: SalonAccount, signals: SignalRules): readonly Placed[] {
  const { accountId, libraryKey, shows, items } = account;
  const byAccount = saidByAccount(account, signals);
  const isOn = (group: SalonGroup): boolean => !(group in shows) || shows[group as TrackLang];

  function guess(category: Category): SalonGroup | undefined {
    const { id } = category;
    const byLetters = signals.letters.isOn ? placeByLetters(category) : undefined;
    const voices = signals.items.isOn ? items?.get(id) : undefined;
    const said = byLetters ?? (voices && placeOf(voices, signals.items)) ?? byAccount;
    // A guess hides nothing: in a language that is off, nobody would find the list.
    return said !== undefined && isOn(said) ? said : undefined;
  }

  return account.categories.flatMap((from): Placed[] => {
    const { category, visible } = from;
    if (!visible) return [];
    const list = {
      member: { accountId, libraryKey, category, visible },
      from,
      isAdult: isAdult(category),
    };
    const groups = standsIn(category, isOn);
    const guessed = groups.includes('unsaid') ? guess(category) : undefined;
    if (guessed !== undefined) return [{ ...list, groups: [guessed], isGuessed: true }];
    // All its languages are off, and it shows: the household showed it by hand.
    return [{ ...list, groups: groups.length > 0 ? groups : ['other'], isGuessed: false }];
  });
}

/** The account's lists whose names say no language, and which a signal has placed with one, by ID. */
export const placedBySignal = (
  account: SalonAccount,
  signals: SignalRules = SIGNAL_RULES,
): readonly string[] =>
  placedIn(account, signals).flatMap(({ member, isGuessed }) =>
    isGuessed ? [member.category.id] : [],
  );

/** Whether a list of these years has films of `year`: `2024-2026` has those of 2025 too. */
const spans = (years: readonly FilmYear[], year: FilmYear): boolean =>
  years.length > 0 && Math.min(...years) <= year && year <= Math.max(...years);

/** What the lists that show say, by the ID of each entry that there would be: it may fold, or be off. */
type Said = ReadonlyMap<
  SalonCategoryId,
  { readonly category: SalonCategory; readonly lists: readonly Placed[] }
>;

function saidBy(accounts: readonly SalonAccount[], o: RailOptions, years: readonly FilmYear[]) {
  const { kind, signals = SIGNAL_RULES } = o;
  const said = new Map<SalonCategoryId, { category: SalonCategory; lists: Placed[] }>();
  const add = (group: SalonGroup, about: ThemeId | FilmYear, list: Placed): void => {
    const category = salonCategory(kind, group, about);
    const entry = said.get(category.id);
    if (entry === undefined) said.set(category.id, { category, lists: [list] });
    else entry.lists.push(list);
  };
  for (const list of accounts.flatMap((account) => placedIn(account, signals))) {
    const { category } = list.member;
    if (list.isAdult) {
      // Alone, whatever its name says. A title that is marked adult in an ordinary list isn't seen from
      // here. `itemsShown` leaves it out of every list while adult categories are hidden; while they show
      // it stands in this entry when an index answers (./questions.ts), also where no list is adult:
      // `lists` is null then (./index-entries.ts).
      add('all', 'adult', list);
      continue;
    }
    for (const group of list.groups) {
      for (const theme of themesOf(kind, category)) add(group, theme, list);
    }
    for (const year of years.filter((one) => spans(category.about?.years ?? [], one))) {
      for (const group of ['all', ...list.groups] as const) add(group, year, list);
    }
  }
  return said;
}

/** Those whose names say the language, then those that were guessed; each once. */
function inOrder(group: SalonGroup, lists: readonly Placed[]): readonly Placed[] {
  const once = [...new Set(lists)];
  if (group === 'all') return once;
  return [...once.filter((one) => !one.isGuessed), ...once.filter((one) => one.isGuessed)];
}

function groupOf(key: string, lists: readonly Placed[]): CategoryGroup {
  const members = lists.map(({ member }) => member);
  return { key, name: members[0]?.category.name ?? '', members };
}

/** The rows under an entry: what narrows it. */
function rowsOf(
  { id, group, about }: SalonCategory,
  lists: readonly Placed[],
): readonly SalonRow[] {
  /** From two on: a filter that leaves everything isn't one. */
  const from = <T extends string>(
    ids: readonly T[],
    has: (category: Category, one: T) => boolean | undefined,
    by: (one: T) => SalonRow['by'],
  ): readonly SalonRow[] => {
    const rows = ids.flatMap((one): SalonRow[] => {
      const those = lists.filter(({ member }) => has(member.category, one) === true);
      return those.length === 0 ? [] : [{ by: by(one), lists: groupOf(`${id}/${one}`, those) }];
    });
    return rows.length > 1 ? rows : [];
  };
  const byName = (): readonly SalonRow[] =>
    groupCategories(
      lists.map(({ member, from: category }) => ({ ...member, categories: [category] })),
    ).map((each) => ({ by: { by: 'list', key: each.key }, lists: each }));
  return [
    ...(group === 'ar'
      ? from(
          COUNTRY_IDS,
          (category, one) => category.about?.countries.includes(one),
          (one) => ({ by: 'country', id: one }),
        )
      : []),
    ...(about === 'platform'
      ? from(
          PLATFORM_IDS,
          (category, one) => category.about?.platforms?.includes(one),
          (one) => ({ by: 'platform', id: one }),
        )
      : []),
    ...(about === 'other' ? byName() : []),
  ];
}

const isSameGroup = (a: CategoryGroup | null, b: CategoryGroup | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.key === b.key &&
    a.members.length === b.members.length &&
    a.members.every((one, at) => {
      const other = b.members[at];
      return (
        one.accountId === other?.accountId &&
        one.libraryKey === other.libraryKey &&
        one.category.id === other.category.id &&
        one.category.name === other.category.name &&
        one.category.langTags.join() === other.category.langTags.join()
      );
    }));

/** The same lists, in the same rows: nothing to read or to draw again. */
const isSameEntry = (a: SalonEntry, b: SalonEntry): boolean =>
  isSameGroup(a.lists, b.lists) &&
  a.folded.join() === b.folded.join() &&
  a.narrowBy.length === b.narrowBy.length &&
  a.narrowBy.every((row, at) => isSameGroup(row.lists, b.narrowBy[at]?.lists ?? null));

/** What the lists' names say of these themes, folded or not (`SalonRails.saying`). */
export function entriesSaying(
  accounts: readonly SalonAccount[],
  { kind, year }: Pick<RailOptions, 'kind' | 'year'>,
  group: SalonGroup,
  themes: readonly ThemeId[],
): readonly SalonEntry[] {
  const byTheme = new Map(themes.map((theme): [ThemeId, Placed[]] => [theme, []]));
  for (const list of accounts.flatMap((account) => placedIn(account, SIGNAL_RULES))) {
    if (list.isAdult) byTheme.get('adult')?.push(list);
    else if (group === 'all' || list.groups.includes(group)) {
      for (const theme of themesOf(kind, list.member.category)) {
        if (theme !== 'adult') byTheme.get(theme)?.push(list);
      }
    }
  }
  return [...byTheme].flatMap(([theme, lists]): SalonEntry[] => {
    if (lists.length === 0) return [];
    const category = salonCategory(kind, group, theme);
    const ordered = inOrder(group, lists);
    return [
      {
        category,
        lists: groupOf(category.id, ordered),
        where: whereOfEntry(category, year),
        narrowBy: rowsOf(category, ordered),
        folded: [],
      },
    ];
  });
}

/** Every entry: a language's first, then those of all together, and what isn't on the rail last. */
export function entriesOf({ blocks, yearsByLanguage, adult }: RailEntries): readonly SalonEntry[] {
  const isAll = ({ group }: SalonBlock): boolean => group === 'all';
  return [
    ...blocks.filter((block) => !isAll(block)).flatMap(({ entries }) => entries),
    ...blocks.filter(isAll).flatMap(({ entries }) => entries),
    ...(adult === null ? [] : [adult]),
    ...yearsByLanguage,
  ];
}

/**
 * The themes of a language that stand in "Others": in their fixed order, until twelve entries remain.
 * `themes`: those that have a list and are on the rail.
 */
function foldedOf(
  kind: CatalogueKind,
  themes: readonly ThemeId[],
  mayFold: (theme: ThemeId) => boolean,
): readonly ThemeId[] {
  const folded: ThemeId[] = [];
  /** With "Others", which is there as soon as one theme stands in it. */
  const count = (): number =>
    new Set([...themes, ...folded.slice(0, 1).map(() => 'other')]).size - folded.length;
  for (const theme of FOLDS_FIRST[kind]) {
    if (count() <= MAX_ENTRIES_PER_LANGUAGE) break;
    if (themes.includes(theme) && mayFold(theme)) folded.push(theme);
  }
  return folded;
}

/** The groups in the order of the rail: the languages stand where the household puts them. */
function orderOf(languages: readonly TrackLang[]): readonly SalonGroup[] {
  // Each language once, whatever the setting says: a group that is missing would lose its lists.
  const own = [...new Set([...languages, ...DEFAULT_SALON_CHOICES.languages])];
  const others = SALON_GROUPS.filter((group) => !own.some((language) => language === group));
  return others.flatMap((group) => (group === 'all' ? [group, ...own] : [group]));
}

/** The entries of a rail, and the lists in each, from the accounts that have answered so far. */
export function arrangeRail(accounts: readonly SalonAccount[], o: RailOptions): ArrangedRail {
  const { kind, choices, open = null, before } = o;
  const years = kind === 'movie' ? Array.from({ length: FILM_YEARS }, (_, n) => o.year - n) : [];
  const said: Said = saidBy(accounts, o, years);
  const were = new Map(before && entriesOf(before).map((entry) => [entry.category.id, entry]));
  const idOf = (group: SalonGroup, about: ThemeId | FilmYear): SalonCategoryId =>
    salonCategory(kind, group, about).id;
  const isOff = (id: SalonCategoryId): boolean => choices.hidden.includes(id);

  /** An index says it, or did when the entry came. */
  function isByIndex(id: SalonCategoryId): boolean {
    const is = o.byIndex?.(id);
    return is === 'there' || (is === 'may' && were.has(id));
  }

  /** Undefined: no list says it, and no index. */
  function entryOf(
    category: SalonCategory,
    folded: readonly ThemeId[] = [],
  ): SalonEntry | undefined {
    const { id, group, about } = category;
    const all = inOrder(
      group,
      [about, ...folded].flatMap((one) => said.get(idOf(group, one))?.lists ?? []),
    );
    const isOnIndex = (): boolean =>
      isByIndex(id) || folded.some((theme) => isByIndex(idOf(group, theme)));
    if (all.length === 0 && !isOnIndex()) return undefined;
    const entry: SalonEntry = {
      category,
      lists: all.length === 0 ? null : groupOf(id, all),
      where: whereOfEntry(category, o.year, folded),
      narrowBy: rowsOf(category, all),
      folded,
    };
    const same = were.get(id);
    return same !== undefined && isSameEntry(same, entry) ? same : entry;
  }

  /** The entries of a group, decided now. */
  function decided(group: SalonGroup): readonly SalonEntry[] {
    const isIn = (about: ThemeId | FilmYear): boolean =>
      said.has(idOf(group, about)) || isByIndex(idOf(group, about));
    const isShown = (about: ThemeId | FilmYear): boolean => !isOff(idOf(group, about));
    if (group === 'all') {
      const shown = [...years, 'top' as const].filter(isShown);
      return shown.flatMap((about) => entryOf(salonCategory(kind, group, about)) ?? []);
    }
    const themes = THEMES_OF[kind].filter((theme) => isIn(theme) && isShown(theme));
    // "Others" taken off the rail would take with it what folds: nothing does then.
    const mayFold = (theme: ThemeId): boolean => isShown('other') && idOf(group, theme) !== open;
    const folded = foldedOf(kind, themes, mayFold);
    const left = THEMES_OF[kind].filter((theme) =>
      theme === 'other' ? isShown(theme) : themes.includes(theme) && !folded.includes(theme),
    );
    return left.flatMap(
      (theme) => entryOf(salonCategory(kind, group, theme), theme === 'other' ? folded : []) ?? [],
    );
  }

  /**
   * Whether a list of before may stay in an entry that has none now: it left its account, or has
   * another name. Not one that is hidden; nor an adult one that is gone, of which nobody can say it;
   * nor one that has been marked as adult since, whose only entry is the adult one.
   */
  function mayStay({ accountId, category }: CategoryGroupMember): boolean {
    const now = accounts
      .find((account) => account.accountId === accountId)
      ?.categories.find((one) => one.category.id === category.id);
    if (now === undefined) return !isAdult(category);
    return now.visible && (isAdult(category) || !isAdult(now.category));
  }

  /** An entry of a settled rail, with the lists of now. */
  function kept(entry: SalonEntry): readonly SalonEntry[] {
    const { category, folded, lists, narrowBy } = entry;
    if (isOff(category.id)) return [];
    const now = entryOf(category, folded);
    if (now !== undefined) return [now];
    if (lists === null) return o.byIndex?.(category.id) === 'no' ? [] : [entry];
    if (lists.members.every(mayStay)) return [entry];
    const less = (group: CategoryGroup): CategoryGroup => ({
      ...group,
      members: group.members.filter(mayStay),
    });
    const left = less(lists);
    const rows = narrowBy.map((row) => ({ ...row, lists: row.lists && less(row.lists) }));
    return left.members.length === 0
      ? []
      : [
          {
            ...entry,
            lists: left,
            narrowBy: rows.filter((row) => row.lists?.members.length !== 0),
          },
        ];
  }

  const settled = o.isSettled === true ? before : undefined;
  const blocks = orderOf(choices.languages).flatMap((group): SalonBlock[] => {
    const entries =
      settled === undefined
        ? decided(group)
        : settled.blocks.flatMap((block) =>
            block.group === group ? block.entries.flatMap(kept) : [],
          );
    return entries.length === 0 ? [] : [{ group, entries }];
  });
  const adults = salonCategory(kind, 'all', 'adult');
  const adultNow = (): SalonEntry | undefined => (isOff(adults.id) ? undefined : entryOf(adults));
  const adult =
    (settled === undefined ? adultNow() : settled.adult && kept(settled.adult)[0]) ?? null;
  const onRail = entriesOf({ blocks, adult, yearsByLanguage: [] });
  const isThere = (id: SalonCategoryId): boolean =>
    onRail.some(({ category }) => category.id === id);
  const yearsByLanguage = years
    .filter((year) => isThere(idOf('all', year)))
    .flatMap((year) =>
      choices.languages.flatMap((group) => entryOf(salonCategory(kind, group, year)) ?? []),
    );

  /** Of a settled rail: what would have an entry of its own if it were decided now. */
  const isMissing = ({ id, group, about }: SalonCategory): boolean => {
    const isYearOfLanguage = typeof about === 'number' && group !== 'all';
    if (settled === undefined || isYearOfLanguage || isThere(id) || isOff(id)) return false;
    return !onRail.some(
      ({ category, folded }) => category.group === group && folded.some((theme) => theme === about),
    );
  };
  const missing = [...said.values()].filter(({ category }) => isMissing(category));
  const late = new Set(
    missing.flatMap(({ lists }) => lists.map(({ member: { accountId } }) => accountId)),
  );
  return { blocks, yearsByLanguage, adult, late: [...late] };
}

/**
 * The entry of **this** rail for a channel or a title that was chosen in another one: the player's list
 * has its own rail, and there the entry may stand elsewhere, have folded, or not have come. So: the entry
 * of that ID; else "Others", when it stands in it here; else one that has the list the channel came from,
 * in the same language if there is one. Undefined: none, or none yet while the rail isn't settled.
 */
export function entryIn(
  rail: RailEntries,
  { entry: id, member }: SalonPlace,
): SalonEntry | undefined {
  const entries = entriesOf(rail);
  const asked = id === undefined ? undefined : salonCategoryOf(id);
  const isOfGroup = ({ category }: SalonEntry): boolean => category.group === asked?.group;
  const own =
    entries.find(({ category }) => category.id === id) ??
    entries.find((one) => isOfGroup(one) && one.folded.some((theme) => theme === asked?.about));
  if (own !== undefined || member === undefined) return own;
  const holding = entries.filter(
    ({ lists }) => lists !== null && memberOf(lists, member) !== undefined,
  );
  return holding.find(isOfGroup) ?? holding[0];
}
