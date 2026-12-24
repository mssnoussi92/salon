// The image pipeline (US-30; PRD MOV-06, PERF-04, US-56 AC2, §5.1; 05 §2.11, §3.4): the queue of 6,
// cancellation, the failures kept for the session, visible tiles first, and the screen the sizes
// are for. happy-dom loads no image: a test fires the `<img>`'s `load` or `error` itself.
import { writable, type Clock, type UiMode } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createImagePipeline,
  FAILED_IMAGES_KEPT,
  IMAGE_LOADS_AT_ONCE,
  IMAGE_TIMEOUT_MS,
  watchImageScreen,
  type ImagePipeline,
  type Visibility,
  type VisibilityFactory,
} from './image-pipeline.ts';

const url = (i: number): string => `http://provider.example:8080/images/${i}.jpg`;
const imgs = (count: number): HTMLImageElement[] =>
  Array.from({ length: count }, () => document.createElement('img'));

/** Loads requested and not ended: `src` set, neither loaded nor failed. */
const running = (list: readonly HTMLImageElement[]): HTMLImageElement[] =>
  list.filter((img) => img.hasAttribute('src') && !img.hasAttribute('data-loaded') && !img.hidden);
const fire = (img: HTMLImageElement | undefined, type: 'load' | 'error'): void => {
  img?.dispatchEvent(new Event(type));
};

function manualClock(): Clock & { advance(ms: number): void; pending(): number } {
  let now = 0;
  let timers: { at: number; fn: () => void }[] = [];
  return {
    now: () => now,
    monotonic: () => now,
    after(ms, fn) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    advance(ms) {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      timers = timers.filter((t) => t.at > now);
      due.forEach((t) => t.fn());
    },
    pending: () => timers.length,
  };
}

/** A Visibility the test drives: `show(img, visible)` is the observer's report. */
function fakeVisibility(): {
  factory: VisibilityFactory;
  observed: Set<Element>;
  show(img: Element, visible: boolean): void;
} {
  const observed = new Set<Element>();
  let report: (img: Element, visible: boolean) => void = () => undefined;
  return {
    observed,
    factory: (changed) => {
      report = changed;
      const visibility: Visibility = {
        observe: (img) => observed.add(img),
        unobserve: (img) => observed.delete(img),
      };
      return visibility;
    },
    show: (img, visible) => report(img, visible),
  };
}

const quiet: VisibilityFactory = () => undefined;

