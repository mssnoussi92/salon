// The film's page on the TV (UI-16; ./tv-film.tsx), a chunk that only the TV asks for: with the screen's own
// (./index.ts), or when that layout is chosen in Settings.
import { lazyPart } from '../../shell/lazy-part.ts';

export const tvFilm = lazyPart(() => import('./tv-film.tsx'));
