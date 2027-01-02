// The picture under the page (AND-05a; core/ports/native.ts, `player.layout` and `insets`), against the fake
// Android app, which refuses what breaks the contract. happy-dom lays nothing out: each box is the test's
// own. The real boxes and what is to be seen: features/player/player-under.browser.test.tsx.
import { createFakeSalonNative, type FakeSalonNative } from '@salon/test-fixtures/salon-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageOver, type PageOverApp } from './test-support.ts';

interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

/** An element with this box, which the test may move. */
function boxed(box: Box): HTMLElement & { box: Box } {
  const element = Object.assign(document.createElement('div'), { box });
  element.getBoundingClientRect = () => {
    const { left, top, width, height } = element.box;
    return new DOMRect(left, top, width, height);
  };
  return element;
}

/** What the observer of sizes watches; `sizes()` tells of a change. */
let watched: Set<Element>;
let sizes: () => void = () => undefined;
let frames: FrameRequestCallback[] = [];
const frame = (): void => {
  for (const run of frames.splice(0)) run(0);
};

const DENSITY = 2.625;
const root = document.documentElement;
let app: FakeSalonNative;
let page: PageOverApp;
let screen: HTMLElement;
let stage: HTMLElement & { box: Box };

beforeEach(() => {
  watched = new Set();
  frames = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(changed: () => void) {
        sizes = changed;
      }
      observe = (element: Element): void => void watched.add(element);
      disconnect = (): void => watched.clear();
    },
  );
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0));
  vi.stubGlobal('devicePixelRatio', DENSITY);
  vi.stubGlobal('innerWidth', 411);
  vi.stubGlobal('innerHeight', 914);
  root.style.fontSize = '16px';
  root.dataset['ui'] = 'touch';
  app = createFakeSalonNative({ ui: 'touch' });
  page = pageOver(app);
  screen = document.createElement('section');
  // A phone of 1080 × 2400: 411.43 × 914.29 CSS px, the picture 16:9 from 76 px down.
  stage = boxed({ top: 76, left: 0, width: 1080 / DENSITY, height: 231.43 });
  screen.append(stage);
  document.body.append(screen);
});
afterEach(() => {
  page.dispose();
  app.dispose();
  document.body.replaceChildren();
  root.removeAttribute('style');
  delete root.dataset['ui'];
  vi.unstubAllGlobals();
});

const show = (plays: boolean): void => page.video.under?.show(screen, stage, plays);
const told = (): number => page.layouts().length;

describe("the picture's place", () => {
  it('is the whole window before any film, so that the app has one before the first load', () => {
    expect(page.layouts()).toEqual([
      { rect: null, fit: 'contain', subtitles: { lift: 192, size: 100 } },
    ]);
    expect(page.video.element).toBeNull();
  });

  it("is said in the window's own whole pixels, as the browser paints it, at once for a new screen", () => {
    show(false);
    expect(frames).toHaveLength(0);
    // 199.5 and 807: the bottom is rounded, not the height.
    expect(page.layout()).toEqual({
      rect: { x: 0, y: 200, w: 1080, h: 607 },
      fit: 'contain',
      subtitles: { lift: 49, size: 130 },
    });
    expect(app.refused).toEqual([]);
  });

  it('is null when it covers the window, whose own size is cut to whole CSS pixels', () => {
    stage.box = { top: 0, left: 0, width: 1080 / DENSITY, height: 2400 / DENSITY };
    show(true);
    expect(page.layout().rect).toBeNull();
  });

  it('is said again when it moves, once a frame at most, and never when nothing has moved', () => {
    show(true);
    expect(told()).toBe(2);
    for (let i = 0; i < 20; i += 1) show(true);
    expect(frames).toHaveLength(1);
    frame();
    expect(told()).toBe(2);

    stage.box = { ...stage.box, top: 100 };
    sizes();
    sizes();
    window.dispatchEvent(new Event('resize'));
    expect(frames).toHaveLength(1);
    frame();
    expect(told()).toBe(3);
    expect(page.layout().rect).toMatchObject({ y: 263 });
  });

  it('has the subtitles over the table while it covers the foot of the picture', () => {
    stage.box = { top: 0, left: 0, width: 1080 / DENSITY, height: 2400 / DENSITY };
    const table = boxed({ top: 814, left: 0, width: 411, height: 100.29 });
    table.dataset['covers'] = '';
    screen.append(table);
    show(true);
    const low = page.layout().subtitles.lift;
    expect(low).toBe(192);

    table.dataset['on'] = '';
    show(true);
    frame();
    // The table's 100.29 px and 12 more.
    expect(page.layout().subtitles.lift).toBe(Math.round(112.29 * DENSITY));
    expect(watched).toEqual(new Set([stage, table]));

    // The TV's: 34 of its own pixels, 1rem being 16 of them.
    root.dataset['ui'] = 'tv';
    show(true);
    frame();
    expect(page.layout().subtitles.lift).toBe(Math.round(134.29 * DENSITY));

    delete table.dataset['on'];
    show(true);
    frame();
    expect(page.layout().subtitles.lift).toBe(low);
    expect(app.refused).toEqual([]);
  });
});

