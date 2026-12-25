// Are the words of a frame readable on its light (05 §7.1)? Their lines' own boxes, and the lowest contrast
// on them, read from the screen's pixels: for the layout tests of the laptop's frame and of the TV's.
import { pictureOf, type Picture, type Rgb } from '../../components/picture.test-support.ts';

const luminance = (color: Rgb): number => {
  const [r, g, b] = color.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const inkOf = (el: Element): Rgb =>
  (getComputedStyle(el).color.match(/\d+/g) ?? []).slice(0, 3).map(Number) as unknown as Rgb;

/** The lines a text is set on: their own boxes, cut where the element cuts them. */
export function linesOf(el: Element): DOMRect[] {
  const seen = el.getBoundingClientRect();
  const lines: DOMRect[] = [];
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const rects: DOMRect[] = [];
  while (texts.nextNode() !== null) {
    const range = document.createRange();
    range.selectNodeContents(texts.currentNode);
    // Not a name for readers only, which is one pixel.
    if ((texts.currentNode.parentElement?.clientWidth ?? 0) !== 1) {
      rects.push(...Array.from(range.getClientRects()));
    }
  }
  for (const rect of rects) {
    const left = Math.max(rect.left, seen.left);
    const right = Math.min(rect.right, seen.right);
    if (right <= left || (rect.top + rect.bottom) / 2 > seen.bottom) continue;
    const last = lines[lines.length - 1];
    if (last === undefined || Math.abs(rect.top - last.top) > last.height / 2) {
      lines.push(new DOMRect(left, rect.top, right - left, rect.height));
    } else {
      const from = Math.min(last.left, left);
      const width = Math.max(last.right, right) - from;
      lines[lines.length - 1] = new DOMRect(from, last.top, width, last.height);
    }
  }
  return lines;
}

/** The lowest contrast these texts have anywhere on their own lines, on the page without its words. */
export async function readable(of: readonly Element[]): Promise<{ text: string; ratio: number }[]> {
  const measured = of.map((el) => ({ el, ink: inkOf(el), lines: linesOf(el) }));
  const hide = document.createElement('style');
  hide.textContent = 'h1, header p, header button > *, .words-off { opacity: 0 !important; }';
  document.head.append(hide);
  for (const el of of) el.classList.add('words-off');
  const on: Picture = await pictureOf();
  for (const el of of) el.classList.remove('words-off');
  hide.remove();
  return measured.map(({ el, ink, lines }) => {
    let ratio = Infinity;
    for (const line of lines) {
      for (let y = Math.max(0, line.top); y < Math.min(innerHeight, line.bottom); y += 3) {
        for (let x = line.left; x < Math.min(innerWidth, line.right); x += 3) {
          ratio = Math.min(ratio, contrast(ink, on.at(x, y)));
        }
      }
    }
    return { text: (el.textContent ?? '').slice(0, 24), ratio };
  });
}
