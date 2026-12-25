// Live TV on the TV's stage (UI-21), a chunk that only a TV asks for (./views.ts): the screen, with the
// TV's half in it. One chunk over the screen's own, so the first download names it and nothing more.
import { h } from 'preact';
import type { LiveParts } from './live-root.tsx';
import { TvLiveView } from './live-screen.tsx';
import * as tv from './tv-live.tsx';

export const TvLive: LiveParts['View'] = ({ host }) => h(TvLiveView, { host, tv });

export { liveScreen } from './live-root.tsx';
