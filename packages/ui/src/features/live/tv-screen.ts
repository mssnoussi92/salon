// Live TV on the TV's stage (UI-21), a chunk that only a TV asks for (./index.ts): the screen, with the
// TV's half in it. One chunk over the screen's own, so the first download names it and nothing more.
import type { ScreenModule } from '../../shell/types.ts';
import { liveScreen as screen } from './live-screen.tsx';
import * as tv from './tv-live.tsx';
import type { LiveShared } from './types.ts';

export const liveScreen = (shared: LiveShared): ScreenModule => screen(shared, tv);
