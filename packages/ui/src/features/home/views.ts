// Home's two looks, each a chunk of its own with its stylesheet (UI-14): the TV's, and the page of the
// phone, the Fold and the laptop. A device loads the one it draws, beside the model's chunk.
import type { UiMode } from '@salon/core/ports';
import type { ComponentType } from 'preact';
import { lazyPart } from '../../shell/lazy-part.ts';
import type { HomeModel } from './home-model.ts';

export interface HomeLook {
  readonly View: ComponentType<{
    readonly model: HomeModel;
    /** On the TV, which shows one row at a time: whether it is the first. */
    readonly onFirstRow: (first: boolean) => void;
  }>;
}

const tv = lazyPart<HomeLook>(() => import('./tv-home.tsx').then((m) => ({ View: m.TvHome })));
const page = lazyPart<HomeLook>(() =>
  import('./page-home.tsx').then((m) => ({ View: m.PageHome })),
);

export const viewOf = (mode: UiMode): typeof tv => (mode === 'tv' ? tv : page);
