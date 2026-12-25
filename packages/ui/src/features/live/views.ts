// Live TV's two looks (UI-17), each a chunk of its own with its stylesheet: the TV's, on its stage (UI-21)
// or as it was, and the page of the phone, the Fold and the laptop. A device loads the one it draws,
// beside the model's chunk (./live-root.tsx).
import type { UiMode } from '@salon/core/ports';
import type { ComponentType } from 'preact';
import { lazyPart } from '../../shell/lazy-part.ts';
import type { LiveHost } from './live-host.ts';

/** A look of the screen, over either model. */
export type LiveLook = ComponentType<{ readonly host: LiveHost }>;

const look = (fetch: () => Promise<LiveLook>) => lazyPart(async () => ({ View: await fetch() }));

const page = look(() => import('./page-live.tsx').then((m) => m.PageLive));
const tv = look(() => import('./live-screen.tsx').then((m) => m.TvPlain));
const stage = look(() => import('./tv-screen.ts').then((m) => m.TvLive));

export const viewOf = (mode: UiMode, tvStage: boolean): typeof page =>
  mode !== 'tv' ? page : tvStage ? stage : tv;
