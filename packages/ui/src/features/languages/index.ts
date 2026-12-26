// "What does your family watch?" (US-63a; PRD US-63; ADR-0019 §4; 05 §4.17, screen S20): one
// FeatureModule with the first-run step at `/languages`, a lazy chunk (04 B7). It reads the
// ContentLanguageService (CORE-18b) and the CatalogueService (CORE-10) through AppServices, so the
// root registers it with nothing. This entry stays in the first download: the route and the way
// in, `pathAfterAccountSaved`, which the login calls after the first save (US-04's check card
// takes it over); and the Settings variant's loader (US-63b), which Settings registers at
// `/settings/languages` (`SettingsPages.languages`, UI-08). The rails' category options (US-48,
// `category-options.tsx`) are imported by the Live TV and browse screens' own chunks.
import type { FeatureModule, ScreenModule } from '../../shell/types.ts';
import { LANGUAGES_PATH } from './first-run.ts';
import type { LoadLanguageServers } from './servers.ts';

export type { LanguageServers, LoadLanguageServers } from './servers.ts';
export { LANGUAGES_PATH, pathAfterAccountSaved } from './first-run.ts';

export function languagesFeature(): FeatureModule {
  return {
    id: 'languages',
    routes: [
      {
        pattern: LANGUAGES_PATH,
        touchLight: 'section',
        load: () => import('./languages-screen.tsx').then((m) => m.languagesScreen),
      },
    ],
  };
}

/**
 * Settings → Content languages (US-63b), the step's chunk, for `settingsFeature({ pages })`. With
 * two or more saved accounts it waits for `servers` too, every saved server's choices (US-68), so
 * the chooser is there from the first paint.
 */
export const languagesSettingsPage = (servers?: LoadLanguageServers) => (): Promise<ScreenModule> =>
  Promise.all([import('./languages-screen.tsx'), servers?.()]).then(([m]) =>
    m.languagesSettingsScreen(servers),
  );
