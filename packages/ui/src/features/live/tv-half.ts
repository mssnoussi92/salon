// The TV's half of Live TV (UI-21; ./tv-live.tsx), a chunk that only the TV's layout asks for: with the
// screen's own (./index.ts), or when that layout is chosen in Settings (./live-screen.tsx).
import { lazyPart } from '../../shell/lazy-part.ts';

export const tvHalf = lazyPart(() => import('./tv-live.tsx'));
