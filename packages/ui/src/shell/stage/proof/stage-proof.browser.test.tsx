// PROOF (UI-13b design; docs/briefs/UI-13b.md §3): the stage's types alone are enough for the walls of
// Home, Live TV, a film, a series with its plot, Receive, Welcome and a failure whose sentence names
// three accounts in French, at each level of the lamp. The scenes speak through the hooks, the drawing
// reads the stores, and this file measures both in a real Chromium at the TV's 1920 × 1080: every box
// where 05 §3.2 puts it, no title or sentence cut, nothing over anything else, every word readable on
// the light, and an Arabic name that turns nothing but itself.
//
// Pictures for the eye, never committed (OD-12): `VITE_STAGE_SHOTS=1 pnpm exec vitest run --project
// ui-layout stage-proof` writes one PNG per scene into the git-ignored out/ui-13b/.
import { writable, type Clock, type InputEvent } from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { createImagePipeline } from '../../../components/image-pipeline.ts';
import spriteUrl from '../../../icons/sprite.svg';
import baseCss from '../../../styles/base.css?raw';
import { appFontCss, latinFontLoaded } from '../../../styles/test-support.ts';
import tokensCss from '../../../styles/tokens.css?raw';
import { screenScope } from '../../navigation.ts';
import type { AppContext, TopSection } from '../../types.ts';
import { createStage } from '../stage-store.ts';
import type { StageControl, StageLight, StageSpec } from '../types.ts';
import { WINDOW_FADE_MS, WINDOW_PATIENCE_MS } from '../window-model.ts';
import { Drawing } from './drawing.test-support.tsx';
import { ARABIC, Film, Home, SCENES, THREE_ACCOUNTS, type Scene } from './scenes.test-support.tsx';

/** The TV's page: 1920 × 1080, so 16 px to the rem, the TV px of docs/05. */
const WIDTH = 1920;
const HEIGHT = 1080;
const SCREEN = 7;

const env = (import.meta as { readonly env?: Readonly<Record<string, string | undefined>> }).env;
const shots = env?.VITE_STAGE_SHOTS !== undefined;

const clock: Clock = {
  now: () => Date.now(),
  monotonic: () => performance.now(),
  after: (ms, fn) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

const sheet = document.createElement('style');
beforeAll(async () => {
  sheet.textContent = [tokensCss, appFontCss(), baseCss].join('\n');
  document.head.prepend(sheet);
  document.documentElement.dataset.ui = 'tv';
  await page.viewport(WIDTH, HEIGHT);
  await latinFontLoaded();
});
afterAll(() => {
  sheet.remove();
  delete document.documentElement.dataset.ui;
});

let root: HTMLElement | undefined;
let engine: FocusEngine;
let stage: StageControl;
let context: AppContext;
const route = writable<StageSpec | null>(null);
const section = writable<string | null>(null);

afterEach(() => {
  const gone = root;
  if (gone !== undefined) void act(() => render(null, gone));
  gone?.remove();
  root = undefined;
});

/** Draws `scene` as the shell does when a route is entered: its stage first, then its screen. */
function open(scene: Scene, screen = SCREEN): void {
  if (root === undefined) {
    root = document.createElement('div');
    document.body.append(root);
    engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
    stage = createStage({ route, section });
    // What the hooks, the pipeline's hook and the drawing read; a real context has the rest.
    context = { clock, stage, images: createImagePipeline({ clock }) } as unknown as AppContext;
  }
  const at = root;
  void act(() => {
    route.set(scene.route);
    section.set(scene.routeSection);
    render(
      <Drawing
        context={context}
        engine={engine}
        stage={stage}
        clock={clock}
        section={scene.topLine satisfies TopSection | null}
        screen={screen}
      >
        {scene.view()}
      </Drawing>,
      at,
    );
  });
}

const pause = (ms: number): Promise<void> =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

const settled = async (): Promise<void> => {
  await document.fonts.ready;
  await expect.poll(() => document.querySelector('[data-picture="coming"]')).toBeNull();
  await pause(200);
};

const part = (name: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-part="${name}"]`);
  if (found === null) throw new Error(`no ${name} on the stage`);
  return found;
};
const parts = (name: string): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`));

