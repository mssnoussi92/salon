// Live TV (US-19, US-67; 05 §4.6, screen S10): one FeatureModule with the Live TV tab's routes (03
// §3.6: `#/live`, `#/live/c/:catId`, with `?acc=` for another saved account's category, ADR-0020
// §12.2), both top-level in the header's Live TV section (UI-07), so Back goes to Home (05 §5.2
// row 9). The screen is a lazy chunk (04 B7), the look its device draws (./views.ts): this entry stays in
// the first download, so it holds the route table and what one visit hands the next. With two or more
// saved accounts the route's load also waits for the lists across the accounts, the root's lazy chunk.
import type { AppContext, FeatureModule } from '../../shell/types.ts';
import { loadSalon, type HostShared } from './salon-part.ts';
import type { LiveDeps } from './types.ts';
import { viewOf } from './views.ts';

export type {
  GroupedLists,
  LiveAccount,
  LiveAccounts,
  LiveDeps,
  LiveSession,
  SalonLive,
} from './types.ts';
/** Grouped Live TV's zap lists and their rows (US-67b): the root's, for other sources and the player. */
export { createGroupedZapLists, type GroupedZapLists } from './zap-rows.ts';
/** The live banner's now/next (US-23b): the PlaybackController's `nowNext`, bound by the root. */
export { channelProgrammes } from './banner-programme.ts';

/** The Live TV feature: `/live` opens on the remembered or first category, `/live/c/:catId` on that one. */
export function liveFeature(deps: LiveDeps): FeatureModule {
  const shared: HostShared = { ...deps, visit: null, lists: null, salon: null, chosen: null };
  const { accounts } = deps;
  const load = async (ctx: AppContext) => {
    const look = viewOf(ctx.ui.mode.get());
    // Salon's own categories (US-72): the TV's look doesn't draw them yet.
    const isTv = ctx.ui.mode.get() === 'tv';
    const [lists, salon] = await Promise.all([
      accounts?.lists(),
      isTv ? null : loadSalon(accounts?.salon),
      look.load(),
    ]);
    shared.lists = lists ?? null;
    shared.salon ??= salon;
    const parts = look.views.get();
    if (parts === null) throw new Error('Live TV has no look');
    return parts.liveScreen(shared, viewOf);
  };
  /** Loaded without the lists: a second account was saved since, or their chunk didn't load. */
  const stale = (): boolean => shared.lists === null && accounts?.several() === true;
  /** The accounts' view changed (US-69): Live TV opens as on a first visit. */
  const forget = (): void => {
    shared.visit = null;
    shared.chosen = null;
  };
  const route = {
    topLevel: true,
    section: 'live',
    stage: { tableTop: 376 },
    touchLight: 'section',
    load,
    stale,
  } as const;
  return {
    id: 'live',
    routes: [
      { pattern: '/live', ...route, forget },
      { pattern: '/live/c/:catId', ...route },
    ],
  };
}
