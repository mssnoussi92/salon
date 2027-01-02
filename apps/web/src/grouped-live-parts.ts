// What the saved accounts have together (US-67, US-69b; ADR-0020 §4, §10, §11), a lazy chunk the slot
// (./grouped-live.ts) loads the first time a screen needs it with two or more saved accounts, and
// kept until the root stops:
// - every library's choices (CORE-19d's LibraryLanguages: what each host hides), which Settings →
//   Content languages changes (US-68) and everything below reads: one instance, so no two disagree;
// - Live TV's grouped rail and rows (GroupedLive), and Movies' and Series' rails (CORE-19f's
//   GroupedTitles), one category per account at a time (AGENTS.md rule 5). One set of turns for the
//   three: the pool's limit is shared (CHORE-LIB-15);
// - the household's library across the accounts (CORE-11c's AccountsLibrary): Home's rows, and any one
//   server's library for a page of its account. The app's LibraryService stays the one writer;
// - the same by title (CORE-20): a star or a minute goes to each library that has the title, the
//   minute when the person leaves the film or the episode. The player's state says when. And a series
//   in two accounts: what the player asks of the other one's list.
// - Movies' and Series' open entry with one card for each title (US-71), one entry for the two;
// - the actors (US-75), over the same choices and turns: a chunk of its own, loaded from here
//   (./people-parts.ts) so that the first download names none of it.
// In one chunk: they share most of their code, and each reads nothing until a screen asks. Nothing
// here logs a nickname, a host, a title or an AccountId.
import {
  CARD_LIMITS,
  copiesInOrder,
  createAccountsLibrary,
  createAccountTurns,
  createCardEpisodes,
  createCardLibrary,
  createCardMemory,
  createGroupedLive,
  createGroupedTitles,
  createLibraryLanguages,
  createTitleCards,
  followLeft,
  goesByTitle,
  maxCopiesOf,
  cardOfRecords,
  minuteFor,
  type AccountItem,
  type AccountsLibrary,
  type AccountsLibraryDeps,
  type AccountsView,
  type CardEpisodes,
  type CardLibrary,
  type CardLibraryDeps,
  type CardMemory,
  type GroupedLive,
  type GroupedLiveDeps,
  type GroupedTitles,
  type GroupedTitlesDeps,
  type LibraryLanguages,
  type LibraryLanguagesDeps,
  type LeftDeps,
  type People,
  type TitleCard,
  type TitleCards,
  type TitleKind,
} from '@salon/core/app';
import type { TogetherLists } from '@salon/ui';
import type { ReadableStore } from '@salon/core/ports';
import { copyChoice, type CopyChoiceDeps } from './copy-choice.ts';
import type { PeopleHome, PeoplePartDeps } from './people-parts.ts';

export interface GroupedPartsDeps
  extends
    Omit<GroupedLiveDeps, 'languages' | 'library' | 'records' | 'rules' | 'turns' | 'view'>,
    Pick<LibraryLanguagesDeps, 'languages'>,
    Pick<AccountsLibraryDeps, 'lastChannel'>,
    Pick<LeftDeps, 'playback'> {
  /** The app's LibraryService (CORE-11b): the library of the account in use, and the one writer. */
  readonly library: GroupedLiveDeps['library'] &
    AccountsLibraryDeps['library'] &
    CardLibraryDeps['positions'];
  /** salon-library's repository (CORE-08): the other hosts' choices and libraries. */
  readonly records: GroupedLiveDeps['records'] &
    AccountsLibraryDeps['records'] &
    CardLibraryDeps['records'] &
    LibraryLanguagesDeps['library'];
  /** Who takes part, whether they show together, and the account a record plays from (CORE-19e). */
  readonly view: GroupedTitlesDeps['view'] &
    AccountsLibraryDeps['view'] &
    Pick<AccountsView, 'view'>;
  /** What this device plays and may hold, and the household's languages (CORE-20). */
  readonly device: Omit<CopyChoiceDeps, 'takingPart'>;
}

/** Another reading of films and series: one of the two holds cards at a time. */
interface OtherCards {
  /** Those of its entry that is open, or was last. */
  held(): readonly TitleCard[];
  forget(): void;
}

