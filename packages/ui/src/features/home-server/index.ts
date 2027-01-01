// The home server's address (AND-03; ADR-0021 §3.4; 05 §4.12.5): the page where the person types it, on
// the Android app alone. It is a page behind a Settings row, as Content languages is, and what needs the
// server and has none leads to it. Its words are in the Android app's catalogues only (i18n/en.ts).
import type { ScreenModule } from '../../shell/types.ts';
import type { HomeServerAddress } from './types.ts';

export type { HomeServerAddress, ServerOutcome } from './types.ts';

/** Its loader, a lazy chunk, for `settingsFeature({ pages: { homeserver } })`. */
export const homeServerPage = (server: HomeServerAddress) => (): Promise<ScreenModule> =>
  import('./server-screen.tsx').then((m) => m.serverScreen(server));