describe('the subtitles’ letters (AND-05b)', () => {
  /** What the app makes of it, in CSS px: its usual letters are 5.33 % of a 16:9 picture's height. */
  const letters = (height: number, width = (height * 16) / 9): number => {
    stage.box = { top: 0, left: 0, width, height };
    show(true);
    frame();
    return (0.0533 * height * page.layout().subtitles.size) / 100;
  };

  it('are never smaller than the page’s own text, and the app’s usual size where that is enough', () => {
    // A phone upright: 12.3 px as they come.
    expect(letters(231.43)).toBeCloseTo(16, 0);
    expect(page.layout().subtitles.size).toBe(130);
    // A Fold opened upright, and a phone on its side.
    for (const height of [371, 411]) {
      letters(height);
      expect(page.layout().subtitles.size).toBe(100);
    }
    // That Fold in full screen: its window is higher, its picture isn't.
    letters(1104, 884);
    expect(page.layout().subtitles.size).toBe(100);
    // No taller than the contract lets them be.
    letters(40);
    expect(page.layout().subtitles.size).toBe(300);
    expect(app.refused).toEqual([]);
  });
});

describe('what the app holds of the film (AND-05b)', () => {
  const ranges = (): number[][] => {
    const held = page.video.under?.buffered;
    return Array.from({ length: held?.length ?? 0 }, (_, i) => [
      held?.start(i) ?? -1,
      held?.end(i) ?? -1,
    ]);
  };

  it('is one range, as a video says its own, and none when the app doesn’t say', () => {
    expect(ranges()).toEqual([]);
    page.hold({ fromSec: 590, toSec: 660 });
    expect(ranges()).toEqual([[590, 660]]);
    page.hold(undefined);
    expect(ranges()).toEqual([]);
  });
});

describe('the page', () => {
  const open = (): boolean => root.hasAttribute('data-underlay');

  it('is clear while something plays, and closed at the same call when nothing does', () => {
    show(false);
    expect(open()).toBe(false);
    show(true);
    expect(open()).toBe(true);
    show(false);
    expect(open()).toBe(false);
    show(true);
    const said = told();
    page.video.under?.show(null, null, false);
    expect(open()).toBe(false);
    frame();
    expect(told()).toBe(said);
    expect(watched.size).toBe(0);
  });

  it('is never clear without a picture, whatever plays', () => {
    page.video.under?.show(screen, null, true);
    expect(open()).toBe(false);
  });
});

describe('what the system covers', () => {
  const inset = (side: string): string => root.style.getPropertyValue(`--inset-${side}`);
  const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

  it('comes in CSS pixels to the page, and again when the pixels change size', async () => {
    await settled();
    app.say({ type: 'insets', top: 84, right: 0, bottom: 63, left: 21 });
    await settled();
    expect(['top', 'right', 'bottom', 'left'].map(inset)).toEqual([
      '32.00px',
      '0.00px',
      '24.00px',
      '8.00px',
    ]);
    vi.stubGlobal('devicePixelRatio', 2);
    window.dispatchEvent(new Event('resize'));
    expect(inset('top')).toBe('42.00px');
  });

  it('is measured again: the margins move the picture', async () => {
    show(true);
    await settled();
    frame();
    const said = told();
    stage.box = { ...stage.box, top: 108 };
    app.say({ type: 'insets', top: 84, right: 0, bottom: 0, left: 0 });
    await settled();
    frame();
    expect(told()).toBe(said + 1);
  });

  it('leaves nothing behind', () => {
    page.cover({ top: 84, right: 0, bottom: 63, left: 0 });
    show(true);
    page.dispose();
    expect(inset('top')).toBe('');
    expect(root.hasAttribute('data-underlay')).toBe(false);
    window.dispatchEvent(new Event('resize'));
    expect(frames).toHaveLength(0);
  });
});
