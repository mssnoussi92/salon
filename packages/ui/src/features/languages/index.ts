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

export { LANGUAGES_PATH, pathAfterAccountSaved } from './first-run.ts';

export function languagesFeature(): FeatureModule {
  return {
    id: 'languages',
    routes: [
      {
        pattern: LANGUAGES_PATH,
        load: () => import('./languages-screen.tsx').then((m) => m.languagesScreen),
      },
    ],
  };
}

/** Settings → Content languages (US-63b), the step's chunk, for `settingsFeature({ pages })`. */
export const languagesSettingsPage = (): Promise<ScreenModule> =>
  import('./languages-screen.tsx').then((m) => m.languagesSettingsScreen);
