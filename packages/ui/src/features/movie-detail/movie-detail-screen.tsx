// Film detail (S12; US-27, US-28, US-39, US-40, US-45; 05 §4.8). The model is one, whatever the device
// (movie-detail-model.ts); its look is the TV's or the page's (views.ts), whose chunk the route loaded with
// this one. Another look chosen in Settings loads its own here.
import { useEffect } from 'preact/hooks';
import { accountScreen } from '../../shell/account-page.tsx';
import { useUiMode } from '../../shell/context.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { createMovieDetailModel, type MovieDetailModel } from './movie-detail-model.ts';
import type { Handoff, MovieDetailDeps } from './types.ts';
import { viewOf } from './views.ts';

function MovieDetailView({ model }: ScreenProps<MovieDetailModel>) {
  const part = viewOf(useUiMode());
  const views = useStore(part.views);
  useEffect(() => {
    // One that doesn't come is asked for again when a film opens next (lazy-part.ts).
    if (views === null) part.load().catch(() => undefined);
  }, [part, views]);
  return views === null ? null : <views.View model={model} />;
}

/** S12 for one feature instance. */
export function movieDetailScreen(deps: MovieDetailDeps, handoff: Handoff): ScreenModule {
  return accountScreen({
    inUse: deps.session.active,
    createModel: (ctx, params, active) =>
      createMovieDetailModel(ctx, { ...deps, session: { active } }, handoff, params),
    View: MovieDetailView,
  });
}
