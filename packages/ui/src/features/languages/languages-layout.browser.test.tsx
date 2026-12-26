// The language step on the phone in a real Chromium with the real stylesheets (US-63a review): at
// any height the review list must get rows a finger can reach. Before, the column kept a fixed top
// part (title, switches, status line, tabs: about 460 px) and gave the list the rest: 0 px on a
// phone on its side (915 × 412, 05 §3.1's "touch and height < 500"), with the tabs cut under the
// Save bar, and one row at 360 × 640 in French. Now the column held upright scrolls as a whole,
// the list in its flow, the tabs sticking to its top and Save and continue to its bottom; on its
// side the phone gets the two panes, the choice pane scrolling under Save and continue.
// happy-dom lays nothing out, so languages.test.tsx checks the behaviour and this file the boxes.
// Placeholders only: made-up category names, no provider.
import type { CatalogueKind, Category } from '@salon/core/domain';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cdp, page as browser, userEvent } from 'vitest/browser';
import { onScreen, swipe } from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import styles from './languages.module.css';
import { languagesEn } from './messages.en.ts';
import { languagesFr } from './messages.fr.ts';
import {
  LIBRARY,
  SECOND,
  category,
  listsCatalogue,
  settle,
  startLanguages,
  stopLanguages,
  type Languages,
} from './test-support.tsx';

/** A touch row's slot (REVIEW_LIST.touch): 56 px. */
const ROW = 56;

/**
 * `count` categories of `kind` from `first` on, tagged `tags`: "FR | Channels 01". Two digits, so
 * no name is the start of another (a tap finds its row by its accessible name).
 */
function many(
  kind: CatalogueKind,
  first: number,
  count: number,
  name: string,
  tags: Category['langTags'],
): Category[] {
  return Array.from({ length: count }, (_, i) =>
    category(kind, String(first + i), `${name} ${String(i + 1).padStart(2, '0')}`, tags),
  );
}

/** A provider's worth of rows: Live 40 (three groups), Movies 12, Series 6. */
const LISTS: Readonly<Record<CatalogueKind, readonly Category[]>> = {
  live: [
    ...many('live', 1000, 16, 'FR | Channels', ['fr']),
    ...many('live', 1100, 8, 'Mixed', []),
    ...many('live', 1200, 16, 'DE | Channels', ['other']),
  ],
  movie: many('movie', 2000, 12, 'FR | Films', ['fr']),
  series: many('series', 3000, 6, 'EN | Series', ['en']),
};

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopLanguages();
  document.documentElement.removeAttribute('data-ui');
});

const frames = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

const box = (element: Element): DOMRect => element.getBoundingClientRect();

function part(root: ParentNode, name: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(`.${styles[name] ?? 'none'}`);
  if (found === null) throw new Error(`no .${name}`);
  return found;
}

interface Phone {
  readonly s: Languages;
  /** Held upright: the column with the list in its flow; on its side, the two panes. */
  readonly upright: boolean;
  /** The screen's box: the column's scroller when upright. */
  readonly page: HTMLElement;
  /** The choice pane's zone: its scroller on its side. */
  readonly choice: HTMLElement;
  readonly tabs: HTMLElement;
  /** UI-04's viewport around the review list: the rows' scroller on its side. */
  readonly list: HTMLElement;
  readonly save: HTMLButtonElement;
}

/** The step on a touch screen of `width` × `height`. */
async function phone(width: number, height: number, locale: 'en-GB' | 'fr-FR'): Promise<Phone> {
  await browser.viewport(width, height);
  document.documentElement.setAttribute('data-ui', 'touch');
  const s = await startLanguages({
    uiMode: 'touch',
    locale,
    catalogue: listsCatalogue(LISTS),
    framed: true,
  });
  await settle();
  await frames();
  const list = s.host.querySelector<HTMLElement>('main [role="list"]')?.parentElement;
  if (list === null || list === undefined) throw new Error('no review list');
  const page = part(s.host, 'page');
  const choice = part(s.host, 'choice').firstElementChild;
  if (!(choice instanceof HTMLElement)) throw new Error('no choice zone');
  return {
    s,
    upright: page.classList.contains(styles['column'] ?? 'none'),
    page,
    choice,
    tabs: part(s.host, 'tabs'),
    list,
    save: s.button((locale === 'fr-FR' ? languagesFr : languagesEn)['languages.save']),
  };
}

