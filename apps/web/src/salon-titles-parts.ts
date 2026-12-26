// Salon's own categories of films and series (US-72 PR 8; ADR-0024): the composition root's part, a lazy
// chunk that the slot (./grouped-live.ts) loads when Movies or Series opens, with two or more saved
// accounts. It shares each library's choices and the accounts' turns with what the accounts have together,
// and every account's index with Search. Nothing is asked of a provider or of the home server before a
// screen opens a rail.
// - Movies or Series open: the home server may prepare an index of its own accord, once nothing plays
//   (core/app/salon/section-builds.ts).
// - One grid of cards on the device: an entry of a provider's lets Salon's go, and the other way round.
import {
  createIndexEntries,
  createSalonEntryTitles,
  createSalonRails,
  createSectionBuilds,
  createServerYear,
  entryIn,
  maxCopiesOf,
  type IndexEntriesDeps,
  type SalonChoicesSetting,
  type SalonEntryTitlesDeps,
  type SalonEntryVisit,
  type SalonRails,
  type SectionBuildsDeps,
  type TitleKind,
} from '@salon/core/app';
import type { SalonTitleLists } from '@salon/ui';
import type { GroupedParts, GroupedPartsDeps } from './grouped-live-parts.ts';

/** The home server: the search's indexes, one instance. */
export type SalonIndexes = Pick<IndexEntriesDeps, 'index' | 'capabilities'> &
  Pick<SectionBuildsDeps, 'indexes'> & {
    /** Asks what it offers, when nobody knows. */
    readonly askCapabilities: () => unknown;
  };

export interface SalonTitlesPartsDeps
  extends
    Pick<GroupedPartsDeps, 'pool' | 'data' | 'accounts' | 'view' | 'account' | 'clock' | 'log'>,
    Pick<SalonEntryTitlesDeps, 'replacedSince'>,
    Pick<SectionBuildsDeps, 'playback' | 'lifecycle'> {
  readonly choices: Pick<SalonChoicesSetting, 'value' | 'hide'>;
  /** The device's byte guard for one list (`CapabilityProfile.limits`): it bounds an entry too. */
  readonly maxCategoryBytes: number;
}

export interface SalonTitlesParts extends SalonTitleLists {
  dispose(): void;
}

export function createSalonTitlesParts(
  deps: SalonTitlesPartsDeps,
  { languages, turns, shareCards }: Pick<GroupedParts, 'languages' | 'turns' | 'shareCards'>,
  home: SalonIndexes,
): SalonTitlesParts {
  const { choices, clock, maxCategoryBytes } = deps;
  const { capabilities } = home;
  const shared = { ...deps, ...home, languages, turns };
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
  const titles = createSalonEntryTitles({
    ...shared,
    rails,
    maxCopies: maxCopiesOf(maxCategoryBytes),
  });
  // Opening a section may prepare an index, later, once a day a server (OD-30 item 2).
  const builds = createSectionBuilds({
    ...shared,
    haveSameLists: (a, b) => known.some((entries) => entries.haveSameLists(a, b)),
  });
  let last: SalonEntryVisit | undefined;
  const forget = (): void => {
    last = undefined;
    titles.forget();
  };
  const cards = shareCards({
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
        if (capabilities.get() === null) home.askCapabilities();
        cards.taken();
        last = titles.open(entry, row);
        return last;
      },
    },
    entryIn,
    opened: () => builds.open(),
    view: () => choices.value.get().view,
    hide: (id) => choices.hide(id),
    dispose() {
      forget();
      builds.dispose();
      rails.movie.dispose();
      rails.series.dispose();
      year.stop();
    },
  };
}
