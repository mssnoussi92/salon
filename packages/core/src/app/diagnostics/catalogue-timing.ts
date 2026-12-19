// Opening a category in the perf log (CORE-14; DIAG-10; PRD §5.1 "Opening a cached category 0.5 s ·
// 1 s, not yet cached 3 s · 6 s"; US-29 AC4 "the first posters appear within 3 s uncached and 1 s
// cached"; 07 §9.6). A CatalogueService that times the lists a screen asks for, and the first image
// shown after one arrived:
// - `category-open`: from `items()` (a screen's `user` request, or one with no priority; background
//   ones are not timed) to the next frame after the list arrived, `cached` from `Cached.origin`. A
//   cached list is all the app's; a list from the network has no split (the worker's fetch time
//   isn't in `Cached`: brief §11). One that fails ends with its code and goes to the last errors;
//   one the screen gave up (its signal aborted) is not an event.
// - `first-posters`: from the same start to the first image shown (`imageShown()`, the root's image
//   pipeline hook) once that list arrived, within FIRST_POSTERS_WAIT_MS; a newer list replaces it.
import { toAppError, type CatalogueKind } from '../../domain/index.ts';
import type { Clock } from '../../ports/index.ts';
import type { CatalogueService } from '../catalogue.ts';
import type { DiagnosticsService } from './diagnostics-service.ts';

/** A list whose first image hasn't come by then has none worth timing (a channel list without logos). */
export const FIRST_POSTERS_WAIT_MS = 15_000;

export interface CatalogueTimingDeps {
  readonly diagnostics: Pick<DiagnosticsService, 'recordSpan' | 'recordError'>;
  readonly clock: Pick<Clock, 'monotonic'>;
  /** Runs `fn` at the next frame (`requestAnimationFrame`): the list is on screen. Default: at once. */
  readonly frame?: (fn: () => void) => void;
}

export interface CatalogueTiming {
  /** The same service, its `items()` timed. */
  wrap(catalogue: CatalogueService): CatalogueService;
  /** An image was shown (a poster, a still, a logo): it may end a `first-posters` span. */
  imageShown(): void;
}

interface Opening {
  readonly kind: CatalogueKind;
  readonly id: string;
  readonly start: number;
  /** The list arrived; from then the first image shown ends the span. */
  listed: boolean;
  cached?: boolean;
}

export function createCatalogueTiming(deps: CatalogueTimingDeps): CatalogueTiming {
  const { diagnostics, clock } = deps;
  const frame = deps.frame ?? ((fn: () => void) => fn());
  /** The newest list asked for, until its first image or FIRST_POSTERS_WAIT_MS. */
  let opening: Opening | undefined;

  const timed = (
    kind: CatalogueKind,
    id: string,
    signal: AbortSignal | undefined,
    asked: ReturnType<CatalogueService['items']>,
  ): void => {
    const open: Opening = { kind, id, start: clock.monotonic(), listed: false };
    opening = open;
    asked.then(
      (list) => {
        open.listed = true;
        open.cached = list.origin === 'cache';
        const cached = open.cached;
        frame(() =>
          diagnostics.recordSpan({
            type: 'category-open',
            start: open.start,
            end: clock.monotonic(),
            kind,
            id,
            cached,
          }),
        );
      },
      (caught: unknown) => {
        if (opening === open) opening = undefined;
        if (signal?.aborted === true) return;
        const error = toAppError(caught, 'load-category');
        diagnostics.recordSpan({
          type: 'category-open',
          start: open.start,
          end: clock.monotonic(),
          kind,
          id,
          outcome: error.code,
        });
        diagnostics.recordError(error);
      },
    );
  };

  return {
    wrap(catalogue) {
      return {
        categories: (kind, o) => catalogue.categories(kind, o),
        items(kind, categoryId, o) {
          const asked = catalogue.items(kind, categoryId, o);
          const priority = o?.priority;
          if (priority === undefined || priority === 'user') {
            timed(kind, categoryId, o?.signal, asked);
          }
          return asked;
        },
        movieDetail: (id, o) => catalogue.movieDetail(id, o),
        seriesDetail: (id, o) => catalogue.seriesDetail(id, o),
        nowNext: (channels, o) => catalogue.nowNext(channels, o),
        onRevalidated: (listener) => catalogue.onRevalidated(listener),
      };
    },
    imageShown() {
      const open = opening;
      if (open === undefined || !open.listed) return;
      opening = undefined;
      const end = clock.monotonic();
      if (end - open.start > FIRST_POSTERS_WAIT_MS) return;
      diagnostics.recordSpan({
        type: 'first-posters',
        start: open.start,
        end,
        kind: open.kind,
        id: open.id,
        ...(open.cached === undefined ? {} : { cached: open.cached }),
      });
    },
  };
}
