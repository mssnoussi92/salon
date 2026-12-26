// Movies' and Series' looks (UI-15), each a chunk of its own with its stylesheet: the TV's (UI-21), and the
// page of the phone, the Fold and the laptop. A device loads the one it draws, which brings the screen
// with it, as Live TV's (../live/views.ts).
import { lazyPart } from '../../shell/lazy-part.ts';
import type { BrowseLook, BrowseParts, ViewOf } from './browse-root.tsx';

const look = (fetch: () => Promise<BrowseParts>): BrowseLook => lazyPart(fetch);

const page = look(() =>
  import('./page-browse.tsx').then((m) => ({ View: m.PageBrowse, browseScreen: m.browseScreen })),
);
const tv = look(() =>
  import('./browse-screen.tsx').then((m) => ({ View: m.TvBrowse, browseScreen: m.browseScreen })),
);

export const viewOf: ViewOf = (mode) => (mode === 'tv' ? tv : page);
