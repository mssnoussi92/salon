// Home (US-16; 05 §4.5, screen S09): one FeatureModule with `/home`, the header's Home tab (UI-07,
// a top-level section) and where a login lands. The screen is a lazy chunk (04 B7), and so is the look
// its device draws (views.ts), loaded together: this entry stays in the first download, so it holds the
// route and Home's memory alone. The root registers it with the active account, the player's launcher,
// the detail pages and what "All accounts" needs; the library, the catalogue and what the accounts have
// together come through AppServices (CORE-11b, CORE-10, US-69b).
import { acrossAccounts } from '../../shell/account-routes.ts';
import type { FeatureModule } from '../../shell/types.ts';
import type { StartChannelDeps } from './start-channel.ts';
import type { HomeDeps, HomeMemory } from './types.ts';
import { viewOf } from './views.ts';

export type { HomeAccount, HomeAccounts, HomeDeps } from './types.ts';

/** Home: where a login lands, and the root's first screen when a saved account opened (WSK-02). */
export const HOME_PATH = '/home';

export function homeFeature(deps: HomeDeps): FeatureModule {
  // Up next's series details and the channels' programmes, kept while the app runs: Home closes when
  // covered (US-34).
  const memory: HomeMemory = { details: new Map() };
  return {
    id: 'home',
    routes: [
      {
        pattern: HOME_PATH,
        topLevel: true,
        section: 'home',
        stage: { tableTop: 678 },
        touchLight: 'home',
        ...acrossAccounts((ctx) =>
          Promise.all([import('./home-screen.tsx'), viewOf(ctx.ui.mode.get()).load()]).then(
            ([screen]) => screen.homeScreen(deps, memory),
          ),
        ),
      },
    ],
  };
}

/** "When Salon opens: the last channel" (PERS-05): its lazy part (start-channel.ts). */
export const startOnChannel = (deps: StartChannelDeps) =>
  import('./start-channel.ts').then((m) => m.startChannel(deps));
