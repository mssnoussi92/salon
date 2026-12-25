// Movies and Series browse (US-26; 05 §4.7, screen S11: "Movies and Series share one template"):
// one FeatureModule per section, with the section's own screen (`/movies`, top-level, the header's
// tab, UI-07) and the same screen opened on a category (`/movies/c/:catId`, 03 §3.6). The screen is
// a lazy chunk (04 B7): this entry stays in the first download, so it holds the route table and the
// sort memory. Series (US-32) is the same template on `/series`, with its own words and kind: its
// categories and one category's series (`get_series_categories`, `get_series&category_id`), its
// own sort order and its own place; a chosen series opens US-33's page through `details`. With two
// saved accounts or more, both wait for what the accounts have together (US-69), as Home does.
import { acrossAccounts } from '../../shell/account-routes.ts';
import type { FeatureModule } from '../../shell/types.ts';
import { createSortMemory } from './sort-memory.ts';
import type { BrowseDeps, BrowseSection, BrowseShared, SortMemory } from './types.ts';

export type {
  BrowseAccount,
  BrowseDeps,
  BrowseKind,
  BrowseSection,
  ItemOpener,
  SourcePrefsStore,
} from './types.ts';

/** Films (US-26): the header's Movies tab. */
export const MOVIES: BrowseSection = { kind: 'movie', section: 'movies', path: '/movies' };

/** Series (US-32): the header's Series tab. */
export const SERIES: BrowseSection = { kind: 'series', section: 'series', path: '/series' };

/** What only the TV's stage loads (UI-21). A failure is caught outside it (04 B7). */
const tvHalf = async () => await import('./tv-browse.tsx');

/** One section of the S11 template, for one kind. */
export function browseFeature(section: BrowseSection, deps: BrowseDeps): FeatureModule {
  let memory: SortMemory | undefined;
  const shared: BrowseShared = {
    ...deps,
    // Made by the first screen, with the app's Clock: one per feature, for the app's life.
    sort: (clock) =>
      (memory ??= createSortMemory({ active: deps.session.active, prefs: deps.prefs, clock })),
    visits: {},
  };
  const screen = acrossAccounts((app) =>
    Promise.all([
      import('./browse-screen.tsx'),
      // Without its half, or once switched to TV, the screen draws its wall as the others do.
      deps.tvStage === true && app.ui.mode.get() === 'tv' ? tvHalf().catch(() => null) : null,
    ]).then(([m, tv]) => m.browseScreen(shared, section, tv)),
  );
  /** The accounts' view changed (US-69): the section opens as on a first visit. */
  const forget = (): void => {
    delete shared.visits[section.kind];
  };
  return {
    id: section.section,
    routes: [
      { pattern: section.path, topLevel: true, section: section.section, ...screen, forget },
      { pattern: `${section.path}/c/:catId`, section: section.section, ...screen },
    ],
  };
}

/** Films: the category rail and the poster grid (S11). */
export function moviesFeature(deps: BrowseDeps): FeatureModule {
  return browseFeature(MOVIES, deps);
}

/**
 * Series (US-32): the category rail and the poster grid (S11). `details` is US-33's series page;
 * until it is given, a chosen series says its page is coming (a series has no stream to play).
 */
export function seriesFeature(deps: BrowseDeps): FeatureModule {
  return browseFeature(SERIES, deps);
}
