// The colours as they are painted, read back from a real Chromium, for the browser tests that measure
// a contrast or look for a light. Imported by browser tests only.
//
// The picture is asked of the browser itself (`cdp()`, typed in press.test-support.ts), not through
// `page.screenshot`: that one ends in the same call, after its own trips to the page and its waits for
// a still element. With the whole suite beside it on a busy machine it took 1.6 s a picture, 11.5 s at
// worst, and a test that reads four ran out of its 15 s; this takes 0.3 s, 2.8 s at worst, for the
// same pixels (CHORE-FLAKE-17: 240 pairs compared).
import { cdp } from 'vitest/browser';

export type Rgb = readonly [number, number, number];

export interface Picture {
  readonly width: number;
  readonly height: number;
  /** The colour at a place in CSS px, from the picture's top left. */
  at(x: number, y: number): Rgb;
}

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** The picture of `element`, in whole pixels around its box, or of the whole window. */
export async function pictureOf(element?: Element): Promise<Picture> {
  // What the test has just changed is laid out and drawn.
  for (let i = 0; i < 2; i += 1) await frame();
  const box = element?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
  // The test's frame in the top page, whose places the browser takes.
  const { left = 0, top = 0 } = window.frameElement?.getBoundingClientRect() ?? {};
  const [x, y] = [Math.floor(left + box.left), Math.floor(top + box.top)];
  const { data: base64 } = (await cdp().send('Page.captureScreenshot', {
    format: 'png',
    optimizeForSpeed: true,
    clip: {
      ...{ x, y, scale: 1 },
      width: Math.ceil(left + box.right) - x,
      height: Math.ceil(top + box.bottom) - y,
    },
  })) as { readonly data: string };
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const { width, height } = image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('no canvas');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  return {
    width,
    height,
    at(px, py) {
      const i = 4 * (Math.floor(py) * width + Math.floor(px));
      return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
    },
  };
}