const box = (el: Element): { x: number; y: number; right: number; bottom: number } => {
  const rect = el.getBoundingClientRect();
  return { x: rect.left, y: rect.top, right: rect.right, bottom: rect.bottom };
};

/**
 * The lines a text is set on: their own boxes, not the element's. What the element cuts (the end of
 * a line after its ellipsis, the lines a clamped text keeps under its foot) isn't seen, nor counted.
 */
function linesOf(el: HTMLElement): DOMRect[] {
  const range = document.createRange();
  range.selectNodeContents(el);
  const seen = el.getBoundingClientRect();
  const lines: DOMRect[] = [];
  for (const rect of Array.from(range.getClientRects())) {
    const left = Math.max(rect.left, seen.left);
    const right = Math.min(rect.right, seen.right);
    if (right <= left || (rect.top + rect.bottom) / 2 > seen.bottom) continue;
    const last = lines[lines.length - 1];
    if (last === undefined || Math.abs(rect.top - last.top) > last.height / 2) {
      lines.push(new DOMRect(left, rect.top, right - left, rect.height));
    } else {
      const start = Math.min(last.left, left);
      const width = Math.max(last.right, right) - start;
      lines[lines.length - 1] = new DOMRect(start, last.top, width, last.height);
    }
  }
  return lines;
}

/** 05 §3.2: `--table-top`, then the window's left, top, width and height. */
const PLACES: Readonly<
  Record<keyof typeof SCENES, readonly [number, readonly [number, number, number, number] | null]>
> = {
  home: [678, [960, 48, 864, 632]],
  homeLaptop: [678, [960, 48, 864, 632]],
  live: [376, [1404, 48, 420, 330]],
  film: [768, [960, 48, 864, 722]],
  filmLaptop: [768, [960, 48, 864, 722]],
  filmArabic: [768, [960, 48, 864, 722]],
  series: [660, [1012, 48, 812, 614]],
  seriesFull: [660, [1012, 48, 812, 614]],
  receive: [768, [1164, 48, 660, 722]],
  welcome: [768, [960, 48, 864, 722]],
  welcomeNoServer: [768, [960, 48, 864, 722]],
  failureFull: [658, [1206, 48, 618, 612]],
  failureLow: [658, [1206, 48, 618, 612]],
  failureFaint: [658, [1206, 48, 618, 612]],
  failureArabic: [658, [1206, 48, 618, 612]],
  films: [270, null],
  // §2.14: the poster stands whole in the same window.
  filmPoster: [768, [960, 48, 864, 722]],
  filmIcon: [768, [960, 48, 864, 722]],
  filmOrnament: [768, [960, 48, 864, 722]],
};

/** The wall's own keys. */
const KEYS = `[data-focus-id="${screenScope(SCREEN)}/wall/keys"] button`;

const NAMES = Object.keys(SCENES) as (keyof typeof SCENES)[];

