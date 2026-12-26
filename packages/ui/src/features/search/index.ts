// Search (US-37; 05 §4.10, screen S14): one FeatureModule with `/search`, whose tab the top line and
// the table show because this route is registered (shell/header/sections.ts).
// The screen and the search itself are lazy chunks: this entry is in the first download, so it holds
// the route alone. Both are asked for together at the first visit, and again once a second account is
// saved, because the search then shares what the accounts have together.
import type { FeatureModule } from '../../shell/types.ts';
import type { SearchDeps } from './types.ts';

export type { SearchDeps } from './types.ts';

export function searchFeature({ service, ...deps }: SearchDeps): FeatureModule {
  return {
    id: 'search',
    routes: [
      {
        pattern: '/search',
        topLevel: true,
        section: 'search',
        touchLight: 'section',
        stage: { tableTop: 270 },
        load: (ctx) =>
          Promise.all([import('./search-screen.tsx'), service()]).then(([screen, search]) =>
            screen.searchScreen(deps, search, ctx.ui.mode.get()),
          ),
        stale: (ctx) => ctx.services.across?.missing() === true,
      },
    ],
  };
}
