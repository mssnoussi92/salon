// What the first download has of the TV's frame (UI-13b): the import of the rest, the chunk tv-frame.tsx.
// A phone and a laptop never load it. On the TV a screen waits for it (navigation.ts `around`), so nothing
// moves when it comes.
import { lazyPart } from '../lazy-part.ts';

const part = lazyPart(() => import('./tv-frame.tsx'));

/** The chunk's view once it is there. */
export const tvFrame = part.views;

export const loadTvFrame = part.load;
