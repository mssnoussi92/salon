// The image pipeline (US-30; PRD MOV-06, PERF-04, LIVE-13, US-56 AC2, §5.1; 05 §2.11, §3.4; 03 §2.3
// "Image pipeline", main thread). Every poster, still, backdrop and logo the kit's `Artwork` shows
// comes through here:
//   - the size its use needs on this screen: CORE-09a's `imageUrlFor` (TMDB URLs only; any other
//     URL, and every logo, as it is: US-30 AC1, AC2);
//   - at most 6 loads at a time (PRD §5.1 "≤ 6 images"): the rest wait, the ones on screen first,
//     and a waiting tile that leaves the screen goes to the back of the queue (US-30 AC3);
//   - a load is cancelled when its `<img>` goes: the tile left the virtual list's window or the
//     pool recycled it for another item (a new URL is a new `<img>`, keyed). Dropping `src` stops
//     the request and releases a loaded image, so image memory stays bounded (US-56 AC2);
//   - a failed load (an error, or no answer in IMAGE_TIMEOUT_MS) hides its `<img>`, its slot draws
//     the ornament or the initials, and its URL is not tried again this session (US-30 AC2).
// The `<img>` is the loader: it is in the page from the start, without `src`, and the pipeline sets
// `src`, `hidden` and `data-loaded` on it through the DOM, so a load renders no component; only a
// failure renders its own slot.
import { imageUrlFor, type ImageScreen, type ImageUse } from '@salon/core/domain';
import type { Clock, ReadableStore, UiMode, Unsubscribe } from '@salon/core/ports';

/** PRD §5.1: "Requests to the provider at the same time: … ≤ 6 images". */
export const IMAGE_LOADS_AT_ONCE = 6;

/**
 * A load that hasn't ended by then gives its slot back and counts as failed, so a host that never
 * answers can't hold the queue. Proposed (PRD §5.5 gives no image timeout): the account check's
 * 10 s.
 */
export const IMAGE_TIMEOUT_MS = 10_000;

/** Failed URLs remembered for the session, oldest forgotten first: about 100 KB at most. */
export const FAILED_IMAGES_KEPT = 1_000;

/** Set on an `<img>` once its image has loaded: the stylesheet shows it (fades it in off TV). */
const LOADED_ATTRIBUTE = 'data-loaded';

export interface ImagePipeline {
  /** The URL to request for `src` (the provider's) used as `use` on this screen (05 §3.4). */
  urlFor(src: string, use: ImageUse): string;
  /** This URL failed earlier this session: show no image and request nothing (US-30 AC2). */
  failed(url: string): boolean;
  /**
   * Loads `url` into `img` when a slot is free. Returns the cancel: a waiting load never starts; a
   * running or finished one drops its `src` and gives its slot back. Call it when the `<img>` goes.
   * `failed` is called once when the load fails: the slot draws its ornament or its initials then.
   */
  load(img: HTMLImageElement, url: string, failed?: () => void): Unsubscribe;
  /**
   * Asks for no new image until the returned function is called: a held key races through a list
   * (US-14b; 05 §2.9). What waits keeps its turn; what runs goes on.
   */
  hold(): Unsubscribe;
}

/** Tells the pipeline when a waiting `<img>` comes on screen or leaves it. */
export interface Visibility {
  observe(img: Element): void;
  unobserve(img: Element): void;
}

/** Makes the Visibility the pipeline uses; it calls `changed` with each element's new state. */
export type VisibilityFactory = (
  changed: (img: Element, visible: boolean) => void,
) => Visibility | undefined;

export interface ImagePipelineOptions {
  /** The screen the sizes are for, read at each `urlFor`. Default: desktop, ratio 1. */
  readonly screen?: () => ImageScreen;
  /** For the load timeout; without one, a load waits for its `load` or `error`. */
  readonly clock?: Clock;
  readonly limit?: number;
  readonly timeoutMs?: number;
  /** Default: an IntersectionObserver on the document's viewport, where there is one. */
  readonly visibility?: VisibilityFactory;
}

const DEFAULT_SCREEN: ImageScreen = { mode: 'desktop', pixelRatio: 1, viewportWidth: 0 };

/**
 * The browser's IntersectionObserver (Chromium 51, iOS 12.2) on the viewport. A tile clipped by
 * its list's viewport (the transform model's `overflow: hidden`, the native scroller) is not
 * visible, so only what is really on screen jumps the queue; the window's other tiles keep their
 * turn. Where it is missing (or silent, as in happy-dom) the order is first come, first served.
 */
const intersection: VisibilityFactory = (changed) => {
  if (typeof IntersectionObserver !== 'function') return undefined;
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) changed(entry.target, entry.isIntersecting);
  });
  return {
    observe: (img) => observer.observe(img),
    unobserve: (img) => observer.unobserve(img),
  };
};

interface Job {
  readonly img: HTMLImageElement;
  readonly url: string;
  readonly failed: (() => void) | undefined;
  state: 'waiting' | 'running' | 'done';
  /** On screen now, as the Visibility last said. */
  visible: boolean;
  /** While running: its `load` and `error` listener. */
  listener?: EventListener | undefined;
  /** While running: the timeout's cancel. */
  stopTimer?: Unsubscribe | undefined;
}

