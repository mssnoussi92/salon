// The series page's two looks, each a chunk of its own with its stylesheet (UI-16): the TV's, and the page of
// the phone, the Fold and the laptop. A device loads the one it draws, beside the model's chunk.
import type { UiMode } from '@salon/core/ports';
import { lazyPart } from '../../shell/lazy-part.ts';

const tv = lazyPart(() => import('./tv-series.tsx').then((m) => ({ View: m.TvSeries })));
const page = lazyPart(() => import('./page-series.tsx').then((m) => ({ View: m.PageSeries })));

export const viewOf = (mode: UiMode): typeof tv | typeof page => (mode === 'tv' ? tv : page);
