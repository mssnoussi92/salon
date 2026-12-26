// The film page's two looks, each a chunk of its own with its stylesheet (UI-16): the TV's, and the page of
// the phone, the Fold and the laptop. A device loads the one it draws, beside the model's chunk.
import type { UiMode } from '@salon/core/ports';
import { lazyPart } from '../../shell/lazy-part.ts';

const tv = lazyPart(() => import('./tv-film.tsx').then((m) => ({ View: m.TvFilm })));
const page = lazyPart(() => import('./page-film.tsx').then((m) => ({ View: m.PageFilm })));

export const viewOf = (mode: UiMode): typeof tv | typeof page => (mode === 'tv' ? tv : page);
