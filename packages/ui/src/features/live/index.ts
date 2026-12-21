// Live TV (US-19; 05 §4.6, screen S10): one FeatureModule with the Live TV tab's routes (03 §3.6:
// `#/live`, `#/live/c/:catId`), both top-level in the header's Live TV section (UI-07), so Back
// goes to Home (05 §5.2 row 9). The screen is a lazy chunk (04 B7): this entry stays in the first
// download, so it holds the route table and what one visit hands the next.
import type { FeatureModule } from '../../shell/types.ts';
import type { LiveDeps, LiveShared } from './types.ts';

export type { LiveAccount, LiveDeps, LiveSession } from './types.ts';
/** The live banner's now/next (US-23b): the PlaybackController's `nowNext`, bound by the root. */
export { channelProgrammes } from './now-next.ts';

/** The Live TV feature: `/live` opens on the remembered or first category, `/live/c/:catId` on that one. */
export function liveFeature(deps: LiveDeps): FeatureModule {
  const shared: LiveShared = { ...deps, visit: null };
  const load = () => import('./live-screen.tsx').then((m) => m.liveScreen(shared));
  /** The accounts' view changed (US-69): Live TV opens as on a first visit. */
  const forget = (): void => {
    shared.visit = null;
  };
  return {
    id: 'live',
    routes: [
      { pattern: '/live', topLevel: true, section: 'live', load, forget },
      { pattern: '/live/c/:catId', topLevel: true, section: 'live', load },
    ],
  };
}
