// What the first download has of the laptop's frame (UI-13b): the import of the rest, the chunk
// desktop-stage.tsx. A TV and a phone never load it. On the laptop a screen waits for it
// (navigation.ts `around`), so nothing moves when it comes.
import { lazyPart } from '../lazy-part.ts';

const part = lazyPart(() => import('./desktop-stage.tsx'));

/** The chunk's view once it is there. */
export const desktopStage = part.views;

export const loadDesktopStage = part.load;
