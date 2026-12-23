// The watched and progress markers' boxes in a real Chromium with the real stylesheets (US-31;
// 05 §4.7, §4.9, §4.18): the tick at a poster's top end with or without chips; an episode row's
// marker at the end of its title line and its bar under the words, inside the row's slot with the
// longest words (TV 152, desktop 112, the phone 96, as series-detail's lists size them); the phone
// row's three lines; a Continue watching card's sub-label kept to its two lines (CHORE-UI-9).
// happy-dom lays nothing out, so rows.test.tsx and cards.test.tsx check the contents and this file
// the boxes. Placeholders only.
import type { VNode } from 'preact';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { useFocusItem } from '../shell/focus/index.ts';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import statesCss from '../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../styles/test-support.ts';
import tokensCss from '../styles/tokens.css?raw';
import artworkStyles from './artwork.module.css';
import badgeStyles from './badges.module.css';
import cardStyles from './cards.module.css';
import { PosterCard } from './cards.tsx';
import type { ControlBinding } from './control.ts';
import { EpisodeRow } from './rows.tsx';
import styles from './rows.module.css';
import { kit, unmountKits } from './test-support.tsx';

const TITLE = '12 · An Episode Title Long Enough To Be Cut Before The Marker At Its End, And More';
const PLOT =
  'A plot long enough to need its two lines and an ellipsis: somebody arrives in a town, ' +
  'nobody talks, the sea brings back what should have stayed lost, and it keeps going on.';

beforeAll(async () => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it, with the app's font.
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  await latinFontLoaded();
});
afterEach(() => {
  unmountKits();
  document.documentElement.removeAttribute('data-ui');
});

function Bound(props: { id: string; tile: (control: ControlBinding) => VNode }) {
  return props.tile({ ref: useFocusItem(props.id) });
}

