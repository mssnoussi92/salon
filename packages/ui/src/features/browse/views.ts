// Movies' and Series' looks (UI-15), each a chunk of its own with its stylesheet: the TV's (UI-21), and the
// page of the phone, the Fold and the laptop. A device loads the one it draws, which brings the screen
// with it, as Live TV's (../live/views.ts). The model of several accounts together is a chunk too: with
// one account it is never asked for.
import { lazyPart } from '../../shell/lazy-part.ts';
import type { BrowseLook, BrowseParts, ViewOf } from './browse-root.tsx';

const look = (fetch: () => Promise<BrowseParts>): BrowseLook => lazyPart(fetch);

const page = look(() =>
  import('./page-browse.tsx').then((m) => ({ View: m.PageBrowse, browseScreen: m.browseScreen })),
);
const tv = look(() =>
  import('./browse-screen.tsx').then((m) => ({ View: m.TvBrowse, browseScreen: m.browseScreen })),
);

/** ./grouped-model.ts. */
export const several = lazyPart(() => import('./grouped-model.ts'));

/** ./own-list.ts: Salon's own categories (US-72, UI-22), a chunk of its own too. */
export const ownList = lazyPart(() => import('./own-list.ts'));

export const viewOf: ViewOf = (mode) => (mode === 'tv' ? tv : page);
