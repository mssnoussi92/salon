// The line of words over the TV's wall of posters (UI-21; 05 §3.6, §4.7), in a real Chromium with the
// real stylesheets: a film's title, its year and rating and its language chips stand on one line, and it is
// the title that gives way. happy-dom lays nothing out, so tv-browse.test.tsx checks what is written and
// this file that it is whole. Placeholders only: made-up names, no provider.
import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import {
  cached,
  categories,
  fakeCatalogue,
  film,
  films,
  settle,
  startBrowse,
  stopBrowses,
} from './test-support.tsx';
import './tv-screen.ts';

const LATIN = 'An example film with a long title that goes on and on';
/** "The film of the example, and its long title": the same length, near enough. */
const ARABIC = 'فيلم المثال وعنوانه الطويل الذي لا ينتهي أبدا في الليل';

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopBrowses();
  document.documentElement.removeAttribute('data-ui');
  document.documentElement.removeAttribute('dir');
});

const box = (element: Element): DOMRect => element.getBoundingClientRect();

it.each([
  ['Latin', LATIN, 'ltr'],
  ['Arabic', ARABIC, 'ltr'],
  ['Latin, mirrored', LATIN, 'rtl'],
  ['Arabic, mirrored', ARABIC, 'rtl'],
] as const)('a long title (%s) gives way to the facts and the chip', async (_name, title, dir) => {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  document.documentElement.dir = dir;
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(
    cached(categories(1).map((each) => ({ ...each, langTags: ['fr' as const] }))),
  );
  catalogue.items.mockResolvedValue(
    cached([film('1', { name: title, title, year: 2026, rating: 7.4 })]),
  );
  const b = await startBrowse({ uiMode: 'tv', tvStage: true, catalogue });
  await settle();
  b.press('right');
  for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));

  const words = b.host.querySelector("[data-stage='words']");
  const [line, facts, end] = [...(words?.children ?? [])];
  const name = line?.firstElementChild;
  const chip = end?.querySelector('li, span');
  if (!words || !name || !facts || !chip) throw new Error('no title, facts and chip on the wall');
  expect([name.textContent, facts.textContent, chip.textContent]).toEqual([
    title,
    '2026, rated 7.4',
    'FR',
  ]);
  const layer = box(words);
  // The chip whole, its own box and its letters; the facts too; the title cut, with its ellipsis.
  for (const whole of [facts, chip]) {
    expect(box(whole).left).toBeGreaterThanOrEqual(layer.left);
    expect(box(whole).right).toBeLessThanOrEqual(layer.right);
    expect(whole.scrollWidth).toBeLessThanOrEqual(whole.clientWidth);
  }
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
});

it("the focused poster's halo: 1.7 × its width, 2.2 × its height, the poster in its middle (05 §2.8)", async () => {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(1)));
  catalogue.items.mockResolvedValue(cached(films(30)));
  const b = await startBrowse({ uiMode: 'tv', tvStage: true, catalogue });
  await settle();
  for (const key of ['right', 'right', 'down'] as const) b.press(key);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const poster = document.activeElement;
  const halo = b.host.querySelector("[data-look='halo']");
  if (poster === null || halo === null) throw new Error('no poster under the focus, or no halo');
  const [of, light] = [box(poster), box(halo)];
  expect(of.width).toBeCloseTo(206, 0);
  expect(light.width / of.width).toBeCloseTo(1.7, 2);
  expect(light.height / of.height).toBeCloseTo(2.2, 2);
  expect(Math.abs((light.left + light.right) / 2 - (of.left + of.right) / 2)).toBeLessThan(1);
  expect(Math.abs((light.top + light.bottom) / 2 - (of.top + of.bottom) / 2)).toBeLessThan(1);
});
