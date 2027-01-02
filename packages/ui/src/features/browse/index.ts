// Movies and Series browse (US-26; 05 §4.7, screen S11: "Movies and Series share one template"):
// one FeatureModule per section, with the section's own screen (`/movies`, top-level, the header's
// tab, UI-07) and the same screen opened on a category (`/movies/c/:catId`, 03 §3.6). The screen is
// a lazy chunk (04 B7), the look its device draws (./views.ts): this entry stays in the first download, so it holds the route table and the
// sort memory. Series (US-32) is the same template on `/series`, with its own words and kind: its
// categories and one category's series (`get_series_categories`, `get_series&category_id`), its
// own sort order and its own place; a chosen series opens US-33's page through `details`. With two
// saved accounts or more, both wait for what the accounts have together (US-69), as Home does.
import { acrossAccounts } from '../../shell/account-routes.ts';
import type { AppContext, FeatureModule } from '../../shell/types.ts';
import { createSortMemory } from './sort-memory.ts';
import type { BrowseSalon } from './browse-host.ts';
import type { BrowseDeps, BrowseSection, BrowseShared, SortMemory } from './types.ts';
import { ownList, several, viewOf } from './views.ts';

export type {
  BrowseAccount,
  BrowseDeps,
  BrowseKind,
  BrowseSection,
  ItemOpener,
  SalonTitleLists,
  SourcePrefsStore,
} from './types.ts';

/** Films (US-26): the header's Movies tab. */
export const MOVIES: BrowseSection = { kind: 'movie', section: 'movies', path: '/movies' };

/** Series (US-32): the header's Series tab. */
export const SERIES: BrowseSection = { kind: 'series', section: 'series', path: '/series' };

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
  /** Salon's own categories, once they are there. The next opening asks again for what didn't load. */
  let salon: BrowseSalon | null = null;
  const loadSalon = async (isSeveral: boolean, isTv: boolean): Promise<void> => {
    if (salon !== null || deps.salon === undefined) return;
    const asked = deps.salon(isTv);
    // With one account, a home server alone makes them of use.
    if (!isSeveral && (await asked) === null) return;
    const [lists] = await Promise.all([asked, ownList.load().catch(() => undefined)]);
    const models = ownList.views.get();
    if (lists !== null && models !== null)
      salon = { lists, models, chosen: null, genres: new Map() };
  };
  const isTv = (ctx: AppContext): boolean => ctx.ui.mode.get() === 'tv';
  const screen = acrossAccounts(async (ctx) => {
    const look = viewOf(ctx.ui.mode.get());
    // Asked again beside `acrossAccounts`: the answer is the same one.
    const isSeveral = (await ctx.services.across?.load()) != null;
    await Promise.all([
      look.load(),
      isSeveral && several.load(),
      // With one account the TV alone has something of it: the rail by language and by year (UI-22).
      (isSeveral || isTv(ctx)) && loadSalon(isSeveral, isTv(ctx)),
    ]);
    const parts = look.views.get();
    if (parts === null) throw new Error('Movies and Series have no look');
    return parts.browseScreen(shared, section, viewOf, several, () => salon);
  });
  /** The accounts' view changed (US-69): the section opens as on a first visit. */
  const forget = (): void => {
    delete shared.visits[section.kind];
    if (salon === null) return;
    salon.chosen = null;
    salon.genres.clear();
  };
  const route = {
    section: section.section,
    stage: { tableTop: 270 },
    touchLight: 'section',
    ...screen,
    // The screen was loaded with one account, and another came since: their model is still to load. Or the
    // home server has sorted the films since.
    stale: (ctx: AppContext) =>
      screen.stale(ctx) ||
      (salon === null && isTv(ctx)) ||
      ((ctx.services.across?.loaded() ?? null) !== null && several.views.get() === null),
  } as const;
  return {
    id: section.section,
    routes: [
      { pattern: section.path, topLevel: true, ...route, forget },
      { pattern: `${section.path}/c/:catId`, ...route },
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
