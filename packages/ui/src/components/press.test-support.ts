// Real presses in a real Chromium, for the browser tests of what a press may move (CHORE-FORM-16,
// -17; 05 §4.2) and of the TV's pages moved without the arrows (CHORE-SCREEN-20): the mouse, its
// wheel and a finger through the DevTools protocol, as the system sends them.
// Imported by browser tests only.
import { expect } from 'vitest';
import { cdp } from 'vitest/browser';
import { atRest } from '../shell/test-support.tsx';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import statesCss from '../styles/states.css?raw';
import tokensCss from '../styles/tokens.css?raw';

// The playwright provider gives `cdp()` a `send` at run time (Chromium only); its own typing would
// bring Playwright's Node types into this browser package (as platform-web's db tests have it).
declare module 'vitest/browser' {
  interface CDPSession {
    send(method: string, params?: Readonly<Record<string, unknown>>): Promise<unknown>;
  }
}

/** The global stylesheet ahead of the CSS Modules, as the composition root has it. */
export function addGlobalStyles(): void {
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
}

export const reducedMotion = (on: boolean): Promise<unknown> =>
  cdp().send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : '' }],
  });

/** A place in the top page's CSS px, where the browser's input lands. */
export interface At {
  readonly x: number;
  readonly y: number;
}

/** The middle of `element`, or `share` of its height down from its top. */
export function placeOn(element: Element, share = 0.5): At {
  const box = element.getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return { x: frame.left + box.left + box.width / 2, y: frame.top + box.top + box.height * share };
}

export const mouse = (
  kind: 'mouseMoved' | 'mousePressed' | 'mouseReleased',
  at: At,
): Promise<unknown> =>
  cdp().send('Input.dispatchMouseEvent', {
    type: kind,
    ...at,
    ...(kind === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }),
  });

type Pointer = 'mouse' | 'finger';

/** `at` pressed. A finger's `mousedown`, `mouseup` and click all come as it lifts. */
export const pressDown = (by: Pointer, at: At): Promise<unknown> =>
  by === 'mouse'
    ? mouse('mousePressed', at)
    : cdp().send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });

/** The press at `at` let go. */
export const letGo = (by: Pointer, at: At): Promise<unknown> =>
  by === 'mouse'
    ? mouse('mouseReleased', at)
    : cdp().send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

/** Several fingers at once: each where it is now, in the order they came down. */
export const fingers = (type: 'touchStart' | 'touchMove', ...at: At[]): Promise<unknown> =>
  cdp().send('Input.dispatchTouchEvent', { type, touchPoints: at });

/** The system takes the finger that is down, as Android does for its Back gesture. */
export const takeFinger = (): Promise<unknown> =>
  cdp().send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });

/** The finger that is down moves to `to`, as a drag does, in steps from `from`. */
export async function dragTo(from: At, to: At, steps = 8): Promise<void> {
  for (let i = 1; i <= steps; i += 1) {
    const part = (a: number, b: number): number => a + ((b - a) * i) / steps;
    const at = { x: part(from.x, to.x), y: part(from.y, to.y) };
    await cdp().send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at] });
  }
}

/** Nothing moved for longer than this, and the browser no longer counts a lift as a flick. */
const HELD_MS = 100;

/**
 * A finger laid on `from`, dragged to `to`, held and lifted; all at rest. Held: after a flick under a
 * dialog, which the page leaves to the browser, the browser flings for up to a second though nothing
 * scrolls, and the next tap only stops that, in the next test too (CHORE-FLAKE-22).
 */
export async function swipe(from: At, to: At): Promise<void> {
  await pressDown('finger', from);
  await dragTo(from, to);
  await new Promise((resolve) => setTimeout(resolve, HELD_MS));
  await letGo('finger', to);
  await atRest();
}

/** A place on the screen, as shares of its width and height. */
export function onScreen(x: number, y: number): At {
  const { left, top } = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return { x: left + window.innerWidth * x, y: top + window.innerHeight * y };
}

/** The wheel turned over `at`, by `px`: 100 a notch, down when positive. */
export const wheelOver = (at: At, px: number): Promise<unknown> =>
  cdp().send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at, deltaX: 0, deltaY: px });

/** Where the owner fills in a form: the TV and the laptop with a mouse, the folded phone by hand. */
export const LAYOUTS = [
  { on: 'TV, 1920 × 1080', ui: 'tv', size: [1920, 1080], by: 'mouse' },
  { on: 'desktop, 1366 × 768', ui: 'desktop', size: [1366, 768], by: 'mouse' },
  { on: 'phone, 384 × 800', ui: 'touch', size: [384, 800], by: 'finger' },
] as const satisfies readonly {
  readonly on: string;
  readonly ui: 'tv' | 'desktop' | 'touch';
  readonly size: readonly [number, number];
  readonly by: Pointer;
}[];

/** A click or a tap in a field or in the paste box, which is then edited; all at rest. */
export async function enter(by: Pointer, input: HTMLElement): Promise<void> {
  input.scrollIntoView({ block: 'nearest' });
  const at = placeOn(input);
  await pressDown(by, at);
  await letGo(by, at);
  await atRest();
  expect(document.activeElement).toBe(input);
}

/** Where its middle is: a pressed button is drawn a little smaller, around it. */
function middle(element: Element): number {
  const { top, height } = element.getBoundingClientRect();
  return top + height / 2;
}

/**
 * `target` pressed at `share` of its height and held until nothing moves any more, then let go: it
 * may not have moved when the release comes. A finger's own `mousedown` and `mouseup` come one after
 * the other as it lifts, so where the target stands is read at each.
 */
export async function pressHeld(by: Pointer, target: Element, share = 0.5): Promise<void> {
  target.scrollIntoView({ block: 'nearest' });
  await atRest();
  const places: number[] = [];
  const read = (): void => void places.push(middle(target));
  const events = ['mousedown', 'mouseup'] as const;
  for (const kind of events) document.addEventListener(kind, read, true);
  const at = placeOn(target, share);
  await pressDown(by, at);
  await atRest();
  await letGo(by, at);
  for (const kind of events) document.removeEventListener(kind, read, true);
  expect(places).toHaveLength(2);
  expect.soft(places[1]).toBeCloseTo(places[0] ?? NaN, 1);
  await atRest();
}
