// Live TV's looks (UI-17), each a chunk of its own with its stylesheet: the TV's (UI-21), and the page of
// the phone, the Fold and the laptop. A device loads the one it draws. Each brings the screen with it
// (./live-root.tsx): a lazy chunk for the screen alone would cut what it shares with other screens finer,
// and theirs would grow.
import { lazyPart } from '../../shell/lazy-part.ts';
import type { LiveLook, LiveParts, ViewOf } from './live-root.tsx';

const look = (fetch: () => Promise<LiveParts>): LiveLook => lazyPart(fetch);

const page = look(() =>
  import('./page-live.tsx').then((m) => ({ View: m.PageLive, liveScreen: m.liveScreen })),
);
const tv = look(() =>
  import('./live-screen.tsx').then((m) => ({ View: m.TvLive, liveScreen: m.liveScreen })),
);

export const viewOf: ViewOf = (mode) => (mode === 'tv' ? tv : page);
