import type { Clock } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { createOverlays, MAX_TOASTS, TOAST_MS } from './overlays.ts';
import type { FocusKeeper } from './types.ts';

/** A Clock whose timers run when the test advances it (04 §6.2: tests never sleep). */
function fakeClock() {
  let now = 0;
  let timers: { at: number; fn: () => void }[] = [];
  const clock: Clock = {
    now: () => now,
    monotonic: () => now,
    after(ms, fn) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
  };
  const advance = (ms: number) => {
    now += ms;
    const due = timers.filter((t) => t.at <= now);
    timers = timers.filter((t) => t.at > now);
    for (const timer of due) timer.fn();
  };
  return { clock, advance, pending: () => timers.length };
}

function setup() {
  const log: string[] = [];
  let restorable = true;
  let saves = 0;
  const focus: FocusKeeper = {
    save: () => {
      saves += 1;
      return `focus ${String(saves)}`;
    },
    restore(saved) {
      log.push(`restore ${String(saved)}`);
      return restorable;
    },
    enter(container) {
      log.push(`enter ${container.id}`);
    },
  };
  const time = fakeClock();
  const overlays = createOverlays({
    clock: time.clock,
    focus,
    focusScreen: () => log.push('screen'),
  });
  const element = (id: string) => {
    const el = document.createElement('div');
    el.id = id;
    return el;
  };
  return {
    overlays,
    log,
    time,
    element,
    setRestorable: (value: boolean) => {
      restorable = value;
    },
  };
}

const content = () => null;

describe('dialogs', () => {
  it('opens on top, takes the focus once shown, and gives it back to the opener on close', () => {
    const { overlays, log, element } = setup();
    const onClose = vi.fn();
    const close = overlays.openDialog({ render: content, onClose });
    expect(overlays.dialogOpen.get()).toBe(true);
    const [dialog] = overlays.state.get().dialogs;
    if (dialog === undefined) throw new Error('no dialog');
    overlays.dialogShown(dialog.key, element('dialog'));
    expect(log).toEqual(['enter dialog']);
    close();
    close(); // closing twice does nothing
    expect(overlays.dialogOpen.get()).toBe(false);
    expect(log).toEqual(['enter dialog', 'restore focus 1']);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith('action');
  });

  it('Back closes the top dialog as Cancel (05 §4.16), and reports when none is open', () => {
    const { overlays } = setup();
    const onClose = vi.fn();
    overlays.openDialog({ render: content, onClose });
    expect(overlays.closeTopDialog()).toBe(true);
    expect(onClose).toHaveBeenCalledWith('back');
    expect(overlays.closeTopDialog()).toBe(false);
  });

  it('a dialog over a dialog: only the top one takes the focus; the one below gets it back', () => {
    const { overlays, log, element, setRestorable } = setup();
    overlays.openDialog({ render: content });
    const [lower] = overlays.state.get().dialogs;
    if (lower === undefined) throw new Error('no dialog');
    overlays.dialogShown(lower.key, element('lower'));
    overlays.openDialog({ render: content });
    const upper = overlays.state.get().dialogs[1];
    if (upper === undefined) throw new Error('no dialog');
    overlays.dialogShown(lower.key, element('lower')); // not the top: no focus
    overlays.dialogShown(upper.key, element('upper'));
    overlays.dialogShown(999, element('unknown'));
    expect(log).toEqual(['enter lower', 'enter upper']);
    // The upper dialog's opener (in the lower dialog) is gone: the lower dialog gets the focus.
    setRestorable(false);
    overlays.closeTopDialog();
    expect(log.slice(2)).toEqual(['restore focus 2', 'enter lower']);
    // The screen's opener is gone too: the screen gets the focus.
    overlays.closeTopDialog();
    expect(log.slice(4)).toEqual(['restore focus 1', 'screen']);
  });

  it('closing a lower dialog leaves the focus in the top one', () => {
    const { overlays, log } = setup();
    const closeLower = overlays.openDialog({ render: content });
    overlays.openDialog({ render: content });
    closeLower();
    expect(log).toEqual([]);
    expect(overlays.state.get().dialogs).toHaveLength(1);
  });

  it('the screen changing dismisses every dialog without moving the focus', () => {
    const { overlays, log } = setup();
    expect(overlays.dismissDialogs()).toBeUndefined();
    const reasons: string[] = [];
    overlays.openDialog({ render: content, onClose: (r) => reasons.push(`lower ${r}`) });
    overlays.openDialog({ render: content, onClose: (r) => reasons.push(`upper ${r}`) });
    expect(overlays.dismissDialogs()).toEqual({ focus: 'focus 1' });
    expect(reasons).toEqual(['upper navigation', 'lower navigation']);
    expect(log).toEqual([]);
    expect(overlays.dialogOpen.get()).toBe(false);
  });

  it('render gets the close function', () => {
    const { overlays } = setup();
    const onClose = vi.fn();
    overlays.openDialog({ render: content, onClose });
    overlays.state.get().dialogs[0]?.close();
    expect(onClose).toHaveBeenCalledWith('action');
  });
});

describe('toasts', () => {
  it(`stay ${String(TOAST_MS)} ms by default, or as long as asked, and never touch the focus`, () => {
    const { overlays, log, time } = setup();
    overlays.showToast({ text: 'Saved' });
    overlays.showToast({ text: 'Longer', durationMs: 5000 });
    expect(overlays.state.get().toasts.map((t) => t.text)).toEqual(['Saved', 'Longer']);
    time.advance(TOAST_MS - 1);
    expect(overlays.state.get().toasts).toHaveLength(2);
    time.advance(1);
    expect(overlays.state.get().toasts.map((t) => t.text)).toEqual(['Longer']);
    time.advance(2000);
    expect(overlays.state.get().toasts).toEqual([]);
    expect(log).toEqual([]);
    expect(overlays.dialogOpen.get()).toBe(false);
  });

  it('dismissing one early cancels its timer', () => {
    const { overlays, time } = setup();
    const dismiss = overlays.showToast({ text: 'Saved' });
    dismiss();
    dismiss();
    expect(overlays.state.get().toasts).toEqual([]);
    expect(time.pending()).toBe(0);
  });

  it(`keeps the ${String(MAX_TOASTS)} newest`, () => {
    const { overlays, time } = setup();
    for (const text of ['a', 'b', 'c', 'd']) overlays.showToast({ text });
    expect(overlays.state.get().toasts.map((t) => t.text)).toEqual(['b', 'c', 'd']);
    expect(time.pending()).toBe(MAX_TOASTS);
  });

  it('stop cancels the timers and clears the layer', () => {
    const { overlays, time } = setup();
    overlays.showToast({ text: 'Saved' });
    overlays.openDialog({ render: content });
    overlays.stop();
    expect(time.pending()).toBe(0);
    expect(overlays.state.get()).toEqual({ dialogs: [], toasts: [] });
  });
});
