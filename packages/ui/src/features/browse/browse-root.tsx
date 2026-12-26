// Movies and Series (S11; US-26, US-32; 05 §4.7), whatever the device, as Live TV (../live/live-root.tsx):
// the model is one (./browse-host.ts), its look is the TV's or the page's (./views.ts), whose chunk the
// route loaded and which brought this one. Another look chosen in Settings (US-15) loads its own here,
// over the same model: the category, the order and the list stay. With several accounts the
// route loaded their model too (./grouped-model.ts).
import type { UiMode } from '@salon/core/ports';
import type { ComponentType } from 'preact';
import { useEffect } from 'preact/hooks';
import { useUiMode } from '../../shell/context.ts';
import type { lazyPart } from '../../shell/lazy-part.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { ScreenModule } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { createBrowseHost, type BrowseHost, type BrowseSalon } from './browse-host.ts';
import type { BrowseSection, BrowseShared } from './types.ts';

/** What a look's chunk has: the look, over either model, and the screen. */
export interface BrowseParts {
  readonly View: ComponentType<{ readonly host: BrowseHost }>;
  readonly browseScreen: typeof browseScreen;
}

export type BrowseLook = ReturnType<typeof lazyPart<BrowseParts>>;
/** The accounts' model (./grouped-model.ts): null in `views` before several accounts asked for it. */
export type SeveralModel = ReturnType<typeof lazyPart<typeof import('./grouped-model.ts')>>;
export type ViewOf = (mode: UiMode) => BrowseLook;

function BrowseView({ host, viewOf }: { readonly host: BrowseHost; readonly viewOf: ViewOf }) {
  const part = viewOf(useUiMode());
  const views = useStore(part.views);
  useEffect(() => {
    // One that doesn't come is asked for again when the section opens next (shell/lazy-part.ts).
    if (views === null) part.load().catch(() => undefined);
  }, [part, views]);
  return views === null ? null : <views.View host={host} />;
}

/** S11 for one section of one feature instance; `viewOf` is the first download's (./views.ts). */
export function browseScreen(
  shared: BrowseShared,
  section: BrowseSection,
  viewOf: ViewOf,
  several: SeveralModel,
  salon: () => BrowseSalon | null,
): ScreenModule {
  return defineScreen({
    createModel: (ctx, params) =>
      createBrowseHost(
        ctx,
        shared,
        section,
        params,
        several.views.get()?.createGroupedModel ?? null,
        salon(),
      ),
    View: ({ model }) => <BrowseView host={model} viewOf={viewOf} />,
  });
}
