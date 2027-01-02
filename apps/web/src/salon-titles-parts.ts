// Salon's own categories of films and series (US-72 PR 8; ADR-0024): the composition root's part, a lazy
// chunk that the slot (./grouped-live.ts) loads when Movies or Series opens, with two or more saved
// accounts. It shares each library's choices and the accounts' turns with what the accounts have together,
// and every account's index with Search. Nothing is asked of a provider or of the home server before a
// screen opens a rail.
// - Films and series by language and by year (US-74): the same lists and cards, behind another rail. It is
//   there with one saved account too, for the screen that asks for it (./grouped-live.ts).
// - Movies or Series open: the home server may prepare an index of its own accord, once nothing plays
//   (core/app/salon/section-builds.ts).
// - One grid of cards on the device: an entry of a provider's lets Salon's go, and the other way round.
import {
  cardsOf,
  createIndexEntries,
  createOriginRails,
  createSalonEntryTitles,
  createSalonRails,
  createSectionBuilds,
  createServerYear,
  entryIn,
  maxCopiesOf,
  ORIGIN_GENRES,
  TOP_CARDS,
  type IndexEntriesDeps,
  type OriginRails,
  type OriginRailsDeps,
  type SalonChoicesSetting,
  type SalonEntryTitlesDeps,
  type SalonEntryVisit,
  type SalonRails,
  type SectionBuildsDeps,
  type TitleKind,
} from '@salon/core/app';
import type { SalonTitleLists, TogetherLists } from '@salon/ui';
import type { AccountId } from '@salon/core/domain';
import type { GroupedParts, GroupedPartsDeps } from './grouped-live-parts.ts';

/** The home server: the search's indexes, one instance. */
export type SalonIndexes = Pick<IndexEntriesDeps, 'index' | 'capabilities'> &
  Pick<OriginRailsDeps, 'index'> &
  Pick<SectionBuildsDeps, 'indexes'> & {
    /** Asks what it offers, when nobody knows. */
    readonly askCapabilities: () => Promise<unknown>;
  };

export interface SalonTitlesPartsDeps
  extends
    Pick<GroupedPartsDeps, 'pool' | 'data' | 'accounts' | 'view' | 'account' | 'clock' | 'log'>,
    Pick<SalonEntryTitlesDeps, 'replacedSince'>,
    Pick<OriginRailsDeps, 'hadYears'>,
    Pick<SectionBuildsDeps, 'playback' | 'lifecycle'> {
  readonly choices: Pick<SalonChoicesSetting, 'value' | 'hide'>;
  /** The device's byte guard for one list (`CapabilityProfile.limits`): it bounds an entry too. */
  readonly maxCategoryBytes: number;
}

export interface SalonTitlesParts extends SalonTitleLists {
  /** Films and series by language and by year (US-74), over `rails`, which each opens behind it. */
  readonly origins: {
    readonly rails: Readonly<Record<TitleKind, Pick<OriginRails, 'open'>>>;
    /** How many cards there are, and whether they are all. */
    readonly cardsOf: typeof cardsOf;
    /** Handed over, not imported by the screen: the service's code would be in two chunks. */
    readonly genres: typeof ORIGIN_GENRES;
    readonly topCards: typeof TOP_CARDS;
  };
  /**
   * The parts that these share: `AppServices.across`'s own. With one saved account that one has none, and
   * the grid's cards have these.
   */
  readonly across: TogetherLists;
  dispose(): void;
}

/** Rejects when the join of the accounts' pages didn't load. */
export async function createSalonTitlesParts(
  deps: SalonTitlesPartsDeps,
  grouped: GroupedParts,
  home: SalonIndexes,
): Promise<SalonTitlesParts> {
  const { TITLES_JOIN: join } = await import('./titles-join.ts');
  const { languages, turns } = grouped;
  const { choices, clock, maxCategoryBytes } = deps;
  const { capabilities } = home;
  const shared = { ...deps, ...home, join, languages, turns };
  const year = createServerYear({ capabilities, clock });
  /** What the indexes know, of films and of series. */
  const known: ReturnType<typeof createIndexEntries>[] = [];
  const railsOf = (kind: TitleKind): SalonRails =>
    createSalonRails(kind, {
      ...shared,
      year: year.get,
      byIndex(rail) {
        const entries = createIndexEntries(kind, { ...shared, rail });
        known.push(entries);
        return entries;
      },
    });
  const rails = { movie: railsOf('movie'), series: railsOf('series') };
  const haveSameLists = (a: AccountId, b: AccountId): boolean =>
    known.some((entries) => entries.haveSameLists(a, b));
  const originsOf = (kind: TitleKind): OriginRails =>
    createOriginRails(kind, {
      ...shared,
      rail: rails[kind],
      year: year.get,
      haveSameLists,
      // 20 KB, for an account that no index answers for.
      readNames: () => import('./list-names.ts').then(({ readOrigin }) => readOrigin),
    });
  const origins = { movie: originsOf('movie'), series: originsOf('series') };
  const titles = createSalonEntryTitles({
    ...shared,
    rails,
    origins,
    maxCopies: maxCopiesOf(maxCategoryBytes),
  });
  // Opening a section may prepare an index, later, once a day a server (OD-30 item 2).
  const builds = createSectionBuilds({
    ...shared,
    haveSameLists,
  });
  let last: SalonEntryVisit | undefined;
  const forget = (): void => {
    last = undefined;
    titles.forget();
  };
  const cards = grouped.shareCards({
    held() {
      const state = last?.state.get();
      return state?.s === 'ready' ? state.rows : [];
    },
    forget,
  });
  return {
    rails,
    titles: {
      open(entry, row) {
        if (capabilities.get() === null) void home.askCapabilities();
        cards.taken();
        last = titles.open(entry, row);
        return last;
      },
    },
    entryIn,
    origins: { rails: origins, cardsOf, genres: ORIGIN_GENRES, topCards: TOP_CARDS },
    across: grouped,
    opened: () => builds.open(),
    view: () => choices.value.get().view,
    hide: (id) => choices.hide(id),
    dispose() {
      forget();
      builds.dispose();
      origins.movie.dispose();
      origins.series.dispose();
      rails.movie.dispose();
      rails.series.dispose();
      year.stop();
    },
  };
}