const frames = async (): Promise<void> => {
  for (let i = 0; i < 2; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

/** The element with this CSS Module class under `root`. */
function part(root: ParentNode, module: Readonly<Record<string, string>>, name: string): Element {
  const found = root.querySelector(`.${module[name] ?? 'none'}`);
  if (found === null) throw new Error(`no .${name}`);
  return found;
}

const box = (element: Element): DOMRect => element.getBoundingClientRect();

type Mode = 'tv' | 'desktop' | 'touch';

/** One episode row in a slot of the list's size, in `mode` at the viewport the mode has. */
async function row(
  mode: Mode,
  slot: { readonly width: number; readonly height: number },
  props: Partial<Parameters<typeof EpisodeRow>[0]>,
): Promise<HTMLElement> {
  const viewport = { tv: [1920, 1080], desktop: [1366, 768], touch: [412, 915] }[mode];
  await page.viewport(viewport[0] ?? 0, viewport[1] ?? 0);
  document.documentElement.setAttribute('data-ui', mode);
  const k = kit();
  k.show(
    <div style={{ inlineSize: `${String(slot.width)}px`, blockSize: `${String(slot.height)}px` }}>
      <Bound
        id="ep"
        tile={(control) => (
          <EpisodeRow control={control} title={TITLE} duration="44 min" plot={PLOT} {...props} />
        )}
      />
    </div>,
  );
  await frames();
  return k.item('ep');
}

/** The row's own padding at its end and bottom: what the words must stay inside. */
function inner(element: HTMLElement): { readonly right: number; readonly bottom: number } {
  const style = getComputedStyle(element);
  const rect = box(element);
  return {
    right: rect.right - parseFloat(style.paddingInlineEnd),
    bottom: rect.bottom - parseFloat(style.paddingBlockEnd),
  };
}

const SLOTS: readonly (readonly [Mode, { readonly width: number; readonly height: number }])[] = [
  ['tv', { width: 1424, height: 152 }],
  ['desktop', { width: 1030, height: 112 }],
];

describe('an episode row’s marker (05 §4.9)', () => {
  for (const [mode, slot] of SLOTS) {
    it(`${mode}: "12:30 of 44:00" ends the title line, the bar under two lines of plot, all inside`, async () => {
      const element = await row(mode, slot, { progress: 0.28, progressText: '12:30 of 44:00' });
      const edge = inner(element);
      const title = box(part(element, styles, 'line'));
      const text = box(part(element, styles, 'markText'));
      const bar = box(part(element, styles, 'barLine'));
      const plot = box(part(element, styles, 'plot'));
      // At the row's end, on the title's line, after the cut title.
      expect(Math.abs(text.right - edge.right)).toBeLessThanOrEqual(1);
      expect(text.top).toBeGreaterThanOrEqual(title.top - 1);
      expect(text.bottom).toBeLessThanOrEqual(title.bottom + 1);
      expect(title.right).toBeLessThanOrEqual(text.left);
      // The plot keeps its two lines; the bar is under it and inside the slot.
      expect(plot.height).toBeGreaterThan(title.height);
      expect(bar.top).toBeGreaterThanOrEqual(plot.bottom);
      expect(bar.height).toBeGreaterThan(0);
      expect(bar.bottom).toBeLessThanOrEqual(edge.bottom + 0.5);
      // Its dot is taller than the line: whole inside the row, clear of the plot.
      const thread = box(part(element, styles, 'thread'));
      expect(thread.top).toBeGreaterThanOrEqual(plot.bottom);
      expect(thread.bottom).toBeLessThanOrEqual(box(element).bottom);
      // Its words once: the phone's copy after the bar is hidden here.
      expect(box(part(element, styles, 'barText')).width).toBe(0);
    });

    it(`${mode}: "✓ Watched" ends the title line, the word shown`, async () => {
      const element = await row(mode, slot, { watched: true });
      const edge = inner(element);
      const mark = box(part(element, styles, 'mark'));
      const title = box(part(element, styles, 'line'));
      expect(Math.abs(mark.right - edge.right)).toBeLessThanOrEqual(1);
      expect(title.right).toBeLessThanOrEqual(mark.left);
      expect(box(part(element, badgeStyles, 'watchedWord')).width).toBeGreaterThan(20);
      expect(box(part(element, badgeStyles, 'watched')).width).toBeGreaterThan(10);
    });
  }

  it('the phone: the title on one line, "44 min · plot", then the bar and its words, in 96', async () => {
    const element = await row(
      'touch',
      { width: 380, height: 96 },
      { progress: 0.49, progressText: '21:40 of 44:00' },
    );
    const edge = inner(element);
    const title = box(part(element, styles, 'line'));
    const line = box(part(element, styles, 'barLine'));
    const words = box(part(element, styles, 'barText'));
    const lineHeight = parseFloat(getComputedStyle(part(element, styles, 'line')).lineHeight);
    // One title line while started; the bar's line under the duration's, inside the row.
    expect(title.height).toBeLessThanOrEqual(lineHeight + 0.5);
    expect(line.top).toBeGreaterThanOrEqual(box(part(element, styles, 'beforePlot')).bottom - 0.5);
    expect(line.bottom).toBeLessThanOrEqual(edge.bottom + 0.5);
    // "▓▓▓▓▓░░░░░ 21:40 of 44:00": the words after the bar, whole; none at the title's end.
    expect(words.left).toBeGreaterThanOrEqual(box(part(element, styles, 'thread')).right);
    expect(words.right).toBeLessThanOrEqual(edge.right + 0.5);
    const shown = part(element, styles, 'barText');
    expect(shown.scrollWidth).toBeLessThanOrEqual(shown.clientWidth);
    expect(box(part(element, styles, 'markText')).width).toBe(0);
  });

  it('the phone, watched: the tick at the end of the title’s first line, its word for screen readers only', async () => {
    const element = await row('touch', { width: 380, height: 96 }, { watched: true });
    const edge = inner(element);
    const title = box(part(element, styles, 'line'));
    const tick = box(part(element, badgeStyles, 'watched'));
    const lineHeight = parseFloat(getComputedStyle(part(element, styles, 'line')).lineHeight);
    expect(Math.abs(tick.right - edge.right)).toBeLessThanOrEqual(1);
    expect(tick.top).toBeGreaterThanOrEqual(title.top);
    expect(tick.bottom).toBeLessThanOrEqual(title.top + lineHeight + 0.5);
    expect(box(part(element, badgeStyles, 'watchedWord')).width).toBeLessThanOrEqual(1);
    // Not started: the title keeps its two lines.
    expect(title.height).toBeGreaterThan(lineHeight + 0.5);
  });
});

describe('a poster’s tick (05 §4.7, §4.18: at the top end)', () => {
  async function poster(chips: boolean): Promise<HTMLElement> {
    await page.viewport(1366, 768);
    document.documentElement.setAttribute('data-ui', 'desktop');
    const k = kit();
    k.show(
      <div style={{ inlineSize: '200px' }}>
        <Bound
          id="card"
          tile={(control) => (
            <PosterCard
              control={control}
              title="Zorvane"
              watched
              {...(chips ? { chips: ['FR', 'SUB'] as const } : {})}
            />
          )}
        />
      </div>,
    );
    await frames();
    return k.item('card');
  }

  it.each([
    { chips: false, name: 'with no chip before it' },
    { chips: true, name: 'after the chips' },
  ])('$name', async ({ chips }) => {
    const card = await poster(chips);
    const art = box(part(card, artworkStyles, 'art'));
    const tick = box(part(card, badgeStyles, 'watched'));
    expect(tick.left).toBeGreaterThan(art.left + art.width / 2);
    expect(art.right - tick.right).toBeLessThanOrEqual(12);
    expect(tick.top - art.top).toBeLessThanOrEqual(12);
  });
});

describe('a Continue watching card’s sub-label (05 §4.5; CHORE-UI-9)', () => {
  /** A TV card in its rail's slot, 176 TV px wide (Home's layouts.ts), focused or not. */
  async function card(subLabel: string, focused: boolean): Promise<HTMLElement> {
    await page.viewport(1920, 1080);
    document.documentElement.setAttribute('data-ui', 'tv');
    const k = kit();
    k.show(
      <div style={{ inlineSize: '11rem' }}>
        <Bound
          id="card"
          tile={(control) => (
            <PosterCard control={control} title="Zorvane" subLabel={subLabel} progress={0.4} />
          )}
        />
      </div>,
    );
    if (focused) k.focus('card');
    await frames();
    return k.item('card');
  }

  // Longer than "S01E04 · il reste 1 h 52 min", so it needs a third line whatever the face's
  // metrics (the owner's TV wrapped that one). Heights are the layout's (`offsetHeight`): the
  // focused card's 1.08 scale doesn't count.
  const LONG = 'S12E104 · il reste 11 h 52 min · S12E104 · il reste 11 h 52 min';

  for (const focused of [false, true]) {
    it(`${focused ? 'focused' : 'not focused'}: at most the two lines its rail keeps, cut, its name whole`, async () => {
      const element = await card(LONG, focused);
      const sub = part(element, cardStyles, 'subLabel') as HTMLElement;
      const line = parseFloat(getComputedStyle(sub).lineHeight);
      expect(sub.offsetHeight).toBeLessThanOrEqual(2 * line + 0.5);
      // It needed more, so it is cut; the card's name still says it all.
      expect(sub.scrollHeight).toBeGreaterThan(sub.clientHeight);
      expect(element.textContent).toContain(LONG);
    });
  }

  it('"S01E04 · il reste 1 h 52 min" and "32 min left" stay whole', async () => {
    for (const label of ['S01E04 · il reste 1 h 52 min', '32 min left']) {
      const element = await card(label, false);
      const sub = part(element, cardStyles, 'subLabel') as HTMLElement;
      expect(sub.scrollHeight, label).toBeLessThanOrEqual(sub.clientHeight);
      unmountKits();
    }
  });
});
