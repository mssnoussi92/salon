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
// In one chunk: they share most of their code, and each reads nothing until a screen asks. Nothing
// here logs a nickname, a host, a title or an AccountId.
import {
  createAccountsLibrary,
  createAccountTurns,
  createCardEpisodes,
  createCardLibrary,
  createCardMemory,
  createGroupedLive,
  createGroupedTitles,
  createLibraryLanguages,
  followLeft,
  goesByTitle,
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
  type TitleKind,
} from '@salon/core/app';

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
}

export interface GroupedParts {
  readonly live: GroupedLive;
  readonly titles: Readonly<Record<TitleKind, GroupedTitles>>;
  readonly library: AccountsLibrary;
  /** The same by title, and the cards met in this session (CORE-20). No screen reads them yet. */
  readonly cards: CardLibrary;
  readonly cardMemory: CardMemory;
  readonly episodes: CardEpisodes;
  /** The same choices, for Settings → Content languages (US-68) and Search (US-37). */
  readonly languages: LibraryLanguages;
  /** The turns at the pool all of this takes, and Search with it. */
  readonly turns: GroupedLiveDeps['turns'];
  dispose(): void;
}

export function createGroupedParts(deps: GroupedPartsDeps): GroupedParts {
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
  const shared = { ...deps, languages, turns: createAccountTurns(accounts) };
  const live = createGroupedLive(shared);
  const titles = {
    movie: createGroupedTitles('movie', shared),
    series: createGroupedTitles('series', shared),
  };
  const library = createAccountsLibrary(shared);
  const byTitle = goesByTitle(deps.view, accounts);
  const memory = createCardMemory({ byTitle: () => byTitle.get() });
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
  const stopFollowing = followLeft({ playback, memory, library: cards });
  return {
    live,
    titles,
    library,
    cards,
    cardMemory: memory,
    episodes,
    languages,
    turns,
    dispose() {
      stopFollowing();
      library.dispose();
      titles.movie.dispose();
      titles.series.dispose();
      live.dispose();
      languages.dispose();
    },
  };
}