export interface GroupedParts {
  readonly live: GroupedLive;
  readonly titles: Readonly<Record<TitleKind, GroupedTitles>>;
  readonly library: AccountsLibrary;
  /** Movies' and Series' open entry, one card for each title (US-71): one for the two. */
  readonly titleCards: TitleCards;
  /**
   * Salon's own entries (./salon-titles-parts.ts), whose cards go when `titleCards` opens one. `taken`: it
   * opens an entry itself, so those of `titleCards` go.
   */
  shareCards(other: OtherCards): { taken(): void };
  /** The copy that a card opens (CORE-20, DESIGN.md §6). */
  readonly copyOf: (card: TitleCard) => AccountItem;
  /** Stars and minutes go by title: All accounts, two or more saved, an ended one included. */
  readonly byTitle: ReadableStore<boolean>;
  /** The card of a row of Home, met from now on (US-71 AC7). */
  readonly cardOf: TogetherLists['cardOf'];
  /** Where a copy's page goes on from (US-71 AC7). */
  readonly minuteOf: TogetherLists['minuteOf'];
  /** The same by title, and the cards met in this session (CORE-20). */
  readonly cards: CardLibrary;
  readonly cardMemory: CardMemory;
  readonly episodes: CardEpisodes;
  /** The same choices, for Settings → Content languages (US-68) and Search (US-37). */
  readonly languages: LibraryLanguages;
  /** The turns at the pool all of this takes, and Search with it. */
  readonly turns: GroupedLiveDeps['turns'];
  /**
   * The actors, made once, over the search's indexes (`home`). Null when one of the two didn't load: the
   * next page tries again. Never rejects.
   */
  people(home: () => Promise<PeopleHome>): Promise<People | null>;
  dispose(): void;
}

/** The actors' chunk; a test gives its own. */
export type LoadPeople = () => Promise<{
  readonly createPeoplePart: (
    deps: PeoplePartDeps,
    parts: Pick<GroupedParts, 'languages' | 'turns'>,
    home: PeopleHome,
  ) => People;
}>;

export function createGroupedParts(
  deps: GroupedPartsDeps,
  loadPeople: LoadPeople = () => import('./people-parts.ts'),
): GroupedParts {
  const { accounts, account, catalogues, records, clock, log } = deps;
  const languages = createLibraryLanguages({
    languages: deps.languages,
    library: records,
    accounts,
    account,
    catalogues,
    clock,
    log,
  });
  const shared = { ...deps, languages, turns: createAccountTurns(accounts, clock) };
  const live = createGroupedLive(shared);
  const titles = {
    movie: createGroupedTitles('movie', shared),
    series: createGroupedTitles('series', shared),
  };
  const library = createAccountsLibrary(shared);
  const byTitle = goesByTitle(deps.view, accounts);
  let other: OtherCards | undefined;
  /** Which of the two opened an entry last. */
  let isOther = false;
  const memory = createCardMemory({
    byTitle: () => byTitle.get(),
    // The next film of the grid that is open is known when it is left, too.
    entry: () => (isOther ? (other?.held() ?? []) : titleCards.held()),
  });
  const { playback } = deps;
  const { turns } = shared;
  const episodes = createCardEpisodes({ catalogues, turns, playback, memory, clock, log });
  const cards = createCardLibrary({
    library,
    positions: deps.library,
    records,
    memory,
    episodes,
    view: deps.view,
    byTitle,
    clock,
    log,
  });
  const { maxCategoryBytes } = deps.device.profile.limits;
  const ofLists = createTitleCards({
    ...shared,
    titles,
    limits: { ...CARD_LIMITS, maxCopies: maxCopiesOf(maxCategoryBytes) },
  });
  const titleCards: TitleCards = {
    ...ofLists,
    open(...asked) {
      isOther = false;
      other?.forget();
      return ofLists.open(...asked);
    },
  };
  const stopTogether = deps.view.together.subscribe((together) => {
    if (!together) titleCards.forget();
  });
  const choice: CopyChoiceDeps = { ...deps.device, takingPart: deps.view.takingPart };
  const stopFollowing = followLeft({ playback, memory, library: cards });
  let people: People | undefined;
  let isOver = false;
  return {
    live,
    titles,
    library,
    titleCards,
    shareCards(given) {
      other = given;
      return {
        taken() {
          isOther = true;
          titleCards.forget();
        },
      };
    },
    copyOf: (card) => copiesInOrder(card, copyChoice(choice, cards, card))[0],
    byTitle,
    cardOf(records) {
      const made = cardOfRecords(records);
      if (made === null) return null;
      // One from a grid has the copies that no library has a record of.
      const met = made.sources.map(({ itemKey }) => memory.of(itemKey)).find((one) => one);
      const card = met !== undefined && met.sources.length >= made.sources.length ? met : made;
      memory.note(card);
      return card;
    },
    minuteOf: (card, itemKey, durationSec) =>
      minuteFor(cards.begun(card)?.record, itemKey, durationSec),
    cards,
    cardMemory: memory,
    episodes,
    languages,
    turns,
    async people(home) {
      try {
        const [chunk, from] = await Promise.all([loadPeople(), home()]);
        if (isOver) return null;
        people ??= chunk.createPeoplePart(
          { ...deps, maxCategoryBytes },
          { languages, turns },
          from,
        );
        return people;
      } catch (caught) {
        log.warn('the actors did not load', {
          kind: caught instanceof Error ? caught.name : typeof caught,
        });
        return null;
      }
    },
    dispose() {
      isOver = true;
      people?.dispose();
      stopFollowing();
      stopTogether();
      titleCards.forget();
      library.dispose();
      titles.movie.dispose();
      titles.series.dispose();
      live.dispose();
      languages.dispose();
    },
  };
}
