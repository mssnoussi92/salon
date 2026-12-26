// Test support for the layout tests of the film's and the series' pages (UI-16), in a real Chromium: the
// app's stylesheets and font, the TV's boxes in the 1920 × 1080 canvas of docs/05, a drawn picture for the
// window, and pictures of the page for the eye, never committed (OD-12): `VITE_DETAIL_SHOTS=1 pnpm exec
// vitest run --project ui-layout tv-film` writes them into the git-ignored out/ui-16/.
import type { UiMode } from '@salon/core/ports';
import { act } from 'preact/test-utils';
import { page } from 'vitest/browser';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';

const env = (import.meta as { readonly env?: Readonly<Record<string, string | undefined>> }).env;
const shots = env?.['VITE_DETAIL_SHOTS'] !== undefined;

/** The TV's page as 05 draws it, the 720p of a set, and the household's TV app. */
export const TV_SIZES = [
  [1920, 1080],
  [1280, 720],
  [960, 540],
] as const;

/** The phone folded and at its narrowest, on its side, the Fold opened, the laptops (05 §3.1, §3.3). */
export const PAGE_SIZES = [
  ['touch', 412, 915],
  ['touch', 344, 882],
  ['touch', 882, 344],
  ['touch', 884, 1104],
  ['desktop', 1280, 720],
  ['desktop', 1366, 768],
  ['desktop', 1920, 1080],
] as const;

export async function styled(mode: UiMode = 'tv'): Promise<void> {
  addGlobalStyles();
  const more = document.createElement('style');
  more.textContent = `${appFontCss()}
    *, *::before, *::after { transition: none !important; animation: none !important; }`;
  document.head.append(more);
  document.documentElement.dataset['ui'] = mode;
  await latinFontLoaded();
}

export async function frames(count = 4): Promise<void> {
  for (let i = 0; i < count; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** In the 1920 × 1080 canvas, whatever the page measures. */
export function box(element: Element | null | undefined): Box {
  if (element == null) throw new Error('not there');
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const k = 1920 / innerWidth;
  return { left: left * k, top: top * k, right: right * k, bottom: bottom * k };
}

/** In the page's own px. */
export const rect = (element: Element | null | undefined): DOMRect => {
  if (element == null) throw new Error('not there');
  return element.getBoundingClientRect();
};

/** What is cut or goes out of the screen at the sides, by its words; none is what a page wants. */
export function cut(): string[] {
  const out = [...document.querySelectorAll<HTMLElement>('button, h1, p')].filter((each) => {
    const { left, right, width } = each.getBoundingClientRect();
    if (width === 0 || each.closest('[role="tablist"], [role="list"]') !== null) return false;
    return left < -1 || right > innerWidth + 1;
  });
  const page = document.documentElement;
  return [
    ...(page.scrollWidth > page.clientWidth
      ? [`the page is ${String(page.scrollWidth)} wide`]
      : []),
    ...out.map((each) => each.textContent ?? ''),
  ];
}

/** A control by the end of its focus ID. */
export const control = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-focus-id$="/${id}"]`);
  if (found === null) throw new Error(`no ${id}`);
  return found;
};

/** The words of `key` that stick out of it at a side. */
export function tooWide(key: HTMLElement): string[] {
  const box = key.getBoundingClientRect();
  return [...key.querySelectorAll('span')]
    .filter((each) => {
      const range = document.createRange();
      range.selectNodeContents(each);
      const words = range.getBoundingClientRect();
      return each.innerText !== '' && (words.left < box.left || words.right > box.right);
    })
    .map((each) => each.innerText);
}

/** The wall's line whose middle gives way: its three parts, and whether each is whole on the screen. */
export function yielding(): { readonly text: string; readonly whole: readonly boolean[] } {
  const line = [...document.querySelectorAll('h1 ~ p')].find((p) => p.children.length === 3);
  if (line === undefined) throw new Error('no line whose middle gives way');
  const end = line.getBoundingClientRect().right;
  // The parts that went whole are hidden: not among the words one reads.
  const seen = [...line.children].map((part) =>
    part.children.length === 0
      ? part.textContent
      : [...part.querySelectorAll('span:not([hidden])')].map((each) => each.textContent).join(''),
  );
  // A range has the words' own width, to a fraction of a pixel: a part that misses one is cut, and
  // `scrollWidth`, in whole pixels, doesn't see it.
  const words = (part: Element): number => {
    const range = document.createRange();
    range.selectNodeContents(part);
    return range.getBoundingClientRect().width;
  };
  return {
    text: seen
      .join('')
      .replace(/[\u2068\u2069]/g, '')
      .replace(/[\u00a0\u202f]/g, ' '),
    whole: [...line.children].map(
      (part) =>
        words(part) <= part.getBoundingClientRect().width + 0.02 &&
        part.getBoundingClientRect().right <= end + 0.02,
    ),
  };
}

/** A drawn picture, invented: a sky, a sun and a hill. */
export function drawn(width: number, height: number, hue: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d');
  if (pen === null) return '';
  const sky = pen.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, `hsl(${String(hue)} 60% 18%)`);
  sky.addColorStop(1, `hsl(${String(hue + 40)} 60% 45%)`);
  pen.fillStyle = sky;
  pen.fillRect(0, 0, width, height);
  pen.fillStyle = `hsl(${String(hue + 80)} 80% 70%)`;
  pen.beginPath();
  pen.arc(width * 0.6, height * 0.4, height * 0.12, 0, 7);
  pen.fill();
  pen.fillStyle = `hsl(${String(hue)} 40% 12%)`;
  pen.beginPath();
  pen.ellipse(width * 0.4, height, width * 0.6, height * 0.3, 0, 0, 7);
  pen.fill();
  return canvas.toDataURL('image/jpeg', 0.8);
}

export async function picture(name: string): Promise<void> {
  if (!shots) return;
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 900)));
  await page.screenshot({ path: `../../../../../out/ui-16/${name}.png` });
}
