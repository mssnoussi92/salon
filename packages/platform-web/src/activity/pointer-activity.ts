// Taps, clicks, mouse moves and the wheel, for the PlaybackController (US-47 AC2: "no input for
// 4 h"; core/app/playback `ActivitySource`, DESIGN.md §9, §9.1). The focus package's InputSource
// sends key presses only: a tap or a click goes to the page, and it just notes the input mode. So
// on the Fold 4 (OD-14) and a laptop, a person tapping the picture or moving the mouse over a live
// channel would still see "Still watching?" after 4 h. This adapter tells the controller of each,
// with `Clock.monotonic()`: the live idle count and the watchdog's start again, as for a key.
// - `pointerdown` of any pointer (finger, pen, mouse, the LG Magic Remote), and `wheel`;
// - `pointermove` of a mouse only when it moved since the last one: Chromium sends one when content
//   scrolls under a still pointer (the InputSource's own rule); a finger's moves count (a swipe).
// Listeners are passive and on the capture phase, so a component that stops an event's
// propagation doesn't hide it, and nothing here ever consumes or prevents anything. No secure-
// context API (ADR-0013), nothing logged.
import type { Clock, Unsubscribe } from '@salon/core/ports';

export interface PointerActivityDeps {
  /** Where the pointer events arrive: the document. */
  readonly document: Pick<Document, 'addEventListener' | 'removeEventListener'>;
  readonly clock: Pick<Clock, 'monotonic'>;
}

export interface PointerActivity {
  /** `listener` gets `Clock.monotonic()` of each tap, click, move or wheel turn. */
  subscribe(listener: (at: number) => void): Unsubscribe;
  /** Removes the browser listeners and every subscriber (tests; the root keeps it for good). */
  dispose(): void;
}

const OPTIONS: AddEventListenerOptions = { passive: true, capture: true };

export function createPointerActivity(deps: PointerActivityDeps): PointerActivity {
  const { document: doc, clock } = deps;
  let listeners: readonly ((at: number) => void)[] = [];
  /** Where the mouse was: a move event with the pointer still is no move. */
  let mouseAt: { readonly x: number; readonly y: number } | undefined;

  function tell(): void {
    const at = clock.monotonic();
    // `listeners` is replaced, never changed: one unsubscribing during the loop doesn't disturb it.
    for (const listener of listeners) listener(at);
  }

  const onDown = (): void => {
    tell();
  };
  const onMove = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') {
      const was = mouseAt;
      mouseAt = { x: event.clientX, y: event.clientY };
      if (was === undefined || (was.x === event.clientX && was.y === event.clientY)) return;
    }
    tell();
  };

  doc.addEventListener('pointerdown', onDown, OPTIONS);
  doc.addEventListener('pointermove', onMove, OPTIONS);
  doc.addEventListener('wheel', onDown, OPTIONS);

  return {
    subscribe(listener) {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((each) => each !== listener);
      };
    },
    dispose() {
      listeners = [];
      doc.removeEventListener('pointerdown', onDown, OPTIONS);
      doc.removeEventListener('pointermove', onMove, OPTIONS);
      doc.removeEventListener('wheel', onDown, OPTIONS);
    },
  };
}