/** What a tap at the middle of `element` reaches is `element` or inside it. */
function tappable(element: HTMLElement): boolean {
  const at = box(element);
  const hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
  return hit !== null && element.contains(hit);
}

/** What scrolls the rows: the column held upright, the list itself on its side. */
const rowScroller = (p: Phone): HTMLElement => (p.upright ? p.page : p.list);

/** `scroller` scrolled to `to`, as a finger leaves it; then frames for the list's window. */
async function scrollTo(scroller: HTMLElement, to: number): Promise<void> {
  // The list's own viewport scrolls smoothly (UI-04): a finger's scroll is already where it ends.
  scroller.scrollTo({ top: to, behavior: 'instant' });
  await frames();
}

/** Where rows show: under the tabs, above the frame's key held upright, inside the list's box on its side. */
function rowRoom(p: Phone): { readonly top: number; readonly bottom: number } {
  return {
    top: box(p.tabs).bottom,
    bottom: p.upright ? box(p.save).top : Math.min(box(p.list).bottom, innerHeight),
  };
}

/** The rows wholly in their room: the ones a finger can see. */
function rowsInView(p: Phone): HTMLButtonElement[] {
  const { top, bottom } = rowRoom(p);
  return p.s.rows().filter((row) => box(row).top >= top - 0.5 && box(row).bottom <= bottom + 0.5);
}

/** The middle of `element` where the browser's input lands: the top page's CSS px. */
function middleOnPage(element: Element): { readonly x: number; readonly y: number } {
  const at = box(element);
  const frame = window.frameElement;
  // Vitest runs the test in a frame of its page: headless, at (0, 0) and the same size.
  const offset = frame === null ? { left: 0, top: 0, width: innerWidth } : box(frame);
  const scale = offset.width / innerWidth;
  return {
    x: offset.left + (at.left + at.width / 2) * scale,
    y: offset.top + (at.top + at.height / 2) * scale,
  };
}

/** `scroller`'s position once it stops moving (a gesture's last frames, a wheel's animation). */
async function settled(scroller: HTMLElement): Promise<number> {
  let last = Number.NaN;
  for (let i = 0; i < 40 && scroller.scrollTop !== last; i++) {
    last = scroller.scrollTop;
    await frames();
  }
  return scroller.scrollTop;
}

/**
 * A real gesture through the browser's input pipeline, as a device sends it, from the middle of
 * `from`, to show `by` px further down (negative: back up): a finger that lands, moves `by` px up a
 * frame at a time and lifts; or one mouse wheel notch of `by`. Setting `scrollTop` skips what the
 * browser decides: which scroller takes the gesture, and whether it hands it on. (Headless Chromium
 * scrolls for CDP's touch events with no touch emulation; its synthesized touch gesture doesn't.)
 */
async function gesture(from: Element, by: number, source: 'finger' | 'wheel'): Promise<void> {
  const { x, y } = middleOnPage(from);
  const session = cdp();
  if (source === 'wheel') {
    await session.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x,
      y,
      deltaX: 0,
      deltaY: by,
    });
    return;
  }
  const steps = 10;
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= steps; step++) {
    const touchPoints = [{ x, y: y - (by * step) / steps }];
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints });
    await frames();
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

