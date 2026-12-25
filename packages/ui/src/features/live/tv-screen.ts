// Live TV on the TV's stage (UI-21), a chunk that only a TV asks for (./views.ts): the screen, with the
// TV's half in it. One chunk over the screen's own, so the first download names it and nothing more.
import { h } from 'preact';
import { TvLiveView } from './live-screen.tsx';
import * as tv from './tv-live.tsx';
import type { LiveLook } from './views.ts';

export const TvLive: LiveLook = ({ host }) => h(TvLiveView, { host, tv });
