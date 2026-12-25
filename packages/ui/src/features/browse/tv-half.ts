// The TV's half of Movies and Series (UI-21; ./tv-browse.tsx), a chunk that only the TV's layout asks for:
// with the screen's own (./index.ts), or when that layout is chosen in Settings (./browse-screen.tsx).
import { lazyPart } from '../../shell/lazy-part.ts';

export const tvHalf = lazyPart(() => import('./tv-browse.tsx'));
