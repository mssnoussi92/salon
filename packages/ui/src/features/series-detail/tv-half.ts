// The series' page on the TV (UI-16; ./tv-series.tsx), a chunk that only the TV asks for: with the screen's
// own (./index.ts), or when that layout is chosen in Settings.
import { lazyPart } from '../../shell/lazy-part.ts';

export const tvSeries = lazyPart(() => import('./tv-series.tsx'));
