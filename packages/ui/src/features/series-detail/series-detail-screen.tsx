// Series detail (S13; US-33, US-34, US-39, US-40; 05 §4.9). The model is one, whatever the device
// (series-detail-model.ts); its look is the TV's or the page's (views.ts), as the film page's is.
import { useEffect } from 'preact/hooks';
import { accountScreen } from '../../shell/account-page.tsx';
import { useUiMode } from '../../shell/context.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { createSeriesDetailModel, type SeriesDetailModel } from './series-detail-model.ts';
import type { Handoff, SeriesDetailDeps } from './types.ts';
import { viewOf } from './views.ts';

function SeriesDetailView({ model }: ScreenProps<SeriesDetailModel>) {
  const part = viewOf(useUiMode());
  const views = useStore(part.views);
  useEffect(() => {
    // One that doesn't come is asked for again when a series opens next (lazy-part.ts).
    if (views === null) part.load().catch(() => undefined);
  }, [part, views]);
  return views === null ? null : <views.View model={model} />;
}

/** S13 for one feature instance. */
export function seriesDetailScreen(deps: SeriesDetailDeps, handoff: Handoff): ScreenModule {
  return accountScreen({
    inUse: deps.session.active,
    createModel: (ctx, params, active) =>
      createSeriesDetailModel(ctx, { ...deps, session: { active } }, handoff, params),
    View: SeriesDetailView,
  });
}
