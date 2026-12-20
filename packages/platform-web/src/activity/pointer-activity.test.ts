// The pointer activity adapter (US-47 AC2; core/app/playback `ActivitySource`) in a real Chromium,
// on the real document: the browser's own pointer and wheel events, as a finger, a pen or a mouse
// sends them. The controller's side (the live idle count and the watchdog restarted by a tap) is
// shown on its fake clock in core/app/playback/release.test.ts.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPointerActivity, type PointerActivity } from './pointer-activity.ts';

let now: number;
let activity: PointerActivity;
let seen: number[];

const pointer = (type: string, pointerType: string, x = 10, y = 10): void => {
  document.dispatchEvent(
    new PointerEvent(type, { pointerType, clientX: x, clientY: y, bubbles: true }),
  );
};

beforeEach(() => {
  now = 1_000;
  seen = [];
  activity = createPointerActivity({ document, clock: { monotonic: () => now } });
  activity.subscribe((at) => seen.push(at));
});

afterEach(() => {
  activity.dispose();
});

describe('createPointerActivity (US-47 AC2)', () => {
  it('a tap, a pen, a click and a wheel turn are input, each with Clock.monotonic()', () => {
    pointer('pointerdown', 'touch');
    now = 2_000;
    pointer('pointerdown', 'pen');
    now = 3_000;
    pointer('pointerdown', 'mouse');
    now = 4_000;
    document.dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true }));
    expect(seen).toEqual([1_000, 2_000, 3_000, 4_000]);
  });

  it('a finger’s moves count; a mouse’s only when it moved since the last one', () => {
    pointer('pointermove', 'touch', 5, 5);
    // The first mouse move, and one with the pointer still (content scrolling under it): none.
    pointer('pointermove', 'mouse', 10, 10);
    pointer('pointermove', 'mouse', 10, 10);
    expect(seen).toEqual([1_000]);
    now = 2_000;
    pointer('pointermove', 'mouse', 12, 10);
    expect(seen).toEqual([1_000, 2_000]);
  });

  it('seen on the capture phase: an element that stops the event doesn’t hide it; nothing is prevented', () => {
    const button = document.createElement('button');
    document.body.append(button);
    button.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
    });
    const event = new PointerEvent('pointerdown', {
      pointerType: 'touch',
      bubbles: true,
      cancelable: true,
    });
    button.dispatchEvent(event);
    button.remove();
    expect(seen).toEqual([1_000]);
    expect(event.defaultPrevented).toBe(false);
  });

  it('an unsubscribed listener hears nothing more; dispose() removes the browser listeners', () => {
    const other: number[] = [];
    const off = activity.subscribe((at) => other.push(at));
    pointer('pointerdown', 'touch');
    off();
    pointer('pointerdown', 'touch');
    expect(other).toEqual([1_000]);
    activity.dispose();
    pointer('pointerdown', 'touch');
    expect(seen).toEqual([1_000, 1_000]);
  });
});