describe('the phone: every part in reach and rows to tap at any height (US-63a review)', () => {
  for (const [width, height, locale, upright] of [
    [915, 412, 'en-GB', false],
    // On its side with the browser's bars: the Fold 4 folded (UNVERIFIED: its size), in French.
    [882, 300, 'fr-FR', false],
    [640, 360, 'fr-FR', false],
    [412, 915, 'en-GB', true],
    [360, 640, 'fr-FR', true],
    [360, 640, 'en-GB', true],
  ] as const) {
    it(`${String(width)} × ${String(height)} ${locale}: Save, the switches, the tabs and rows take a tap`, async () => {
      const p = await phone(width, height, locale);
      expect(p.upright).toBe(upright);
      // On arrival Save and continue is whole on screen and takes a tap.
      expect(box(p.save).bottom).toBeLessThanOrEqual(height + 0.5);
      expect(tappable(p.save)).toBe(true);
      // Each switch comes into view, clear of Save and continue, and takes a tap.
      const subtitled = (locale === 'fr-FR' ? languagesFr : languagesEn)['languages.switch.sub'];
      for (const label of ['Français', 'العربية', 'English', subtitled]) {
        const each = p.s.switchOf(label);
        each.scrollIntoView({ block: 'nearest' });
        await frames();
        expect(tappable(each)).toBe(true);
      }
      p.choice.scrollTop = 0;
      p.page.scrollTop = 0;
      await frames();
      // Upright: the list in the column's flow, as tall as its rows, never squeezed. On its side:
      // the choice pane beside the review pane, the list filling the rest of the screen.
      expect(box(p.list).height >= 40 * ROW).toBe(upright);
      expect(box(p.choice).right <= box(p.tabs).left + 0.5).toBe(!upright);
      expect(box(p.list).bottom <= height + 0.5).toBe(!upright);
      // Upright, scrolled to the review: the tabs stick at the top (on its side nothing moves).
      await scrollTo(p.page, box(p.tabs).top - box(p.page).top + p.page.scrollTop);
      // The tabs whole on screen, each taking a tap; rows under them.
      expect(box(p.tabs).top).toBeGreaterThanOrEqual(-0.5);
      expect(box(p.tabs).bottom).toBeLessThanOrEqual(rowRoom(p).bottom);
      for (const tab of p.s.host.querySelectorAll<HTMLElement>('[role="tab"]')) {
        expect(tappable(tab)).toBe(true);
      }
      // Behind them the wall and the lamp's light, as beside them: no box shows.
      const light = getComputedStyle(p.tabs, '::after');
      const lit =
        light.backgroundImage.includes('radial-gradient') && light.backgroundAttachment === 'fixed';
      expect(lit).toBe(upright);
      expect(getComputedStyle(p.tabs).backgroundAttachment === 'fixed').toBe(upright);
      const least = height < 400 ? 2 : 3;
      const seen = rowsInView(p);
      expect(seen.length).toBeGreaterThanOrEqual(least);
      for (const row of seen) expect(tappable(row)).toBe(true);
      // Deep in the list (a finger's scroll), the same.
      const scroller = rowScroller(p);
      await scrollTo(scroller, scroller.scrollTop + 20 * ROW);
      const deeper = rowsInView(p);
      expect(deeper.length).toBeGreaterThanOrEqual(least);
      for (const row of deeper) expect(tappable(row)).toBe(true);
      // A tap there toggles the row, and the step keeps it.
      const row = deeper[0];
      if (row === undefined) throw new Error('no row in view');
      const before = row.getAttribute('aria-checked');
      await userEvent.click(row);
      await settle();
      expect(row.getAttribute('aria-checked')).toBe(before === 'true' ? 'false' : 'true');
      expect(p.s.library.overrides().size).toBe(1);
      // The document itself never scrolls.
      expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(height + 1);
    });
  }

  for (const [tab, selected, first] of [
    // Longer than the screen: the column could stay in its middle.
    [1, 'Movies12/12', 'FR | Films 01'],
    // Shorter: the column's end comes up to meet it.
    [2, 'Series6/6', 'EN | Series 01'],
  ] as const) {
    it(`360 × 640: ${selected} from deep in Live starts at its first row, under the tabs`, async () => {
      const p = await phone(360, 640, 'en-GB');
      await scrollTo(p.page, p.page.scrollHeight);
      const other = [...p.s.host.querySelectorAll<HTMLElement>('[role="tab"]')][tab];
      if (other === undefined) throw new Error('no tab');
      await userEvent.click(other);
      await settle();
      await frames();
      expect(p.s.selectedTab()).toBe(selected);
      // The first group header right under the tabs, then the first row.
      const header = p.s.host.querySelector('main ul h2');
      if (header === null) throw new Error('no group header');
      expect(box(header).top).toBeGreaterThanOrEqual(box(p.tabs).bottom - 0.5);
      expect(box(header).top).toBeLessThan(box(p.tabs).bottom + ROW);
      expect(rowsInView(p)[0]?.textContent).toContain(first);
    });
  }

  it('360 × 640 with a keyboard: Down walks the rows, each brought into view clear of the bars', async () => {
    const p = await phone(360, 640, 'en-GB');
    for (let i = 0; i < 8 && p.s.focused() !== 'list-live'; i++) p.s.press('down');
    await frames();
    expect(p.s.focused()).toBe('list-live');
    // Past both group headers to the last row.
    for (let i = 0; i < 39; i++) {
      p.s.press('down');
      await frames();
      const focused = p.s.rows().find((row) => row.dataset['focusIndex'] === String(p.s.index()));
      if (focused === undefined) throw new Error('no focused row');
      const room = rowRoom(p);
      expect(box(focused).top).toBeGreaterThanOrEqual(room.top - 0.5);
      expect(box(focused).bottom).toBeLessThanOrEqual(room.bottom + 0.5);
    }
    expect(p.s.focused()).toBe('list-live');
  });

  it('882 × 300 with a keyboard: Down walks the switches, each in view', async () => {
    const p = await phone(882, 300, 'en-GB');
    expect(p.s.focused()).toBe('switch-fr');
    for (const id of ['switch-ar', 'switch-en', 'switch-sub']) {
      p.s.press('down');
      await frames();
      expect(p.s.focused()).toBe(id);
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement)) throw new Error('no focused switch');
      expect(box(focused).top).toBeGreaterThanOrEqual(box(p.choice).top - 0.5);
      expect(box(focused).bottom).toBeLessThanOrEqual(300.5);
    }
  });
});

