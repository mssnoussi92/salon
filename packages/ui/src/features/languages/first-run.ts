// The way into the first-run language step (US-63a; PRD US-63 AC1, US-04 AC7; ADR-0019 §4; 05
// §4.17): once an account is saved and its session opened, the step opens when the provider host
// has no content-language choice yet, else Home. In the first download: the login (and, from
// US-04, the check card) calls it, so it holds no screen.
import type { ContentLanguageService } from '@salon/core/app';

/** "What does your family watch?" (03 §3.6: `#/languages`). */
export const LANGUAGES_PATH = '/languages';

/**
 * Home's route, as `features/home` registers it (`HOME_PATH`). Written here, not imported: the
 * step's lazy chunk then shares no module with Home's entry, which stays whole in the first
 * download (04 B7).
 */
export const HOME_ROUTE = '/home';

/**
 * Where the app goes after **Save account** (US-63 AC1): `/languages` when the active host's
 * choices, once read (`ready()` never rejects), hold no selection; `/home` when they do (a second
 * account, or a replacement on the same host). Without the service (a test's shell), Home. The
 * caller starts a new stack there: `navigation.reset(await pathAfterAccountSaved(languages))`.
 */
export async function pathAfterAccountSaved(
  languages: ContentLanguageService | undefined,
): Promise<string> {
  if (languages === undefined) return HOME_ROUTE;
  await languages.ready();
  return languages.selection.get() === null ? LANGUAGES_PATH : HOME_ROUTE;
}