export function createImagePipeline(options: ImagePipelineOptions = {}): ImagePipeline {
  const limit = options.limit ?? IMAGE_LOADS_AT_ONCE;
  const timeoutMs = options.timeoutMs ?? IMAGE_TIMEOUT_MS;
  const screen = options.screen ?? (() => DEFAULT_SCREEN);
  const failures = new Set<string>();
  /** First come first; `visible` ones are taken before the rest. */
  const waiting: Job[] = [];
  const watched = new Map<Element, Job>();
  let running = 0;
  let held = 0;
  let pumping = false;

  const visibility = (options.visibility ?? intersection)((img, visible) => {
    const job = watched.get(img);
    if (job === undefined || job.visible === visible) return;
    job.visible = visible;
    // A tile that scrolled away goes to the back of the queue (US-30 AC3).
    if (!visible) {
      waiting.splice(waiting.indexOf(job), 1);
      waiting.push(job);
    }
  });

  const remember = (url: string): void => {
    failures.delete(url);
    failures.add(url);
    if (failures.size > FAILED_IMAGES_KEPT) {
      const oldest = failures.values().next();
      if (oldest.done !== true) failures.delete(oldest.value);
    }
  };

  const unwatch = (job: Job): void => {
    if (watched.delete(job.img)) visibility?.unobserve(job.img);
  };

  /** Ends a running load: its listeners and timer go, its slot is free. */
  const settle = (job: Job): void => {
    job.state = 'done';
    job.stopTimer?.();
    job.stopTimer = undefined;
    if (job.listener !== undefined) {
      job.img.removeEventListener('load', job.listener);
      job.img.removeEventListener('error', job.listener);
      job.listener = undefined;
    }
    running -= 1;
  };

  const finish = (job: Job, loaded: boolean): void => {
    if (job.state !== 'running') return;
    settle(job);
    if (loaded) {
      job.img.setAttribute(LOADED_ATTRIBUTE, '');
    } else {
      // A request still open (the timeout) stops.
      job.img.hidden = true;
      job.img.removeAttribute('src');
      remember(job.url);
      job.failed?.();
    }
    pump();
  };

  const start = (job: Job): void => {
    unwatch(job);
    job.state = 'running';
    running += 1;
    const listener: EventListener = (event) => finish(job, event.type === 'load');
    job.listener = listener;
    job.img.addEventListener('load', listener);
    job.img.addEventListener('error', listener);
    job.stopTimer = options.clock?.after(timeoutMs, () => finish(job, false));
    job.img.src = job.url;
  };

  /** Starts waiting loads while slots are free, those on screen first. */
  function pump(): void {
    // A load that ends inside `start` (a cached image in some DOMs) is this loop's to follow.
    if (pumping) return;
    pumping = true;
    try {
      while (held === 0 && running < limit && waiting.length > 0) {
        const onScreen = waiting.findIndex((job) => job.visible);
        const [job] = waiting.splice(onScreen === -1 ? 0 : onScreen, 1);
        if (job !== undefined) start(job);
      }
    } finally {
      pumping = false;
    }
  }

  const cancel = (job: Job): void => {
    if (job.state === 'waiting') {
      waiting.splice(waiting.indexOf(job), 1);
      unwatch(job);
      job.state = 'done';
      return;
    }
    if (job.state === 'running') settle(job);
    // Stops a request still open and releases a loaded image (US-56 AC2). No `error` follows:
    // an `<img>` without `src` has nothing to fail.
    job.img.removeAttribute('src');
    pump();
  };

  return {
    urlFor: (src, use) => imageUrlFor(src, use, screen()),
    failed: (url) => failures.has(url),
    load(img, url, failed) {
      img.removeAttribute(LOADED_ATTRIBUTE);
      img.hidden = false;
      const job: Job = { img, url, failed, state: 'waiting', visible: false };
      if (failures.has(url)) {
        job.state = 'done';
        img.hidden = true;
        failed?.();
        return () => undefined;
      }
      waiting.push(job);
      watched.set(img, job);
      visibility?.observe(img);
      pump();
      return () => cancel(job);
    },
    hold() {
      held += 1;
      let on = true;
      return () => {
        if (!on) return;
        on = false;
        held -= 1;
        pump();
      };
    },
  };
}

/** What `watchImageScreen` reads from the page. */
type ScreenWindow = Pick<
  Window,
  'devicePixelRatio' | 'innerWidth' | 'addEventListener' | 'removeEventListener'
>;

interface ImageScreenWatch {
  /** The screen now: the UI mode, the pixel ratio, the window's width at the last resize. */
  readonly get: () => ImageScreen;
  readonly dispose: () => void;
}

/**
 * The screen the composition root gives the pipeline: the UI mode (US-15), `devicePixelRatio`
 * (read each time: a zoom changes it) and the window's width, kept from the last `resize` so no
 * read lays the page out. The images already on screen keep their size; the next ones follow.
 */
export function watchImageScreen(win: ScreenWindow, mode: ReadableStore<UiMode>): ImageScreenWatch {
  let viewportWidth = win.innerWidth;
  const resized = (): void => {
    viewportWidth = win.innerWidth;
  };
  win.addEventListener('resize', resized, { passive: true });
  return {
    get: () => ({ mode: mode.get(), pixelRatio: win.devicePixelRatio || 1, viewportWidth }),
    dispose: () => win.removeEventListener('resize', resized),
  };
}
