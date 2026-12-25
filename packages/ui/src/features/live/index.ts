// Live TV (US-19, US-67; 05 §4.6, screen S10): one FeatureModule with the Live TV tab's routes (03
// §3.6: `#/live`, `#/live/c/:catId`, with `?acc=` for another saved account's category, ADR-0020
// §12.2), both top-level in the header's Live TV section (UI-07), so Back goes to Home (05 §5.2
// row 9). The screen is a lazy chunk (04 B7): this entry stays in the first download, so it holds
// the route table and what one visit hands the next. With two or more saved accounts the route's
// load also waits for the lists across the accounts, the root's lazy chunk.
import type { AppContext, FeatureModule } from '../../shell/types.ts';
import type { LiveDeps, LiveShared } from './types.ts';

export type { GroupedLists, LiveAccount, LiveAccounts, LiveDeps, LiveSession } from './types.ts';
/** Grouped Live TV's zap lists and their rows (US-67b): the root's, for other sources and the player. */
export { createGroupedZapLists, type GroupedZapLists } from './zap-rows.ts';
/** The live banner's now/next (US-23b): the PlaybackController's `nowNext`, bound by the root. */
export { channelProgrammes } from './banner-programme.ts';

/** What only the TV's stage loads (UI-21). A failure is caught outside it (04 B7). */
const tvHalf = async () => await import('./tv-live.tsx');

/** The Live TV feature: `/live` opens on the remembered or first category, `/live/c/:catId` on that one. */
export function liveFeature(deps: LiveDeps): FeatureModule {
  const shared: LiveShared = { ...deps, visit: null, lists: null };
  const { accounts } = deps;
  const load = (app: AppContext) =>
    Promise.all([
      import('./live-screen.tsx'),
      accounts?.lists(),
      // Without its half, or once switched to TV, the screen draws its list as the others do.
      deps.tvStage === true && app.ui.mode.get() === 'tv' ? tvHalf().catch(() => null) : null,
    ]).then(([m, lists, tv]) => {
      shared.lists = lists ?? null;
      return m.liveScreen(shared, tv);
    });
  /** Loaded without the lists: a second account was saved since, or their chunk didn't load. */
  const stale = (): boolean => shared.lists === null && accounts?.several() === true;
  /** The accounts' view changed (US-69): Live TV opens as on a first visit. */
  const forget = (): void => {
    shared.visit = null;
  };
  return {
    id: 'live',
    routes: [
      { pattern: '/live', topLevel: true, section: 'live', load, stale, forget },
      { pattern: '/live/c/:catId', topLevel: true, section: 'live', load, stale },
    ],
  };
}