/** Starts a load per element, URL i for element i; returns the cancels. */
const loadAll = (images: ImagePipeline, list: readonly HTMLImageElement[]): (() => void)[] =>
  list.map((img, i) => images.load(img, url(i)));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the queue (US-30 AC3; PRD §5.1 "≤ 6 images")', () => {
  it('starts 6 loads at once; the next starts when one loads or fails', () => {
    const images = createImagePipeline({ visibility: quiet });
    const list = imgs(10);
    loadAll(images, list);
    expect(IMAGE_LOADS_AT_ONCE).toBe(6);
    expect(running(list)).toEqual(list.slice(0, 6));
    expect(list[0]?.getAttribute('src')).toBe(url(0));
    expect(list[6]?.hasAttribute('src')).toBe(false);

    fire(list[0], 'load');
    expect(list[0]?.hasAttribute('data-loaded')).toBe(true);
    expect(list[0]?.getAttribute('src')).toBe(url(0));
    expect(running(list)).toEqual(list.slice(1, 7));

    fire(list[1], 'error');
    expect(list[1]?.hidden).toBe(true);
    expect(list[1]?.hasAttribute('src')).toBe(false);
    expect(running(list)).toEqual(list.slice(2, 8));
  });

  it('held: nothing starts, what runs ends, what waits keeps its turn; it starts again when the last hold goes (US-14b)', () => {
    const images = createImagePipeline({ visibility: quiet });
    const list = imgs(12);
    loadAll(images, list.slice(0, 8));
    const race = images.hold();
    const other = images.hold();
    fire(list[0], 'load');
    list.slice(8).forEach((img, i) => images.load(img, url(8 + i)));
    expect(running(list)).toEqual(list.slice(1, 6));
    race();
    race();
    expect(running(list)).toEqual(list.slice(1, 6));
    other();
    expect(running(list)).toEqual(list.slice(1, 7));
  });

  it('never runs more than 6, and leaves no slot idle while loads wait, through loads, errors and cancels', () => {
    const images = createImagePipeline({ visibility: quiet });
    const list = imgs(60);
    const cancels = loadAll(images, list);
    const cancelled = new Set<HTMLImageElement | undefined>();
    // A fixed walk: in turn a load, an error, and the cancel of a waiting, running or loaded one.
    for (let step = 0; step < 40; step += 1) {
      const now = running(list);
      if (step % 3 === 0) fire(now[0], 'load');
      else if (step % 3 === 1) fire(now[now.length - 1], 'error');
      else {
        const at = (step * 7) % list.length;
        cancels[at]?.();
        cancelled.add(list[at]);
      }
      const after = running(list);
      expect(after.length).toBeLessThanOrEqual(6);
      const waiting = list.filter(
        (img) =>
          !img.hasAttribute('src') &&
          !img.hidden &&
          !img.hasAttribute('data-loaded') &&
          !cancelled.has(img),
      );
      expect(waiting.length === 0 || after.length === 6, `step ${step}`).toBe(true);
    }
  });

  it('a cancelled waiting load never starts', () => {
    const images = createImagePipeline({ visibility: quiet });
    const list = imgs(8);
    const cancels = loadAll(images, list);
    cancels[6]?.();
    fire(list[0], 'load');
    fire(list[1], 'load');
    expect(list[6]?.hasAttribute('src')).toBe(false);
    expect(running(list)).toEqual([...list.slice(2, 6), list[7]]);
  });

  it('a cancelled running load drops its src (the request stops) and gives its slot to the next', () => {
    const images = createImagePipeline({ visibility: quiet });
    const list = imgs(7);
    const cancels = loadAll(images, list);
    cancels[2]?.();
    expect(list[2]?.hasAttribute('src')).toBe(false);
    expect(list[6]?.getAttribute('src')).toBe(url(6));
    // Its listener went with it: a late event changes nothing.
    fire(list[2], 'load');
    expect(list[2]?.hasAttribute('data-loaded')).toBe(false);
    expect(running(list)).toHaveLength(6);
  });

  it('a loaded image is released when its img goes (US-56 AC2)', () => {
    const images = createImagePipeline({ visibility: quiet });
    const [img] = imgs(1);
    if (img === undefined) throw new Error('no img');
    const cancel = images.load(img, url(0));
    fire(img, 'load');
    cancel();
    expect(img.hasAttribute('src')).toBe(false);
  });

  it('a load that ends while it starts (a cached data URL) frees its slot at once', () => {
    const images = createImagePipeline({ visibility: quiet });
    const list = imgs(9);
    list.forEach((img, i) => images.load(img, `data:image/gif;base64,R0lGODlhAQABAAAAACw=#${i}`));
    expect(list.every((img) => img.hasAttribute('data-loaded'))).toBe(true);
  });

  it('a new load on the same img starts clean: not loaded, not hidden', () => {
    const images = createImagePipeline({ visibility: quiet });
    const [img] = imgs(1);
    if (img === undefined) throw new Error('no img');
    const cancel = images.load(img, url(0));
    fire(img, 'load');
    cancel();
    images.load(img, url(1));
    expect(img.hasAttribute('data-loaded')).toBe(false);
    expect(img.hidden).toBe(false);
    expect(img.getAttribute('src')).toBe(url(1));
  });
});

