// Movies and Series on the TV's stage (UI-21), a chunk that only a TV asks for (./index.ts): the screen,
// with the TV's half in it. One chunk over the screen's own, so the first download names it and nothing more.
import type { ScreenModule } from '../../shell/types.ts';
import { browseScreen as screen } from './browse-screen.tsx';
import * as tv from './tv-browse.tsx';
import type { BrowseSection, BrowseShared } from './types.ts';

export const browseScreen = (shared: BrowseShared, section: BrowseSection): ScreenModule =>
  screen(shared, section, tv);
