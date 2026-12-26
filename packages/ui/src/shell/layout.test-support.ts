// What a page's boxes must hold, whatever the screen (05 §3), for the layout tests in a real Chromium:
// nothing wider than the window, no control or its words cut, and the focus on screen at every step.
// Imported by tests only.
import type { InputAction, UiMode } from '@salon/core/ports';
import { expect } from 'vitest';
import { createI18n } from '../i18n/create-i18n.ts';
import { pseudoCatalogue } from '../i18n/pseudo.ts';
import type { I18n } from '../i18n/types.ts';
import { atRest } from './test-support.tsx';

/** `pseudo`: English, every message 35 % longer (US-61 AC1). */
export type Words = 'en-GB' | 'fr-FR' | 'pseudo';

export const i18nIn = (words: Words = 'en-GB'): Promise<I18n> =>
  createI18n(
    words === 'pseudo'
      ? { deviceLanguage: 'en-GB', pseudo: pseudoCatalogue }
      : { deviceLanguage: words },
  );

/** The screens of 05 §3 every page is checked on. */
export const SCREENS = [
  ['tv', 1920, 1080],
  ['tv', 1366, 768],
  ['desktop', 1366, 768],
  ['desktop', 1280, 720],
  ['desktop', 700, 700],
  ['touch', 884, 1104],
  ['touch', 412, 915],
  ['touch', 344, 882],
  ['touch', 915, 412],
] as const satisfies readonly (readonly [UiMode, number, number])[];

const CONTROLS = 'button, input:not([type="file"]), textarea, h1, h2, [role="checkbox"]';

const shown = (element: Element): boolean => {
  const { width, height } = element.getBoundingClientRect();
  return width > 1 && height > 1 && getComputedStyle(element).visibility !== 'hidden';
};

const named = (element: Element): string =>
  `${element.tagName} “${element.getAttribute('aria-label') ?? element.textContent ?? ''}”`;

/** Nothing goes sideways: the document, every control and every title inside the window. */
export function expectNothingSideways(): void {
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  for (const element of document.querySelectorAll(CONTROLS)) {
    if (!shown(element)) continue;
    const { left, right } = element.getBoundingClientRect();
    expect(left, named(element)).toBeGreaterThanOrEqual(-0.5);
    expect(right, named(element)).toBeLessThanOrEqual(window.innerWidth + 0.5);
  }
}

/** The keys' words are whole: none ends in an ellipsis nor leaves its key. */
export function expectKeysWhole(): void {
  for (const key of document.querySelectorAll('button:not([role])')) {
    if (!shown(key) || key.closest('ul') !== null || key.closest('nav') !== null) continue;
    const box = key.getBoundingClientRect();
    for (const words of key.querySelectorAll<HTMLElement>('span')) {
      if (words.textContent === '' || !shown(words)) continue;
      const at = words.getBoundingClientRect();
      expect(at.right, named(key)).toBeLessThanOrEqual(box.right + 0.5);
      expect(at.bottom, named(key)).toBeLessThanOrEqual(box.bottom + 0.5);
      if (getComputedStyle(words).overflowX === 'hidden')
        expect(words.scrollWidth, named(key)).toBeLessThanOrEqual(words.clientWidth + 1);
    }
  }
}

/** The focused element is whole on the screen; on TV inside the safe area at the foot (05 §3.2). */
export function expectFocusShown(mode: UiMode): void {
  const at = document.activeElement;
  if (at === null || at === document.body) throw new Error('nothing focused');
  const { top, bottom } = at.getBoundingClientRect();
  const safe = mode === 'tv' ? (54 * window.innerWidth) / 1920 : 0;
  expect(top, named(at)).toBeGreaterThanOrEqual(-0.5);
  expect(bottom, named(at)).toBeLessThanOrEqual(window.innerHeight - safe + 0.5);
}

/** Presses `action` until the focus stays; each stop on screen. The stops, by their local IDs. */
export async function walk(
  page: { press(action: InputAction): boolean; focused(): string | undefined },
  action: 'down' | 'up',
  mode: UiMode,
  limit = 40,
): Promise<string[]> {
  const stops = [page.focused() ?? ''];
  for (let i = 0; i < limit; i += 1) {
    const before = document.activeElement;
    page.press(action);
    await atRest();
    if (document.activeElement === before) return stops;
    expectFocusShown(mode);
    stops.push(page.focused() ?? '');
  }
  return stops;
}