describe('failures (US-30 AC2: "tried once per session at most")', () => {
  it('a load with no answer in 10 s fails: the src goes, the slot is free, the URL is kept', () => {
    const clock = manualClock();
    const images = createImagePipeline({ clock, visibility: quiet });
    const list = imgs(7);
    loadAll(images, list);
    expect(IMAGE_TIMEOUT_MS).toBe(10_000);
    clock.advance(IMAGE_TIMEOUT_MS - 1);
    expect(running(list)).toHaveLength(6);
    fire(list[0], 'load');
    clock.advance(1);
    // 1–5 timed out; 0 loaded in time and its timer went; 6 started at 9,999 ms.
    expect(list.slice(1, 6).every((img) => img.hidden && !img.hasAttribute('src'))).toBe(true);
    expect(list[0]?.hasAttribute('data-loaded')).toBe(true);
    expect(running(list)).toEqual([list[6]]);
    expect(images.failed(url(3))).toBe(true);
    expect(images.failed(url(0))).toBe(false);
    clock.advance(IMAGE_TIMEOUT_MS);
    expect(clock.pending()).toBe(0);
  });

  it('a URL that failed is not requested again: hidden at once, no slot taken', () => {
    const images = createImagePipeline({ visibility: quiet });
    const [first, again, other] = imgs(3);
    if (first === undefined || again === undefined || other === undefined)
      throw new Error('no img');
    images.load(first, url(0));
    fire(first, 'error');
    expect(images.failed(url(0))).toBe(true);
    const failed = vi.fn();
    const cancel = images.load(again, url(0), failed);
    expect(again.hasAttribute('src')).toBe(false);
    expect(again.hidden).toBe(true);
    // Its slot draws what stands for the picture.
    expect(failed).toHaveBeenCalledTimes(1);
    cancel();
    const more = imgs(6);
    more.forEach((img, i) => images.load(img, url(10 + i)));
    expect(running(more)).toHaveLength(6);
    images.load(other, url(20));
    expect(other.hasAttribute('src')).toBe(false);
  });

  it(`keeps the last ${FAILED_IMAGES_KEPT} failed URLs, the oldest forgotten first`, () => {
    const images = createImagePipeline({ visibility: quiet, limit: 1 });
    const img = document.createElement('img');
    for (let i = 0; i <= FAILED_IMAGES_KEPT; i += 1) {
      images.load(img, url(i));
      fire(img, 'error');
    }
    expect(images.failed(url(0))).toBe(false);
    expect(images.failed(url(1))).toBe(true);
    expect(images.failed(url(FAILED_IMAGES_KEPT))).toBe(true);
  });
});

describe('on screen first (US-30 AC3: "on screen plus one screen ahead")', () => {
  it('a waiting image on screen starts before those that came earlier', () => {
    const seen = fakeVisibility();
    const images = createImagePipeline({ visibility: seen.factory });
    const list = imgs(10);
    loadAll(images, list);
    // Only the waiting ones are watched.
    expect(seen.observed).toEqual(new Set(list.slice(6)));
    seen.show(list[8] as Element, true);
    fire(list[0], 'load');
    expect(list[8]?.getAttribute('src')).toBe(url(8));
    expect(seen.observed.has(list[8] as Element)).toBe(false);
    fire(list[1], 'load');
    expect(list[6]?.getAttribute('src')).toBe(url(6));
  });

  it('a waiting image that leaves the screen goes to the back of the queue', () => {
    const seen = fakeVisibility();
    const images = createImagePipeline({ visibility: seen.factory });
    const list = imgs(10);
    loadAll(images, list);
    seen.show(list[6] as Element, true);
    seen.show(list[6] as Element, false);
    // Off screen from the start (7 and 8) keeps its turn; 6, seen and gone, waits behind them.
    seen.show(list[7] as Element, false);
    fire(list[0], 'load');
    fire(list[1], 'load');
    fire(list[2], 'load');
    expect(list.slice(6).map((img) => img.hasAttribute('src'))).toEqual([false, true, true, true]);
  });

  it('a cancelled waiting image is no longer watched', () => {
    const seen = fakeVisibility();
    const images = createImagePipeline({ visibility: seen.factory });
    const list = imgs(7);
    const cancels = loadAll(images, list);
    cancels[6]?.();
    expect(seen.observed.size).toBe(0);
    seen.show(list[6] as Element, true);
    fire(list[0], 'load');
    expect(list[6]?.hasAttribute('src')).toBe(false);
  });

  it('by default, an IntersectionObserver on the viewport watches the waiting images', () => {
    const observers: { callback: IntersectionObserverCallback; targets: Set<Element> }[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        readonly targets = new Set<Element>();
        constructor(callback: IntersectionObserverCallback, init?: IntersectionObserverInit) {
          expect(init).toBeUndefined();
          observers.push({ callback, targets: this.targets });
        }
        observe(target: Element): void {
          this.targets.add(target);
        }
        unobserve(target: Element): void {
          this.targets.delete(target);
        }
      },
    );
    const images = createImagePipeline();
    const list = imgs(8);
    loadAll(images, list);
    const [observer] = observers;
    expect(observer?.targets).toEqual(new Set(list.slice(6)));
    const entry = { target: list[7], isIntersecting: true } as unknown as IntersectionObserverEntry;
    observer?.callback([entry], {} as IntersectionObserver);
    fire(list[0], 'load');
    expect(list[7]?.getAttribute('src')).toBe(url(7));
    expect(list[6]?.hasAttribute('src')).toBe(false);
  });

  it('without IntersectionObserver: first come, first served', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const images = createImagePipeline();
    const list = imgs(8);
    loadAll(images, list);
    fire(list[0], 'load');
    expect(list[6]?.getAttribute('src')).toBe(url(6));
  });
});

