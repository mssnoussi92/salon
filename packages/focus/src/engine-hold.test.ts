// OK held, in the engine (UI-13b b5; J13; DESIGN.md §6): who hears it, and what becomes of the press.
// The rule itself, phase by phase: ok-hold.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { button, harness } from './test-harness.ts';
import type { FocusTarget } from './types.ts';

afterEach(() => document.body.replaceChildren());

/** A row of two cards, the first focused, in a zone that listens (`onHold`) or not. */
function cards(onHold?: (at: FocusTarget) => boolean) {
  const h = harness();
  const card = button('card');
  const click = vi.spyOn(card, 'click');
  const onAction = vi.fn<(event: { readonly phase: string }) => boolean>(() => false);
  h.engine.register({
    id: 'page',
    type: 'zone',
    layout: 'column',
    ...(onHold === undefined ? {} : { onHold }),
  });
  h.engine.register({ id: 'row', type: 'row', count: 2, parent: 'page', onAction }, () => card);
  h.engine.focus('row');
  const phases = (): string[] => onAction.mock.calls.map(([event]) => event.phase);
  return { ...h, click, phases };
}

describe('OK where nobody listens to a held one', () => {
  it('acts on its down, however long it is held', () => {
    const { press, click, phases } = cards();
    expect(press('ok')).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);
    press('ok', 'repeat', 500);
    press('ok', 'up', 600);
    expect(click).toHaveBeenCalledTimes(1);
    expect(phases()).toEqual(['down', 'repeat', 'up']);
  });
});

describe('OK under a node with onHold', () => {
  it('a press clicks when it is let go, its down and its up given together', () => {
    const held = vi.fn(() => true);
    const { press, click, phases } = cards(held);
    expect(press('ok')).toBe(true);
    expect(click).not.toHaveBeenCalled();
    expect(phases()).toEqual([]);
    expect(press('ok', 'up', 120)).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);
    expect(phases()).toEqual(['down', 'up']);
    expect(held).not.toHaveBeenCalled();
  });

  it('held for 500 ms: the shortcut, once, with the focused position; the release does nothing', () => {
    const held = vi.fn(() => true);
    const { press, click, phases } = cards(held);
    press('right');
    press('ok');
    press('ok', 'repeat', 450);
    expect(held).not.toHaveBeenCalled();
    press('ok', 'repeat', 500);
    press('ok', 'repeat', 550);
    expect(press('ok', 'up', 600)).toBe(true);
    expect(held.mock.calls).toEqual([[{ id: 'row', index: 1 }]]);
    expect(click).not.toHaveBeenCalled();
    expect(phases()).toEqual(['down']); // the arrow's
  });

  it('nobody takes it: the release is the press', () => {
    const { press, click } = cards(() => false);
    press('ok');
    press('ok', 'repeat', 500);
    expect(click).not.toHaveBeenCalled();
    press('ok', 'up', 600);
    expect(click).toHaveBeenCalledTimes(1);
    // A remote that never repeats: the same, on its only event.
    press('ok');
    press('ok', 'up', 900);
    expect(click).toHaveBeenCalledTimes(2);
  });

  it('the focused node first, then outward, up to the nearest trap', () => {
    const calls: string[] = [];
    const { engine, press } = cards(() => {
      calls.push('page');
      return true;
    });
    const says = (name: string, taken: boolean) => () => {
      calls.push(name);
      return taken;
    };
    engine.register({ id: 'item', type: 'item', parent: 'page', onHold: says('item', false) });
    engine.focus('item');
    press('ok');
    press('ok', 'repeat', 500);
    press('ok', 'up', 600);
    expect(calls).toEqual(['item', 'page']);
    // A sheet over the page: what is behind it hears nothing.
    calls.length = 0;
    engine.register({ id: 'sheet', type: 'trap', layout: 'column', parent: 'page' });
    const key = button('key');
    const click = vi.spyOn(key, 'click');
    engine.register({ id: 'key', type: 'item', parent: 'sheet' }, () => key);
    press('ok');
    expect(click).toHaveBeenCalledTimes(1);
    press('ok', 'repeat', 500);
    press('ok', 'up', 600);
    expect(calls).toEqual([]);
  });

  it('the focus moved under the key: neither the shortcut nor the press', () => {
    const held = vi.fn(() => true);
    const { engine, press, click } = cards(held);
    press('ok');
    engine.focus('row', { index: 1 });
    press('ok', 'repeat', 500);
    press('ok', 'up', 600);
    expect(held).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });
});
