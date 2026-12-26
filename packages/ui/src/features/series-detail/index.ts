// Series detail (US-33; 05 §4.9, screen S13): one FeatureModule with the route `/show/:id` (03 §3.6),
// and US-26's ItemOpener, through which the Series grid (US-32) opens it with the series it already
// knows. The page itself is a lazy chunk (04 B7): this entry stays in the first download, so it
// holds the route and the hand-over. With two or more saved accounts the route's load also waits for
// their libraries (US-69b), as the film's page does. Home's favourite series (US-16) open the same
// route by its path alone.
import type { ItemOpener } from '../browse/types.ts';
import { accountPath, acrossAccounts } from '../../shell/account-routes.ts';
import type { FeatureModule } from '../../shell/types.ts';
import { tvSeries } from './tv-half.ts';
import type { Handoff, SeriesDetailDeps } from './types.ts';

export type { SeriesDetailDeps } from './types.ts';

/** The series detail feature: its route, and the opener the Series grid calls (`open`). */
export interface SeriesDetailFeature extends FeatureModule, ItemOpener {}

/** A series' detail page (03 §3.6: `#/show/:id`). */
const showPath = (id: string): string => `/show/${encodeURIComponent(id)}`;

export function seriesDetailFeature(deps: SeriesDetailDeps): SeriesDetailFeature {
  const handoff: Handoff = { item: null };
  return {
    id: 'series-detail',
    routes: [
      {
        pattern: '/show/:id',
        stage: { tableTop: 134, light: 'series' },
        ...acrossAccounts((ctx) =>
          Promise.all([
            import('./series-detail-screen.tsx'),
            ctx.ui.mode.get() === 'tv' ? tvSeries.load() : undefined,
          ]).then(([screen]) => screen.seriesDetailScreen(deps, handoff)),
        ),
      },
    ],
    // `nav`, not `navigation`: that name is the browser's Navigation API to the compat lint.
    open(nav, item, account) {
      if (item.kind !== 'series') return false;
      handoff.item = item;
      handoff.account = account;
      return nav.navigate(accountPath(showPath(item.id), account, deps.session.active.get()?.id));
    },
  };
}
