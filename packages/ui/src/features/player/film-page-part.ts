// The upright Fold's second page of a film or an episode (./film-page.tsx), in a chunk of its own: only an
// unfolded Fold held upright asks for it, beside the picture, which never waits for it.
import { lazyPart } from '../../shell/lazy-part.ts';

export const filmPagePart = lazyPart(() => import('./film-page.tsx'));