describe('the sizes (US-30 AC1, AC2; 05 §3.4, through CORE-09a)', () => {
  const tmdb = 'http://image.tmdb.org/t/p/w600_and_h900_bestv2/example.jpg';

  it('asks for the size of the use on the screen it is given, read at each call', () => {
    let screen = { mode: 'tv' as UiMode, pixelRatio: 2, viewportWidth: 1920 };
    const images = createImagePipeline({ screen: () => screen, visibility: quiet });
    expect(images.urlFor(tmdb, 'poster')).toBe('http://image.tmdb.org/t/p/w185/example.jpg');
    expect(images.urlFor(tmdb, 'backdrop')).toBe('http://image.tmdb.org/t/p/w780/example.jpg');
    screen = { mode: 'touch', pixelRatio: 2.625, viewportWidth: 412 };
    expect(images.urlFor(tmdb, 'poster')).toBe('http://image.tmdb.org/t/p/w342/example.jpg');
    screen = { mode: 'desktop', pixelRatio: 1, viewportWidth: 1440 };
    expect(images.urlFor(tmdb, 'backdrop')).toBe('http://image.tmdb.org/t/p/w1280/example.jpg');
    expect(images.urlFor(tmdb, 'still')).toBe('http://image.tmdb.org/t/p/w300/example.jpg');
    expect(images.urlFor(tmdb, 'logo')).toBe(tmdb);
    expect(images.urlFor(url(1), 'poster')).toBe(url(1));
  });

  it('defaults to a desktop screen at ratio 1', () => {
    const images = createImagePipeline({ visibility: quiet });
    expect(images.urlFor(tmdb, 'poster')).toBe('http://image.tmdb.org/t/p/w185/example.jpg');
    expect(images.urlFor(tmdb, 'backdrop')).toBe('http://image.tmdb.org/t/p/w780/example.jpg');
  });
});

describe('watchImageScreen', () => {
  it('reads the UI mode and the pixel ratio each time, and the width at the last resize', () => {
    const page = Object.assign(new EventTarget(), { devicePixelRatio: 2, innerWidth: 1280 });
    const added = vi.spyOn(page, 'addEventListener');
    const mode = writable<UiMode>('desktop');
    const watch = watchImageScreen(page, mode);
    expect(added).toHaveBeenCalledWith('resize', expect.any(Function), { passive: true });
    expect(watch.get()).toEqual({ mode: 'desktop', pixelRatio: 2, viewportWidth: 1280 });
    page.innerWidth = 1600;
    expect(watch.get().viewportWidth).toBe(1280);
    page.dispatchEvent(new Event('resize'));
    mode.set('tv');
    page.devicePixelRatio = 1;
    expect(watch.get()).toEqual({ mode: 'tv', pixelRatio: 1, viewportWidth: 1600 });
    watch.dispose();
    page.innerWidth = 800;
    page.dispatchEvent(new Event('resize'));
    expect(watch.get().viewportWidth).toBe(1600);
  });

  it('takes a missing pixel ratio as 1', () => {
    const page = Object.assign(new EventTarget(), { devicePixelRatio: 0, innerWidth: 1024 });
    const watch = watchImageScreen(page, writable<UiMode>('touch'));
    expect(watch.get().pixelRatio).toBe(1);
    watch.dispose();
  });
});