describe('a finger or a wheel on the rows moves what scrolls them (US-63a review, round 2)', () => {
  // Held upright, UI-04's viewport (a scroller with `overscroll-behavior: contain`) was as tall as
  // its rows, yet Chromium handed it a gesture that started over a row and kept it there: the
  // column moved only by a drag on the tabs or the bar. Letting it chain would hold only while
  // nothing spills past the last slot: with a few px of its own, the viewport takes the whole
  // drag. Upright it is no scroller now; the spill case stands for a larger text size.
  for (const [width, height, locale, spill] of [
    [412, 915, 'en-GB', false],
    [360, 640, 'fr-FR', false],
    [360, 640, 'fr-FR', true],
  ] as const) {
    const what = spill ? ' (the closing line spilling past its slot)' : '';
    it(`${String(width)} × ${String(height)} ${locale} upright${what}: a drag or a wheel that starts on a row scrolls the column`, async () => {
      const p = await phone(width, height, locale);
      expect(p.upright).toBe(true);
      expect(getComputedStyle(p.list).overflowY).toBe('visible');
      // The spill: the closing line 40 px taller than its slot, past the end padding.
      if (spill) part(p.list, 'note').style.minBlockSize = `${String(ROW + 40)}px`;
      await frames();
      expect(p.list.scrollHeight > p.list.clientHeight).toBe(spill);
      // Scrolled to the review: rows fill the room between the stuck tabs and the bar.
      await scrollTo(p.page, box(p.tabs).top - box(p.page).top + p.page.scrollTop);
      const start = await settled(p.page);
      const row = (): HTMLButtonElement => {
        const seen = rowsInView(p)[1];
        if (seen === undefined) throw new Error('no row in view');
        return seen;
      };
      // A finger on a row, up 150 px: the column follows (less the touch slop).
      await gesture(row(), 150, 'finger');
      const down = await settled(p.page);
      expect(down - start).toBeGreaterThanOrEqual(100);
      // Down again, from a row: back the same way.
      await gesture(row(), -150, 'finger');
      const back = await settled(p.page);
      expect(down - back).toBeGreaterThanOrEqual(100);
      // A mouse wheel over a row, the same.
      await gesture(row(), 150, 'wheel');
      expect((await settled(p.page)) - back).toBeGreaterThanOrEqual(100);
      // The list never moved on its own, and the document never did.
      expect(p.list.scrollTop).toBe(0);
      expect(document.scrollingElement?.scrollTop ?? 0).toBe(0);
    });
  }

  it('915 × 412 on its side: the list keeps a drag on its rows and scrolls itself, the screen stays', async () => {
    const p = await phone(915, 412, 'en-GB');
    expect(p.upright).toBe(false);
    expect(getComputedStyle(p.list).overflowY).toBe('auto');
    expect(getComputedStyle(p.list).overscrollBehaviorY).toBe('contain');
    const row = rowsInView(p)[1];
    if (row === undefined) throw new Error('no row in view');
    await gesture(row, 150, 'finger');
    expect(await settled(p.list)).toBeGreaterThanOrEqual(100);
    expect(p.page.scrollTop).toBe(0);
    expect(document.scrollingElement?.scrollTop ?? 0).toBe(0);
  });
});

