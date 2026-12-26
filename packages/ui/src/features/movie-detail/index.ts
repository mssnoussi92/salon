// Film detail (US-27; 05 §4.8, screen S12): one FeatureModule with the route `/movie/:id` (03 §3.6),
// and US-26's ItemOpener, through which the Movies grid opens it with the film it already knows.
// The page itself is a lazy chunk (04 B7): this entry stays in the first download, so it holds the
// route and the hand-over. With two or more saved accounts the route's load also waits for their
// libraries (US-69b: ☆ and Resume on another account's film). Home's favourite films (US-16) and a
// reload of the player (03 §3.6) open the same route by its path alone.
import type { ItemOpener } from '../browse/types.ts';
import { createLinkWarning } from '../stream-link/link-warning.ts';
import { accountPath, acrossAccounts } from '../../shell/account-routes.ts';
import type { FeatureModule } from '../../shell/types.ts';
import { MOVIE_PATH, moviePath } from './path.ts';
import type { Handoff, MovieDetailDeps } from './types.ts';
import { viewOf } from './views.ts';

export type { SourceLists } from './page-sources.ts';
export type { DetailAccount, MovieDetailDeps } from './types.ts';

/** The film detail feature: its route, and the opener the Movies grid calls (`open`). */
export interface MovieDetailFeature extends FeatureModule, ItemOpener {}

export function movieDetailFeature(given: MovieDetailDeps): MovieDetailFeature {
  const handoff: Handoff = { item: null };
  // The app's stream-link warning (US-45a), or one for the page.
  const deps: MovieDetailDeps = { ...given, links: given.links ?? createLinkWarning() };
  return {
    id: 'movie-detail',
    routes: [
      {
        pattern: `${MOVIE_PATH}:id`,
        stage: { tableTop: 768 },
        touchLight: 'films',
        ...acrossAccounts((ctx) =>
          Promise.all([import('./movie-detail-screen.tsx'), viewOf(ctx.ui.mode.get()).load()]).then(
            ([screen]) => screen.movieDetailScreen(deps, handoff),
          ),
        ),
      },
    ],
    // `nav`, not `navigation`: that name is the browser's Navigation API to the compat lint.
    open(nav, item, account, list) {
      if (item.kind !== 'movie') return false;
      handoff.item = item;
      handoff.account = account;
      handoff.list = list ?? null;
      handoff.shown = null;
      return nav.navigate(accountPath(moviePath(item.id), account, deps.session.active.get()?.id));
    },
    lastShown() {
      const shown = handoff.shown ?? null;
      handoff.shown = null;
      return shown;
    },
  };
}