describe('every wall, from the types alone', () => {
  it.each(NAMES)('%s stands where 05 §3.2 puts it, whole', async (name) => {
    open(SCENES[name]);
    const [tableTop, place] = PLACES[name];
    // Before the picture is there, and before any chunk: from the route and the wall's words.
    expect(box(part('table')).y).toBeCloseTo(tableTop, 0);
    await settled();

    const said = ['title', 'code', 'sentence', 'facts', 'chips', 'plot', 'thread', 'thread-words'];
    const words = said.flatMap(parts);
    const keys = Array.from(document.querySelectorAll<HTMLElement>(KEYS));
    const end = place === null ? WIDTH - 96 : place[0];
    for (const el of [...words, ...keys]) {
      const at = box(el);
      const label = `${el.dataset.part ?? 'key'} of ${name}`;
      expect(at.x, `${label}: the start`).toBeGreaterThanOrEqual(95.5);
      expect(at.right, `${label}: the end`).toBeLessThanOrEqual(end + 0.5);
      expect(at.y, `${label}: the top line`).toBeGreaterThanOrEqual(111.5);
      expect(at.bottom, `${label}: the table`).toBeLessThanOrEqual(tableTop);
    }
    // One under the other; over a poster grid, one beside the other.
    for (const a of words) {
      for (const b of words) {
        if (a === b || a.compareDocumentPosition(b) !== Node.DOCUMENT_POSITION_FOLLOWING) continue;
        const [first, second] = [box(a), box(b)];
        const apart = first.bottom <= second.y + 0.5 || first.right <= second.x + 0.5;
        expect(apart, `${a.dataset.part} and ${b.dataset.part} of ${name}`).toBe(true);
      }
    }
    // What must never be cut (types.ts): no line of the title or the sentence is left out. By half a
    // line, because a glyph's own box is taller than the line heights of 05 §2.4.
    for (const el of [...parts('title'), ...parts('sentence')]) {
      const line = parseFloat(getComputedStyle(el).lineHeight);
      expect(el.scrollHeight - el.clientHeight, `${el.dataset.part} of ${name}`).toBeLessThan(
        line / 2,
      );
    }
    for (const el of parts('code')) expect(linesOf(el)).toHaveLength(1);
    const frames = parts('window').map((el) => el.getBoundingClientRect());
    expect(
      frames.map((frame) => [frame.left, frame.top, frame.width, frame.height].map(Math.round)),
    ).toEqual(place === null ? [] : [place.map(Math.round)]);
  });

  it('the laptop’s Home has its thread over its keys', async () => {
    open(SCENES.homeLaptop);
    await settled();
    const [thread, key] = [box(part('thread')), box(document.querySelector(KEYS) as Element)];
    expect(thread.right - thread.x).toBeGreaterThan(400);
    expect(thread.bottom).toBeLessThanOrEqual(key.y);
  });

  it('the laptop’s film page, begun: a plot of three lines, the thread with its words, the keys', async () => {
    open(SCENES.filmLaptop);
    await settled();
    expect(linesOf(part('plot'))).toHaveLength(3);
    const [plot, thread, line] = [part('plot'), part('thread'), part('thread-words')].map(box);
    if (plot === undefined || thread === undefined || line === undefined) throw new Error('no box');
    const keys = Array.from(document.querySelectorAll<HTMLElement>(KEYS));
    // Beside the thread, on its height, whole: the thread gives way to them.
    expect(linesOf(part('thread-words'))).toHaveLength(1);
    expect(line.x).toBeGreaterThan(thread.right);
    expect((line.y + line.bottom) / 2).toBeCloseTo((thread.y + thread.bottom) / 2, 0);
    expect(thread.right - thread.x).toBeGreaterThan(240);
    expect(line.y).toBeGreaterThanOrEqual(plot.bottom);
    expect(keys).toHaveLength(4);
    for (const key of keys) expect(box(key).y).toBeGreaterThanOrEqual(line.bottom);
    // What is said aloud: the words, and where Resume starts from. Not the thread.
    expect(part('thread-words').closest('[aria-hidden]')).toBeNull();
    expect(part('thread').querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(keys[0]?.getAttribute('aria-label')).toBe('Reprendre à 56:00');
  });

  it.runIf(shots).each(NAMES)('%s, for the eye', async (name) => {
    open(SCENES[name]);
    await settled();
    void act(() => {
      engine.focus(engine.focused.get()?.id ?? `${screenScope(SCREEN)}/card-1`);
    });
    await pause(100);
    const file = `out/ui-13b/${SCENES[name].name}.png`;
    expect(await page.screenshot({ path: `../../../../../../${file}` })).toContain(file);
  });
});

describe('the light a page stands in (DESIGN.md §3)', () => {
  const LIGHTS: readonly (readonly [keyof typeof SCENES, StageLight])[] = [
    ['home', 'home'],
    ['live', 'live'],
    ['films', 'films'],
    // One level down the shell has no section: the route names its light.
    ['film', 'films'],
    ['filmLaptop', 'films'],
    ['series', 'series'],
    // The player's route is `off`: its failure names it.
    ['failureLow', 'films'],
    ['receive', 'home'],
  ];
  it.each(LIGHTS)('%s: %s', (name, light) => {
    open(SCENES[name]);
    expect(document.documentElement.dataset.light).toBe(light);
  });
});

describe('Arabic names on a French wall (US-61 AC4; 05 §7.6, §7.8)', () => {
  const direction = (el: Element): string => getComputedStyle(el).direction;
  /** Where a name stands inside its line. */
  const nameIn = (el: Element, name: string): DOMRect => {
    const text = el.firstChild;
    const at = (text?.textContent ?? '').indexOf(name);
    if (text === null || at < 0) throw new Error(`no ${name} in the line`);
    const range = document.createRange();
    range.setStart(text, at);
    range.setEnd(text, at + name.length);
    return range.getBoundingClientRect();
  };

  it('a failure: our sentences run from the left, the name they begin with first', async () => {
    open(SCENES.failureArabic);
    await settled();
    for (const [el, name] of [
      [part('title'), ARABIC.title],
      [part('sentence'), ARABIC.account],
    ] as const) {
      expect(direction(el), name).toBe('ltr');
      expect(nameIn(el, name).left, name).toBeCloseTo(96, -1);
    }
  });

  it('a film: its name and its plot run from the right, at their row’s start; its facts don’t', async () => {
    open(SCENES.filmArabic);
    await settled();
    for (const name of ['title', 'plot']) {
      expect(direction(part(name)), name).toBe('rtl');
      expect(box(part(name)).x, name).toBeCloseTo(96, 0);
    }
    const facts = part('facts');
    expect(direction(facts)).toBe('ltr');
    // The year, the genre, the account, in the order they were said.
    const [genre, account] = [nameIn(facts, ARABIC.genre), nameIn(facts, ARABIC.account)];
    expect(genre.left).toBeGreaterThan(box(facts).x);
    expect(account.left).toBeGreaterThan(genre.right);
  });

  it('the notice: an account’s name doesn’t turn its line either', () => {
    open({ ...SCENES.home, view: () => <Home account={ARABIC.account} /> });
    const line = part('notice').querySelector('span');
    expect(line === null ? null : direction(line)).toBe('ltr');
  });
});

describe('a failure that names three accounts in French', () => {
  it.each([
    ['failureFull', 1],
    ['failureLow', 0.667],
    ['failureFaint', 0.333],
  ] as const)('%s: three lines, none cut, the lamp at %s', async (name, strength) => {
    open(SCENES[name]);
    await settled();
    const sentence = part('sentence');
    expect(sentence.textContent).toBe(THREE_ACCOUNTS);
    expect(linesOf(sentence)).toHaveLength(3);
    const lamp = document.querySelector('[data-part="lamp"]');
    expect(lamp === null ? null : Number(getComputedStyle(lamp).opacity)).toBeCloseTo(strength, 2);
    expect(parts('veil')).toHaveLength(1);
  });
});

/** One press, down and up, as the input source gives it. */
function press(action: InputEvent['action']): void {
  void act(() => {
    for (const phase of ['down', 'up'] as const) {
      engine.handle({ action, phase, heldMs: 0, at: performance.now(), source: 'keys' });
    }
  });
}

const focusedId = (): string | undefined => engine.focused.get()?.id;
const inScreen = (id: string): string => `${screenScope(SCREEN)}/${id}`;

describe('the wall in the path of the keys (docs/briefs/UI-13b.md §3)', () => {
  it('Up from the table enters the wall at its keys, then the plot; Down comes back to the card', () => {
    open(SCENES.series);
    void act(() => engine.focus(inScreen('card-2')));
    press('up');
    expect(focusedId()).toBe(inScreen('wall/favourite'));
    press('right');
    expect(focusedId()).toBe(inScreen('wall/more'));
    press('up');
    expect(focusedId()).toBe(inScreen('wall/plot'));
    // One level down there is no section: the plot is the top.
    press('up');
    expect(focusedId()).toBe(inScreen('wall/plot'));
    press('down');
    press('down');
    expect(focusedId()).toBe(inScreen('card-2'));
  });

  it('without keys it enters at the plot; without either it isn’t there at all', () => {
    open(SCENES.film);
    void act(() => engine.focus(inScreen('play')));
    press('up');
    expect(focusedId()).toBe(inScreen('wall/plot'));
    open(SCENES.live);
    void act(() => engine.focus(inScreen('card-1')));
    press('up');
    expect(focusedId()).toBe('header/tab.live');
    press('down');
    expect(focusedId()).toBe(inScreen('card-1'));
  });

  it('on the laptop, Home’s own keys stand between the sections and its first row', () => {
    open(SCENES.homeLaptop);
    void act(() => engine.focus(inScreen('card-1')));
    press('up');
    expect(focusedId()).toBe(inScreen('wall/resume'));
    press('up');
    expect(focusedId()).toBe('header/tab.home');
  });

  it('on the laptop, a poster grid’s keys stand between the sections and the grid', () => {
    open(SCENES.films);
    void act(() => engine.focus('header/tab.movies'));
    press('down');
    expect(focusedId()).toBe(inScreen('wall/from'));
    press('down');
    expect(focusedId()).toBe(inScreen('card-1'));
  });

  it('is saved with its screen, so Back gives a wall key its focus back', () => {
    open(SCENES.series);
    void act(() => engine.focus(inScreen('wall/more')));
    const saved = engine.snapshot(screenScope(SCREEN));
    open(SCENES.film, SCREEN + 1);
    void act(() => engine.focus(`${screenScope(SCREEN + 1)}/play`));
    open(SCENES.series);
    void act(() => engine.restore(saved));
    expect(focusedId()).toBe(inScreen('wall/more'));
  });
});

describe('the window’s picture', () => {
  it('a poster stands whole in it, on the table: 05 §2.14', async () => {
    open(SCENES.filmPoster);
    await settled();
    const { x, y, right, bottom } = box(
      document.querySelector('[data-picture="on"] img') as Element,
    );
    expect([right - x, bottom - y].map(Math.round)).toEqual([427, 640]);
    expect((x + right) / 2).toBeCloseTo(960 + 864 / 2, 0);
    expect(bottom).toBeCloseTo(48 + 722, 0);
  });

  // Vite serves each module as a request: the browser's list of 250 is full before the first test.
  beforeEach(() => performance.clearResourceTimings());

  /** The icons' sprite, a same-origin file this package serves: each query is another picture. */
  const served = (name: string): string => new URL(`${spriteUrl}?${name}`, location.href).href;
  const requests = (url: string): number =>
    performance.getEntriesByType('resource').filter((entry) => entry.name === url).length;
  const withPicture = (name: string): Scene => ({
    ...SCENES.film,
    view: () => <Film picture={{ kind: 'backdrop', url: served(name), seed: name }} />,
  });
  const shownNow = (): string | undefined =>
    document.querySelector<HTMLImageElement>('[data-picture="on"] img')?.src;

  it('is asked for once: the element that loads it is the one that is shown', async () => {
    const url = served('stage-one');
    open(withPicture('stage-one'));
    const loading = document.querySelector('[data-picture="coming"] img');
    expect(loading).not.toBeNull();
    await settled();
    expect(shownNow()).toBe(url);
    expect(document.querySelector('[data-picture="on"] img')).toBe(loading);
    expect(requests(url)).toBe(1);
  });

  it('keeps the last one until the next is decoded, then two for the time of a fade', async () => {
    open(withPicture('stage-two'));
    await settled();
    const [before, after] = [served('stage-two'), served('stage-three')];
    open(withPicture('stage-three'));
    // The words change now, the picture after the rest.
    expect(shownNow()).toBe(before);
    expect(requests(after)).toBe(0);
    let most = 0;
    let gap = false;
    while (shownNow() !== after) {
      most = Math.max(most, document.querySelectorAll('[data-picture]').length);
      gap ||= document.querySelector('[data-picture="on"]') === null;
      await pause(16);
    }
    expect([most <= 2, gap]).toEqual([true, false]);
    await pause(250);
    expect(document.querySelectorAll('[data-picture]')).toHaveLength(1);
    expect([requests(before), requests(after)]).toEqual([1, 1]);
  });

  it('wanted again while it leaves, it stands again: Back within the fade', async () => {
    // The fade lasts until the test is over, so that a slow machine is still inside it.
    const after = clock.after.bind(clock);
    const timers = vi
      .spyOn(clock, 'after')
      .mockImplementation((ms, fn) => after(ms === WINDOW_FADE_MS ? 60_000 : ms, fn));
    try {
      open(withPicture('stage-four'));
      await settled();
      const first = document.querySelector('[data-picture="on"] img');
      expect(first).not.toBeNull();
      open(withPicture('stage-five'));
      await expect.poll(shownNow).toBe(served('stage-five'));
      expect(document.querySelector('[data-picture="under"] img')).toBe(first);

      open(withPicture('stage-four'), SCREEN + 1);
      const stands = (): void => {
        expect(document.querySelector('[data-picture="on"] img')).toBe(first);
        expect(document.querySelector('[data-picture="coming"]')).toBeNull();
      };
      stands();
      // Nor does the ornament take its place once a request's second is over.
      await pause(WINDOW_PATIENCE_MS + 200);
      stands();
      expect(requests(served('stage-four'))).toBe(1);
    } finally {
      timers.mockRestore();
    }
  });
});

// ---- The words on the light (05 §2.2, §2.12, §7.1) ----

const linear = (byte: number): number => {
  const c = byte / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (r: number, g: number, b: number): number =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** What is behind the words: the stage's own pixels, with the words made invisible. */
async function ground(): Promise<ImageData> {
  const hide = document.createElement('style');
  hide.textContent =
    '[data-part="title"], [data-part="code"], [data-part="sentence"], [data-part="facts"], [data-part="plot"], [data-part="thread-words"] { opacity: 0 !important; }';
  document.head.append(hide);
  await pause(50);
  const base64 = await page.screenshot({ save: false });
  hide.remove();
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context2d = canvas.getContext('2d');
  if (context2d === null) throw new Error('no 2d canvas');
  context2d.drawImage(image, 0, 0, WIDTH, HEIGHT);
  return context2d.getImageData(0, 0, WIDTH, HEIGHT);
}

/** The lowest contrast a text has anywhere on its own lines, and where. */
function worst(el: HTMLElement, pixels: ImageData): { ratio: number; x: number; y: number } {
  const [r = 0, g = 0, b = 0] = (getComputedStyle(el).color.match(/\d+/g) ?? []).map(Number);
  const ink = luminance(r, g, b);
  const low = { ratio: Infinity, x: 0, y: 0 };
  for (const line of linesOf(el)) {
    for (let y = Math.round(line.top); y < line.bottom; y += 4) {
      for (let x = Math.round(line.left); x < line.right; x += 4) {
        const at = (y * WIDTH + x) * 4;
        const back = luminance(
          pixels.data[at] ?? 0,
          pixels.data[at + 1] ?? 0,
          pixels.data[at + 2] ?? 0,
        );
        const ratio = (Math.max(ink, back) + 0.05) / (Math.min(ink, back) + 0.05);
        if (ratio < low.ratio) Object.assign(low, { ratio, x, y });
      }
    }
  }
  return low;
}

/**
 * 05 §7.1. A failure burns low or faint (05 §4.14), so its words go further toward the lamp than on
 * a full one; `full` is drawn there to see the level, and no screen asks for it.
 */
const least = (name: keyof typeof SCENES): number => (name === 'failureFull' ? 3.5 : 4.5);

describe('every word readable on its own light (05 §7.1: 4.5)', () => {
  it.each(NAMES)('%s', async (name) => {
    open(SCENES[name]);
    await settled();
    const pixels = await ground();
    const kinds = ['title', 'code', 'sentence', 'facts', 'plot', 'thread-words'];
    const lows = kinds.flatMap((kind) => parts(kind).map((el) => ({ kind, ...worst(el, pixels) })));
    expect(lows).not.toHaveLength(0);
    expect(lows.filter((low) => low.ratio < least(name))).toEqual([]);
  });
});
