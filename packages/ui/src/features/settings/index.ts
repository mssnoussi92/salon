// Settings (UI-08; 05 §4.12, screens S17 and S19): one FeatureModule with Settings at `/settings`, a
// top-level section (the header's Settings tab, UI-07; Home's tile, US-16), About at `/about` (03
// §3.6; Welcome links it, US-01), About's Open-source licences at `/about/licences` when the root
// gives the build's list (US-54), and the routes of the pages other items build behind its
// rows, each registered only when the root hands that page in (`SettingsDeps.pages`). The screens
// are lazy chunks (04 B7): this entry stays in the first download, so it holds the route table.
import type { FeatureModule, RouteDef } from '../../shell/types.ts';
import {
  ABOUT_PATH,
  LICENCES_PATH,
  PAGE_PATHS,
  SECTION_PATH,
  SERVER_PATH,
  SETTINGS_PATH,
} from './paths.ts';
import type { SettingsDeps, SettingsPages, SettingsShared } from './types.ts';

export type { SettingsData, SettingsDeps, SettingsPages, StartScreen } from './types.ts';
export { ABOUT_PATH, SERVER_PATH, SETTINGS_PATH };

/** Two panes under a wall that explains the row in hand (05 §3.2, §4.12). */
const SETTINGS_STAGE = { tableTop: 376 } as const;

export function settingsFeature({ data, salon, ...deps }: SettingsDeps): FeatureModule {
  const shared: SettingsShared = { ...deps, known: null, knownLicences: null, knownFilms: false };
  const pages: SettingsPages = deps.pages ?? {};
  const contributed: RouteDef[] = [];
  const ids = [
    'tracks',
    'languages',
    'diagnostics',
    ...(import.meta.env.SALON_ANDROID ? (['homeserver'] as const) : []),
  ] as const;
  for (const id of ids) {
    const load = pages[id];
    if (load !== undefined)
      contributed.push({ pattern: PAGE_PATHS[id], touchLight: 'section', load });
  }
  if (deps.licences !== undefined) {
    // In Settings' chunk: About opens it, and its list is a file of the build read when it opens.
    contributed.push({
      pattern: LICENCES_PATH,
      touchLight: 'section',
      load: () => import('./settings-screen.tsx').then((m) => m.licencesScreen(shared)),
    });
  }
  /** Data and privacy's actions come with the screen: neither is in the first download. */
  const load: RouteDef['load'] = () =>
    Promise.all([import('./settings-screen.tsx'), data?.(), salon?.()]).then(
      ([m, actions, chosen]) => {
        if (actions !== undefined) shared.data = actions;
        if (chosen == null) delete shared.salon;
        else shared.salon = chosen;
        return m.settingsScreen(shared);
      },
    );
  return {
    id: 'settings',
    routes: [
      {
        pattern: SETTINGS_PATH,
        topLevel: true,
        section: 'settings',
        touchLight: 'section',
        stage: SETTINGS_STAGE,
        load,
      },
      {
        pattern: ABOUT_PATH,
        touchLight: 'section',
        load: () => import('./settings-screen.tsx').then((m) => m.aboutScreen(shared)),
      },
      ...contributed,
      // After the pages whose address it would take: the first that matches is the one (03 §3.6).
      { pattern: SECTION_PATH, touchLight: 'section', stage: SETTINGS_STAGE, load },
    ],
  };
}
