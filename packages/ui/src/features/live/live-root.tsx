// Live TV (S10, `#/live`; US-19, US-67; 05 §4.6), whatever the device: the model is one
// (./live-host.ts), its look is the TV's or the page's (./views.ts), whose chunk the route loaded and
// which brought this one. Another look chosen in Settings (US-15) loads its own here, over the same model: the category and
// the list stay.
import type { UiMode } from '@salon/core/ports';
import type { ComponentType } from 'preact';
import { useEffect } from 'preact/hooks';
import { useUiMode } from '../../shell/context.ts';
import type { lazyPart } from '../../shell/lazy-part.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { ScreenModule } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { createLiveHost, type LiveHost } from './live-host.ts';
import type { LiveShared } from './types.ts';

/** What a look's chunk has: the look, over either model, and the screen. */
export interface LiveParts {
  readonly View: ComponentType<{ readonly host: LiveHost }>;
  readonly liveScreen: (shared: LiveShared, viewOf: ViewOf) => ScreenModule;
}

export type LiveLook = ReturnType<typeof lazyPart<LiveParts>>;
export type ViewOf = (mode: UiMode, tvStage: boolean) => LiveLook;

function LiveView(props: {
  readonly host: LiveHost;
  readonly tvStage: boolean;
  readonly viewOf: ViewOf;
}) {
  const { host, tvStage, viewOf } = props;
  const part = viewOf(useUiMode(), tvStage);
  const views = useStore(part.views);
  useEffect(() => {
    // One that doesn't come is asked for again when Live TV opens next (shell/lazy-part.ts).
    if (views === null) part.load().catch(() => undefined);
  }, [part, views]);
  return views === null ? null : <views.View host={host} />;
}

/** S10 for one feature instance; `viewOf` is the first download's (./views.ts). */
export function liveScreen(shared: LiveShared, viewOf: ViewOf): ScreenModule {
  return defineScreen({
    createModel: (ctx, params) => createLiveHost(ctx, shared, params),
    View: ({ model }) => (
      <LiveView host={model} tvStage={shared.tvStage === true} viewOf={viewOf} />
    ),
  });
}