describe('Settings on the folded phone on its side, 882 × 344 (US-68)', () => {
  const settingsPane = async (
    second: typeof LIBRARY,
  ): Promise<{ readonly s: Languages; readonly pane: Element }> => {
    await browser.viewport(882, 344);
    document.documentElement.setAttribute('data-ui', 'touch');
    const catalogue = listsCatalogue(LISTS);
    const s = await startLanguages({
      uiMode: 'touch',
      locale: 'fr-FR',
      settings: true,
      catalogue,
      saved: [
        { nickname: 'Trial Monday', libraryKey: LIBRARY, catalogue },
        { nickname: 'Spare', libraryKey: second, catalogue: listsCatalogue(LISTS) },
      ],
    });
    await frames();
    expect(part(s.host, 'page').classList.contains(styles['sideBySide'] ?? 'none')).toBe(true);
    return { s, pane: part(s.host, 'choice') };
  };
  const inPane = (pane: Element, element: Element): boolean =>
    box(element).top >= box(pane).top - 0.5 && box(element).bottom <= box(pane).bottom + 0.5;

  it('two servers: the chooser first, then each switch and Reset scroll into view', async () => {
    const { s, pane } = await settingsPane(SECOND);
    const chooser = s.host.querySelector<HTMLElement>('main [aria-haspopup="menu"]');
    if (chooser === null) throw new Error('no chooser');
    expect(inPane(pane, chooser)).toBe(true);
    expect(tappable(chooser)).toBe(true);
    // In the sentence's place (CHORE-LIVE-15): three of the switches show before any scroll.
    expect(s.text()).not.toContain(languagesFr['languages.settings.intro']);
    expect(inPane(pane, s.switchOf('English'))).toBe(true);
    const reset = s.button(languagesFr['languages.reset']);
    // Reset doesn't stay over the pane: the switches have all of it.
    expect(inPane(pane, reset)).toBe(false);
    for (const each of [s.switchOf('Français'), s.switchOf(languagesFr['languages.switch.sub'])]) {
      each.scrollIntoView({ block: 'nearest' });
      await frames();
      expect(inPane(pane, each)).toBe(true);
      expect(tappable(each)).toBe(true);
    }
    reset.scrollIntoView({ block: 'nearest' });
    await frames();
    expect(inPane(pane, reset)).toBe(true);
  });

  it('one server: no chooser, and Reset stays at the bottom of the pane, as before', async () => {
    const { s, pane } = await settingsPane(LIBRARY);
    expect(s.host.querySelector('main [aria-haspopup="menu"]')).toBeNull();
    expect(s.text()).toContain(languagesFr['languages.settings.intro']);
    expect(inPane(pane, s.button(languagesFr['languages.reset']))).toBe(true);
  });
});

describe('the review list on the TV layout, without an arrow (CHORE-SCREEN-20)', () => {
  it('turns under a finger, and the lift ticks no row', async () => {
    await browser.viewport(1920, 1080);
    document.documentElement.setAttribute('data-ui', 'tv');
    const s = await startLanguages({ uiMode: 'tv', catalogue: listsCatalogue(LISTS) });
    await atRest();
    const list = s.host.querySelector<HTMLElement>('main [role="list"]');
    if (list === null) throw new Error('no review list');
    const ticked = (): number => list.querySelectorAll('[aria-checked="true"]').length;
    const [top, before] = [box(list).top, ticked()];
    const from = onScreen(0.75, 0.8);
    await swipe(from, onScreen(0.75, 0.4));
    expect(top - box(list).top).toBeGreaterThan(1080 * 0.25);
    await swipe(onScreen(0.75, 0.4), from);
    expect(box(list).top).toBeCloseTo(top, 0);
    expect(ticked()).toBe(before);
  });
});

it('the Fold opened, 884 × 1104 (05 §3.5, §4.17): the choice pane on one page, the list on the other', async () => {
  const p = await phone(884, 1104, 'fr-FR');
  expect(p.upright).toBe(false);
  expect(box(p.choice).right).toBeLessThanOrEqual(442);
  expect(box(p.tabs).left).toBeGreaterThanOrEqual(441.5);
  expect(box(p.list).right).toBeLessThanOrEqual(884);
  expect(tappable(p.save)).toBe(true);
  expect(rowsInView(p).length).toBeGreaterThanOrEqual(10);
  expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(1105);
});
