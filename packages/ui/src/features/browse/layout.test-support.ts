// What the layout tests of the rail by language and by year share (UI-22), in a real Chromium: the real
// stylesheets with the app's own font, and whether words are whole. What fits is so many letters of that
// font, and each machine falls back on another one. Imported by tests only.
import { expect } from 'vitest';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import { plain } from './test-support.tsx';

/** `beforeAll`. */
export async function addStylesAndFont(): Promise<void> {
  addGlobalStyles();
  const font = document.createElement('style');
  font.textContent = appFontCss();
  document.head.append(font);
  await latinFontLoaded();
}

/** Each run of words in it is whole, and inside its box. */
export function expectWhole(box: Element): void {
  const { left, right, top, bottom } = box.getBoundingClientRect();
  for (const each of [box, ...box.querySelectorAll<HTMLElement>('*')]) {
    const isWords = [...each.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && plain(node.textContent) !== '',
    );
    if (!isWords) continue;
    const said = plain(each.textContent);
    // The words as they are laid out, cut or not: what stands around them, as a ring, isn't counted.
    const words = document.createRange();
    words.selectNodeContents(each);
    const at = each.getBoundingClientRect();
    expect(words.getBoundingClientRect().width, said).toBeLessThanOrEqual(at.width + 0.5);
    expect(at.left, said).toBeGreaterThanOrEqual(left - 0.5);
    expect(at.right, said).toBeLessThanOrEqual(right + 0.5);
    expect(at.top, said).toBeGreaterThanOrEqual(top - 0.5);
    expect(at.bottom, said).toBeLessThanOrEqual(bottom + 0.5);
  }
}
