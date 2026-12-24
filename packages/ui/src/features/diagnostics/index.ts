// Diagnostics (US-52a, US-52b; PRD US-52; 05 §4.13, S18): what the composition root takes from this
// feature. In the first download, so it holds only the lazy page's loader.
// - `diagnosticsPage(deps)`: Settings → About this device → Diagnostics, for
//   `SettingsPages.diagnostics` (UI-08 registers `/diagnostics` and shows the row). It reads
//   CORE-14's DiagnosticsService and the facts only the root knows (DiagnosticsPageDeps).
import type { ScreenModule } from '../../shell/types.ts';
import type { DiagnosticsPageDeps } from './types.ts';

export type { DeviceReport, DiagnosticsPageDeps, DiagnosticsRules } from './types.ts';

/** The page's lazy chunk (04 B7), for `settingsFeature({ pages: { diagnostics } })`. */
export function diagnosticsPage(deps: DiagnosticsPageDeps): () => Promise<ScreenModule> {
  return () => import('./diagnostics-screen.tsx').then((m) => m.diagnosticsScreen(deps));
}
