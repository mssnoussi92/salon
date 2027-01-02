// The DOM side of the perf log (CORE-14; DIAG-10; PRD §1.4 M1, US-29 AC4): what the core can't see,
// as wrappers around what the root hands the shell, so no screen changes.
//   - `watchImages`: each image the pipeline loads tells the catalogue timing, whose first one after
//     a category's list arrived ends `first-posters`.
//   - `homeReadyKeeper`: the first screen the shell gives the focus to, when it is Home, ends
//     `home-ready` at the next frame, from the page's time origin (`performance.now()` 0, the web
//     Clock's monotonic 0): cold start to a usable Home (M1). UNVERIFIED on the TVs.
import type { Clock } from '@salon/core/ports';
import type { DiagnosticsService } from '@salon/core/app';
import type { FocusKeeper, ImagePipeline } from '@salon/ui';

/** The pipeline, each `load` that ends with an image calling `shown`. */
export function watchImages(pipeline: ImagePipeline, shown: () => void): ImagePipeline {
  return {
    urlFor: (src, use) => pipeline.urlFor(src, use),
    failed: (url) => pipeline.failed(url),
    load(img, url, failed) {
      const loaded = (): void => {
        img.removeEventListener('load', loaded);
        shown();
      };
      img.addEventListener('load', loaded);
      const cancel = pipeline.load(img, url, failed);
      return () => {
        img.removeEventListener('load', loaded);
        cancel();
      };
    },
    hold: () => pipeline.hold(),
  };
}

export interface HomeReadyDeps {
  /** True when the first screen is Home (a saved account opened), not the login. */
  readonly atHome: boolean;
  readonly clock: Pick<Clock, 'monotonic'>;
  /** `requestAnimationFrame`: the frame that shows Home. */
  readonly frame: (fn: () => void) => void;
  readonly diagnostics: Pick<DiagnosticsService, 'recordSpan'>;
  /** The first screen is there, whichever it is: what can wait for it loads now (CHORE-BUDGET-3). */
  readonly shown?: () => void;
}

/** The keeper, its first `enter` (the first screen took the focus) recording `home-ready`, then `shown`. */
export function homeReadyKeeper(keeper: FocusKeeper, deps: HomeReadyDeps): FocusKeeper {
  let first = deps.atHome || deps.shown !== undefined;
  return {
    save: (scope) => keeper.save(scope),
    restore: (saved, options) => keeper.restore(saved, options),
    enter(container) {
      keeper.enter(container);
      if (!first) return;
      first = false;
      deps.frame(() => {
        if (deps.atHome) {
          const end = deps.clock.monotonic();
          deps.diagnostics.recordSpan({ type: 'home-ready', start: 0, end });
        }
        deps.shown?.();
      });
    },
    ...(keeper.forget === undefined ? {} : { forget: (scope: string) => keeper.forget?.(scope) }),
  };
}
