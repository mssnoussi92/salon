// Home's two looks, each a chunk of its own with its stylesheet (UI-14): the TV's, and the page of the
// phone, the Fold and the laptop. A device loads the one it draws, beside the model's chunk.
import type { UiMode } from '@salon/core/ports';
import { lazyPart } from '../../shell/lazy-part.ts';

const tv = lazyPart(() => import('./tv-home.tsx').then((m) => ({ View: m.TvHome })));
const page = lazyPart(() => import('./page-home.tsx').then((m) => ({ View: m.PageHome })));

export const viewOf = (mode: UiMode): typeof tv | typeof page => (mode === 'tv' ? tv : page);
