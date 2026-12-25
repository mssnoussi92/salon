// The focus engine's behaviour (US-11a), part 2: handle(), the DOM focus and the ring, and free
// zones. References: DESIGN.md §5–§7, ADR-0006 §2, 05 §5.3, PRD US-11 AC1, AC6, US-13.
import { writable, type InputAction } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FOCUS_NUDGE_ATTRIBUTE } from './dom.ts';
import { createFocusEngine } from './engine.ts';
import { button, harness, place, pool, ringed } from './test-harness.ts';
import { FREE_ZONE_MAX, type FocusSource, type FocusTarget } from './types.ts';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('handle(event) (DESIGN.md §6)', () => {
  it('arrows move one step on down and on each repeat; an up is not a move', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'rail', type: 'row', count: 10 });
    engine.focus('rail');
    expect(press('right')).toBe(true);
    expect(press('right', 'repeat')).toBe(true);
    expect(press('right', 'repeat')).toBe(true);
    expect(at()).toEqual({ id: 'rail', index: 3 });
    expect(press('right', 'up')).toBe(false);
    expect(at()).toEqual({ id: 'rail', index: 3 });
  });

  it('with nothing focused, the first arrow or OK focuses the root entry and is consumed', () => {
    const keys = harness();
    expect(keys.press('down')).toBe(true); // nothing registered: consumed, nothing to focus
    const first = button('first');
    const click = vi.spyOn(first, 'click');
    keys.engine.register({ id: 'first', type: 'item' }, () => first);
    keys.engine.register({ id: 'second', type: 'item' });
    expect(keys.press('down')).toBe(true);
    expect(keys.at()).toEqual({ id: 'first' });
    const ok = harness();
    ok.engine.register({ id: 'first', type: 'item' }, () => first);
    expect(ok.press('ok')).toBe(true);
    expect(ok.at()).toEqual({ id: 'first' });
    expect(click).not.toHaveBeenCalled();
  });

  it('onAction runs on the focused node, then its ancestors up to the nearest trap, before the default', () => {
    const { engine, at, press } = harness();
    const calls: string[] = [];
    const spy = (name: string, answer: boolean | undefined) => () => {
      calls.push(name);
      return answer;
    };
    engine.register({ id: 'page', type: 'zone', layout: 'column', onAction: spy('page', true) });
    engine.register({
      id: 'row',
      type: 'zone',
      layout: 'row',
      parent: 'page',
      onAction: spy('row', false),
    });
    engine.register({ id: 'a', type: 'item', parent: 'row', onAction: spy('a', undefined) });
    engine.register({ id: 'b', type: 'item', parent: 'row' });
    engine.focus('a');
    expect(press('right')).toBe(true);
    expect(calls).toEqual(['a', 'row', 'page']);
    expect(at()).toEqual({ id: 'a' }); // the page consumed it before the move
    calls.length = 0;
    engine.register({
      id: 'dlg',
      type: 'trap',
      layout: 'row',
      parent: 'page',
      onAction: spy('dlg', false),
    });
    engine.register({ id: 'dlg/x', type: 'item', parent: 'dlg', onAction: spy('x', undefined) });
    expect(press('red')).toBe(false);
    expect(calls).toEqual(['x', 'dlg']);
  });

  it('onAction true consumes; "native" stops the engine and returns false (a text field being edited)', () => {
    const { engine, at, press } = harness();
    const parent = vi.fn(() => true);
    let editing = true;
    engine.register({ id: 'form', type: 'zone', layout: 'column', onAction: parent });
    engine.register({
      id: 'field',
      type: 'item',
      parent: 'form',
      onAction: (event) => (editing && event.action !== 'down' ? 'native' : undefined),
    });
    engine.register({ id: 'next', type: 'item', parent: 'form' });
    engine.focus('field');
    expect(press('left')).toBe(false);
    expect(press('ok')).toBe(false);
    expect(parent).not.toHaveBeenCalled();
    editing = false;
    parent.mockReturnValue(false);
    expect(press('down')).toBe(true);
    expect(at()).toEqual({ id: 'next' });
  });

  it('OK clicks the focused element on down and consumes its repeat and up, so Enter or Space never activates twice', () => {
    const { engine, press } = harness();
    const play = button('play');
    const click = vi.spyOn(play, 'click');
    engine.register({ id: 'play', type: 'item' }, () => play);
    engine.focus('play');
    expect(press('ok')).toBe(true);
    expect(press('ok', 'repeat')).toBe(true);
    expect(press('ok', 'up')).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('OK on a position that is not rendered is consumed and does nothing', () => {
    const { engine, press } = harness();
    const tiles = pool(0, 3);
    const clicks = Array.from({ length: 3 }, (_, i) =>
      vi.spyOn(tiles.tile(i) as HTMLElement, 'click'),
    );
    engine.register({ id: 'g', type: 'grid', count: 40, columns: 4 }, tiles.lookup);
    engine.focus('g', { index: 30 });
    expect(press('ok')).toBe(true);
    for (const click of clicks) expect(click).not.toHaveBeenCalled();
  });

  it('back calls onBack(at) on the focused node, then its ancestors up to the nearest trap; true consumes', () => {
    const { engine, at, press } = harness();
    const zoneBack = vi.fn(() => true);
    engine.register({ id: 'main', type: 'zone', layout: 'column', onBack: zoneBack });
    // US-12 AC5: past the first line Back goes to the first item; on the first line it bubbles.
    engine.register({
      id: 'grid',
      type: 'grid',
      parent: 'main',
      count: 60,
      columns: 6,
      onBack: (pos) => {
        if ((pos.index ?? 0) < 6) return false;
        engine.focus('grid', { index: 0 });
        return true;
      },
    });
    engine.focus('grid', { index: 20 });
    expect(press('back')).toBe(true);
    expect(at()).toEqual({ id: 'grid', index: 0 });
    expect(zoneBack).not.toHaveBeenCalled();
    expect(press('back')).toBe(true);
    expect(zoneBack).toHaveBeenCalledWith({ id: 'grid', index: 0 });
  });

  it('back acts on down only: its repeat and up are consumed without calling onBack', () => {
    const { engine, press } = harness();
    const onBack = vi.fn(() => false);
    engine.register({ id: 'a', type: 'item', onBack });
    engine.focus('a');
    expect(press('back', 'repeat')).toBe(true);
    expect(press('back', 'up')).toBe(true);
    expect(onBack).not.toHaveBeenCalled();
    expect(press('back')).toBe(false);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('an unconsumed back returns false, so the shell closes the overlay or pops the screen (03 §3.6)', () => {
    const { engine, press } = harness();
    expect(press('back')).toBe(false); // nothing focused
    engine.register({ id: 'a', type: 'item' });
    engine.focus('a');
    expect(press('back')).toBe(false);
  });

  it('media, colour, digit, menu and channel actions have no default: false unless onAction consumes them', () => {
    const { engine, press } = harness();
    const others: readonly InputAction[] = [
      'menu',
      'playPause',
      'play',
      'pause',
      'stop',
      'fastForward',
      'rewind',
      'channelUp',
      'channelDown',
      'red',
      'green',
      'yellow',
      'blue',
      'digit0',
      'digit9',
    ];
    expect(others.map((a) => press(a))).toEqual(others.map(() => false));
    engine.register({ id: 'player', type: 'item', onAction: (e) => e.action === 'playPause' });
    engine.focus('player');
    expect(others.map((a) => press(a))).toEqual(others.map((a) => a === 'playPause'));
  });

  it('with the focus behind an open trap that has nothing to focus yet, no onAction or onBack runs', () => {
    const { engine, at, press } = harness();
    const onBack = vi.fn(() => true); // US-12 AC5: the grid would take Back to its first item
    const onAction = vi.fn(() => true);
    engine.register({ id: 'grid', type: 'grid', count: 60, columns: 6, onBack, onAction });
    engine.focus('grid', { index: 20 });
    engine.register({ id: 'menu', type: 'trap', layout: 'column' });
    expect(at()).toEqual({ id: 'grid', index: 20 });
    expect(press('back')).toBe(false); // it reaches the shell, which closes the overlay
    expect(press('red')).toBe(false);
    expect(press('ok')).toBe(true); // enters the trap, which has nothing yet: nothing happens
    expect(onBack).not.toHaveBeenCalled();
    expect(onAction).not.toHaveBeenCalled();
    expect(at()).toEqual({ id: 'grid', index: 20 });
  });

  it('a key move cancels a pending focus() or restore()', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'a', type: 'item' });
    engine.focus('a');
    engine.focus('later');
    press('down');
    engine.register({ id: 'later', type: 'item' });
    expect(at()).toEqual({ id: 'a' });
    engine.restore({ scope: 's', focused: { id: 's/g', index: 3 }, memory: [] });
    press('up');
    engine.register({ id: 's/g', type: 'grid', count: 9, columns: 3 });
    expect(at()).toEqual({ id: 'a' });
  });
});

describe('an edge answers (DESIGN.md §6; 05 §2.9)', () => {
  const nudges = (): (string | null)[] =>
    Array.from(document.querySelectorAll(`[${FOCUS_NUDGE_ATTRIBUTE}]`)).map((element) =>
      element.getAttribute(FOCUS_NUDGE_ATTRIBUTE),
    );
  const row = () => {
    const h = harness();
    h.engine.register({ id: 'row', type: 'zone', layout: 'row' });
    const a = button('a');
    const b = button('b');
    h.engine.register({ id: 'a', type: 'item', parent: 'row' }, () => a);
    h.engine.register({ id: 'b', type: 'item', parent: 'row' }, () => b);
    h.engine.focus('a');
    return { ...h, a, b };
  };

  afterEach(() => vi.useRealTimers());

  it('an arrow that cannot move the focus names itself on the focused element for 150 ms', () => {
    vi.useFakeTimers();
    const { press, a, at } = row();
    for (const arrow of ['left', 'up', 'down'] as const) {
      expect(press(arrow)).toBe(true);
      expect(at()).toEqual({ id: 'a' });
      expect(a.getAttribute(FOCUS_NUDGE_ATTRIBUTE)).toBe(arrow);
      vi.advanceTimersByTime(150);
      expect(nudges()).toEqual([]);
    }
  });

  it('a move, and a key held at the edge, say nothing', () => {
    vi.useFakeTimers();
    const { press } = row();
    press('right');
    expect(nudges()).toEqual([]);
    press('right', 'repeat');
    press('right', 'repeat');
    expect(nudges()).toEqual([]);
  });

  it('goes with the focus: the next element never keeps it', () => {
    vi.useFakeTimers();
    const { press, a, b } = row();
    press('left');
    expect(a.hasAttribute(FOCUS_NUDGE_ATTRIBUTE)).toBe(true);
    press('right');
    expect(nudges()).toEqual([]);
    press('right');
    expect(b.getAttribute(FOCUS_NUDGE_ATTRIBUTE)).toBe('right');
  });
});

describe('DOM focus, the ring and reveal (DESIGN.md §7; US-11 AC1, AC6; 05 §5.3 rules 7, 9)', () => {
  it('the focused element gets focusClass and focus({ preventScroll: true }); exactly one element has the class', () => {
    const { engine, press } = harness();
    const a = button('a');
    const b = button('b');
    const focusA = vi.spyOn(a, 'focus');
    engine.register({ id: 'a', type: 'item' }, () => a);
    engine.register({ id: 'b', type: 'item' }, () => b);
    engine.focus('a');
    expect(focusA).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(a);
    expect(ringed()).toEqual([a]);
    press('down');
    expect(document.activeElement).toBe(b);
    expect(ringed()).toEqual([b]);
  });

  it('uses options.focusClass, and queueMicrotask when no defer is given', async () => {
    const engine = createFocusEngine({ dir: writable('ltr'), focusClass: 'ring' });
    const zone = button('zone');
    const child = button('child');
    const reads = place(child, 0, 0, 10, 10);
    engine.register({ id: 'z', type: 'zone', layout: 'free' }, () => zone);
    engine.register({ id: 'c', type: 'item', parent: 'z' }, () => child);
    engine.focus('c');
    expect(ringed('ring')).toEqual([child]);
    expect(reads.calls).toBe(0);
    await Promise.resolve();
    expect(reads.calls).toBe(1);
  });

  it('reveal(at, source) runs on the focused node, then each ancestor, before the DOM focus, synchronously', () => {
    const { engine } = harness();
    const log: string[] = [];
    const el = button('item');
    vi.spyOn(el, 'focus').mockImplementation(() => log.push(`focus:${String(ringed().length)}`));
    engine.register({
      id: 'outer',
      type: 'zone',
      layout: 'column',
      reveal: () => log.push('outer'),
    });
    engine.register({
      id: 'inner',
      type: 'zone',
      layout: 'row',
      parent: 'outer',
      reveal: (at, source) => log.push(`inner:${at.id}:${source}`),
    });
    engine.register(
      { id: 'item', type: 'item', parent: 'inner', reveal: () => log.push('item') },
      () => el,
    );
    engine.focused.subscribe(() => log.push('store'));
    engine.focus('item');
    expect(log).toEqual(['item', 'inner:item:program', 'outer', 'focus:1', 'store']);
  });

  it('a target that is not rendered changes the store now and gets the DOM focus at its node’s rendered()', () => {
    const { engine, at } = harness();
    const tiles = pool();
    const reg = engine.register({ id: 'g', type: 'grid', count: 100, columns: 5 }, tiles.lookup);
    engine.focus('g', { index: 42 });
    expect(at()).toEqual({ id: 'g', index: 42 });
    expect(ringed()).toEqual([]);
    tiles.render(35, 50);
    reg.rendered();
    expect(ringed()).toEqual([tiles.tile(42)]);
    expect(document.activeElement).toBe(tiles.tile(42));
    reg.rendered(); // nothing changed: nothing to do
    expect(ringed()).toEqual([tiles.tile(42)]);
  });

  it('rendered() moves the class when a recycled tile now shows another index', () => {
    const { engine } = harness();
    const tiles = pool(0, 6);
    const reg = engine.register({ id: 'rail', type: 'row', count: 20 }, tiles.lookup);
    engine.focus('rail', { index: 2 });
    const first = tiles.tile(2);
    tiles.render(3, 9); // the tile that showed 2 now shows another index
    expect(ringed()).toEqual([first]);
    reg.rendered();
    expect(ringed()).toEqual([]);
    tiles.render(0, 6);
    reg.rendered();
    expect(ringed()).toEqual([tiles.tile(2)]);
  });

  it('the focused store notifies once per move, with { id, index }', () => {
    const { engine, press } = harness();
    engine.register({ id: 'g', type: 'grid', count: 10, columns: 5 });
    engine.focus('g', { index: 1 });
    const seen: (FocusTarget | null)[] = [];
    engine.focused.subscribe((t) => seen.push(t));
    press('right');
    engine.focus('g', { index: 2 }); // already there: no notification
    press('right', 'up');
    expect(seen).toEqual([{ id: 'g', index: 2 }]);
  });

  it('a pointer move (US-13) focuses like a key move and passes source "pointer" to reveal', () => {
    const { engine, at, press } = harness();
    const sources: FocusSource[] = [];
    engine.register({
      id: 'g',
      type: 'grid',
      count: 30,
      columns: 6,
      reveal: (_, s) => sources.push(s),
    });
    engine.focus('g', { index: 9, source: 'pointer' });
    press('right'); // the arrows continue from the hovered tile
    expect(at()).toEqual({ id: 'g', index: 10 });
    expect(sources).toEqual(['pointer', 'keys']);
  });

  it('followDom(el) adopts the node of el through data-focus-id and data-focus-index, with no reveal or re-focus', () => {
    const { engine, at } = harness();
    const reveal = vi.fn();
    const tiles = pool(0, 8);
    tiles.container.setAttribute('data-focus-id', 'g');
    const item = button('item');
    item.setAttribute('data-focus-id', 'item');
    const label = document.createElement('span');
    item.append(label);
    const zone = button('zone');
    zone.setAttribute('data-focus-id', 'zone');
    engine.register({ id: 'g', type: 'grid', count: 8, columns: 4, reveal }, tiles.lookup);
    engine.register({ id: 'item', type: 'item', reveal }, () => item);
    engine.register({ id: 'zone', type: 'zone', layout: 'row' }, () => zone);
    const tile = tiles.tile(5) as HTMLElement;
    const focus = vi.spyOn(tile, 'focus');
    engine.followDom(tile);
    expect(at()).toEqual({ id: 'g', index: 5 });
    expect(ringed()).toEqual([tile]);
    expect(reveal).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
    engine.followDom(label);
    expect(at()).toEqual({ id: 'item' });
    // Nothing the engine can adopt: no owner, a container, an index out of range, an unknown ID.
    const loose = button('loose');
    engine.followDom(loose);
    engine.followDom(zone);
    (tiles.tile(7) as HTMLElement).setAttribute('data-focus-index', '99');
    engine.followDom(tiles.tile(7) as HTMLElement);
    engine.followDom(tiles.container);
    loose.setAttribute('data-focus-id', 'unknown');
    engine.followDom(loose);
    expect(at()).toEqual({ id: 'item' });
  });

  it('followDom ignores the focusin of the engine’s own focus() call', () => {
    const { engine } = harness();
    const a = button('a');
    a.setAttribute('data-focus-id', 'a');
    const b = button('b');
    b.setAttribute('data-focus-id', 'b');
    engine.register({ id: 'a', type: 'item' }, () => a);
    engine.register({ id: 'b', type: 'item' }, () => b);
    const follow = vi.fn((event: FocusEvent) => engine.followDom(event.target as Element));
    document.addEventListener('focusin', follow);
    const seen = vi.fn();
    engine.focused.subscribe(seen);
    const focusA = vi.spyOn(a, 'focus');
    engine.focus('a');
    engine.followDom(a);
    document.removeEventListener('focusin', follow);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(focusA).toHaveBeenCalledTimes(1);
  });
});

/** The layout reads a key press must never make (04 §7.3). */
const LAYOUT_GETTERS = [
  'offsetTop',
  'offsetLeft',
  'offsetWidth',
  'offsetHeight',
  'clientWidth',
  'clientHeight',
  'scrollTop',
] as const;

/** A login form (S02) in a free zone at (100, 100): fields in a column, Show to the right of Password. */
function form(h: ReturnType<typeof harness>, layout: 'free' | 'column' = 'free') {
  const zone = button('form');
  const zoneReads = place(zone, 100, 100, 400, 300);
  const els = {
    server: button('server'),
    user: button('user'),
    pass: button('pass'),
    show: button('show'),
    check: button('check'),
  };
  const reads = {
    server: place(els.server, 110, 110, 200, 40),
    user: place(els.user, 110, 160, 200, 40),
    pass: place(els.pass, 110, 210, 200, 40),
    show: place(els.show, 320, 210, 60, 40),
    check: place(els.check, 110, 260, 200, 40),
  };
  h.engine.register({ id: 'form', type: 'zone', layout }, () => zone);
  for (const [id, el] of Object.entries(els)) {
    h.engine.register({ id, type: 'item', parent: 'form' }, () => el);
  }
  const total = (): number =>
    zoneReads.calls + Object.values(reads).reduce((sum, r) => sum + r.calls, 0);
  return { zone, els, reads, zoneReads, total };
}

describe('free zones (DESIGN.md §5; ADR-0006 §2)', () => {
  it('relayout(zoneId) reads each child rect once, relative to the zone’s own rect', () => {
    const h = harness();
    const f = form(h);
    expect(h.queued()).toBe(1); // one batch for the zone and its five children
    h.flush();
    expect(f.zoneReads.calls).toBe(1);
    expect(Object.values(f.reads).map((r) => r.calls)).toEqual([1, 1, 1, 1, 1]);
    h.engine.relayout('form');
    expect(f.total()).toBe(12);
    h.engine.relayout('server'); // not a free zone: nothing to measure
    h.engine.relayout('missing');
    expect(f.total()).toBe(12);
  });

  it('handle() reads no layout: no getBoundingClientRect, offset* or client* call during a key press', () => {
    const h = harness();
    const f = form(h);
    h.flush();
    const before = f.total();
    const proto = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    const rects = vi.spyOn(Element.prototype, 'getClientRects');
    const getters = LAYOUT_GETTERS.flatMap((name) => {
      const owner = [HTMLElement.prototype, Element.prototype].find(
        (proto) => Object.getOwnPropertyDescriptor(proto, name)?.get !== undefined,
      );
      return owner === undefined
        ? []
        : [vi.spyOn(owner as unknown as Record<string, number>, name, 'get')];
    });
    h.engine.focus('server');
    for (const action of ['down', 'down', 'right', 'left', 'down', 'up', 'ok'] as const)
      h.press(action);
    expect(h.at()).toEqual({ id: 'pass' });
    expect(f.total()).toBe(before);
    expect(proto).not.toHaveBeenCalled();
    expect(rects).not.toHaveBeenCalled();
    expect(getters.length).toBeGreaterThan(0);
    for (const getter of getters) expect(getter).not.toHaveBeenCalled();
  });

  it('moves to the nearest child in the arrow’s physical direction, cross-axis overlap first, ties by order', () => {
    const h = harness();
    const f = form(h);
    h.flush();
    h.engine.focus('pass');
    h.press('right');
    expect(h.at()).toEqual({ id: 'show' });
    h.press('down'); // Check is the only child below Show
    expect(h.at()).toEqual({ id: 'check' });
    h.engine.focus('user');
    h.press('right'); // Show is beyond and to the right, without overlap: still the nearest
    expect(h.at()).toEqual({ id: 'show' });
    h.press('left');
    expect(h.at()).toEqual({ id: 'pass' });
    expect(f.total()).toBe(6);

    // Overlap beats distance; equal distances go by order.
    const g = harness();
    const zone = button('z');
    place(zone, 0, 0, 600, 300);
    const at = (name: string, left: number, top: number, width = 100) => {
      const el = button(name);
      place(el, left, top, width, 40);
      return () => el;
    };
    g.engine.register({ id: 'z', type: 'zone', layout: 'free' }, () => zone);
    g.engine.register({ id: 'a', type: 'item', parent: 'z' }, at('a', 0, 0));
    g.engine.register({ id: 'near', type: 'item', parent: 'z' }, at('near', 150, 50));
    g.engine.register({ id: 'far', type: 'item', parent: 'z' }, at('far', 400, 0));
    g.engine.register({ id: 'e', type: 'item', parent: 'z', order: -1 }, at('e', 60, 100, 40));
    g.engine.register({ id: 'd', type: 'item', parent: 'z' }, at('d', 0, 100, 40));
    g.flush();
    g.engine.focus('a');
    g.press('right');
    expect(g.at()).toEqual({ id: 'far' });
    g.engine.focus('a');
    g.press('down');
    expect(g.at()).toEqual({ id: 'e' });
    g.press('up');
    expect(g.at()).toEqual({ id: 'a' });
  });

  it('one that stands beside another is never the way from it, nor it from that one (§4.2)', () => {
    const h = harness();
    const zone = button('z');
    place(zone, 0, 0, 400, 400);
    h.engine.register({ id: 'z', type: 'zone', layout: 'free' }, () => zone);
    const child = (name: string, top: number, beside?: string) => {
      const el = button(name);
      place(el, 0, top, 100, 40);
      const at = { id: name, type: 'item', parent: 'z' } as const;
      h.engine.register(beside === undefined ? at : { ...at, beside }, () => el);
    };
    child('rows', 0);
    child('stars', 50, 'rows');
    child('below', 100);
    h.flush();
    h.engine.focus('rows');
    h.press('down');
    expect(h.at()).toEqual({ id: 'below' });
    h.press('up');
    expect(h.at()).toEqual({ id: 'stars' });
    h.press('up');
    expect(h.at()).toEqual({ id: 'stars' });
  });

  it('enters on the remembered child, else defaultChild, else the top inline-start child', () => {
    const setup = (dir: 'ltr' | 'rtl', defaultChild?: string) => {
      const h = harness(dir);
      const zone = button('z');
      place(zone, 0, 0, 400, 200);
      const child = (name: string, left: number, top: number) => {
        const el = button(name);
        place(el, left, top, 80, 40);
        return () => el;
      };
      h.engine.register({ id: 'top', type: 'item' });
      h.engine.register(
        defaultChild === undefined
          ? { id: 'z', type: 'zone', layout: 'free' }
          : { id: 'z', type: 'zone', layout: 'free', defaultChild },
        () => zone,
      );
      h.engine.register({ id: 'bottom', type: 'item', parent: 'z' }, child('bottom', 0, 100));
      h.engine.register({ id: 'end', type: 'item', parent: 'z' }, child('end', 300, 0.4));
      h.engine.register({ id: 'start', type: 'item', parent: 'z' }, child('start', 0, 0));
      h.engine.register({ id: 'twin', type: 'item', parent: 'z' }, child('twin', 300, 0));
      h.engine.register({ id: 'hidden', type: 'item', parent: 'z' });
      return h;
    };
    const ltr = setup('ltr');
    ltr.engine.focus('z');
    expect(ltr.at()).toEqual({ id: 'bottom' }); // not measured yet: order
    ltr.flush();
    ltr.engine.focus('z');
    expect(ltr.at()).toEqual({ id: 'bottom' }); // remembered
    ltr.engine.forget();
    ltr.engine.focus('z');
    expect(ltr.at()).toEqual({ id: 'start' });
    const rtl = setup('rtl');
    rtl.flush();
    rtl.engine.focus('z');
    expect(rtl.at()).toEqual({ id: 'end' }); // the right edge, then by order
    const preset = setup('ltr', 'bottom');
    preset.flush();
    preset.engine.focus('z');
    expect(preset.at()).toEqual({ id: 'bottom' });
  });

  it('a child registered or removed after mount schedules one re-measure of its zone through options.defer', () => {
    const h = harness();
    const f = form(h);
    h.flush();
    const late = button('late');
    place(late, 110, 310, 200, 40); // below Check
    const reg = h.engine.register({ id: 'late', type: 'item', parent: 'form' }, () => late);
    h.engine.register({ id: 'late2', type: 'item', parent: 'form' });
    expect(h.queued()).toBe(1);
    h.engine.focus('check');
    h.press('down');
    expect(h.at()).toEqual({ id: 'check' }); // not measured yet
    h.flush();
    expect(f.zoneReads.calls).toBe(2);
    h.press('down');
    expect(h.at()).toEqual({ id: 'late' });
    reg.unregister(); // the focus moves on; the zone is measured again
    expect(h.queued()).toBe(1);
    h.flush();
    expect(f.zoneReads.calls).toBe(3);
  });

  it('relayout() with no ID re-measures every registered free zone', () => {
    const h = harness();
    const f = form(h);
    const rowEl = button('row');
    const rowReads = place(rowEl, 0, 0, 10, 10);
    h.engine.register({ id: 'row', type: 'zone', layout: 'row' }, () => rowEl);
    const other = button('other');
    const otherReads = place(other, 0, 500, 100, 100);
    h.engine.register({ id: 'other', type: 'zone', layout: 'free' }, () => other);
    h.flush();
    h.engine.relayout();
    expect(f.zoneReads.calls).toBe(2);
    expect(otherReads.calls).toBe(2);
    expect(rowReads.calls).toBe(0);
  });

  it('a child without an element at measure time is unreachable by geometry until the next relayout', () => {
    const h = harness();
    form(h);
    let shown: HTMLElement | null = null;
    const late = button('late');
    place(late, 110, 310, 200, 40); // below Check
    h.engine.register({ id: 'late', type: 'item', parent: 'form' }, () => shown);
    h.flush();
    h.engine.focus('check');
    h.press('down');
    expect(h.at()).toEqual({ id: 'check' });
    shown = late;
    h.engine.relayout('form');
    h.press('down');
    expect(h.at()).toEqual({ id: 'late' });
  });

  it('a stale cache gives a wrong move, never an exception or a layout read', () => {
    const h = harness();
    const f = form(h);
    h.flush();
    // Show moves above Server; the cache still has it beside Password.
    place(f.els.show, 110, 50, 60, 40);
    h.engine.focus('pass');
    expect(() => h.press('right')).not.toThrow();
    expect(h.at()).toEqual({ id: 'show' });
    expect(f.reads.show.calls).toBe(1);
    // A child removed since the measure: skipped until the re-measure.
    h.engine.focus('pass');
    h.engine.register({ id: 'show', type: 'item' }); // a duplicate moves it out of the zone
    h.press('right');
    expect(h.at()).toEqual({ id: 'pass' });
  });

  it('logs one warning when a free zone holds more than FREE_ZONE_MAX focusable children', () => {
    const h = harness();
    h.engine.register({ id: 'big', type: 'zone', layout: 'free' });
    for (let i = 0; i <= FREE_ZONE_MAX; i += 1) {
      h.engine.register({ id: `big/${String(i)}`, type: 'item', parent: 'big' });
    }
    h.flush();
    h.engine.relayout('big');
    expect(h.warnings).toEqual([
      {
        message: 'focus: a free zone holds too many children; make it a row, column or grid',
        fields: { id: 'big', children: FREE_ZONE_MAX + 1, max: FREE_ZONE_MAX },
      },
    ]);
  });

  it('moving the whole zone (a transform, a page scroll) keeps its cache valid', () => {
    const h = harness();
    const f = form(h);
    h.flush();
    // The page scrolls by 300 px: every rectangle moves, the cache is relative, nothing is read.
    place(f.zone, 100, -200, 400, 300);
    h.engine.focus('pass');
    h.press('right');
    expect(h.at()).toEqual({ id: 'show' });
    // A re-measure at the new place keeps the same relative layout.
    for (const [name, top] of [
      ['server', 110],
      ['user', 160],
      ['pass', 210],
      ['check', 260],
    ] as const) {
      place(f.els[name], 110, top - 300, 200, 40);
    }
    place(f.els.show, 320, -90, 60, 40);
    h.engine.relayout('form');
    h.press('down');
    expect(h.at()).toEqual({ id: 'check' });
  });

  it('a zone without an element measures its children from the page origin', () => {
    const h = harness();
    const a = button('a');
    const b = button('b');
    place(a, 0, 0, 50, 50);
    place(b, 100, 0, 50, 50);
    h.engine.register({ id: 'z', type: 'zone', layout: 'free' });
    h.engine.register({ id: 'a', type: 'item', parent: 'z' }, () => a);
    h.engine.register({ id: 'b', type: 'item', parent: 'z' }, () => b);
    h.flush();
    h.engine.focus('a');
    h.press('right');
    expect(h.at()).toEqual({ id: 'b' });
  });

  it('free zones use the physical arrow on their measured, already mirrored rectangles', () => {
    const h = harness('rtl');
    const zone = button('z');
    place(zone, 0, 0, 400, 100);
    const first = button('first');
    const second = button('second');
    place(first, 300, 0, 100, 40); // inline start is on the right in rtl
    place(second, 0, 0, 100, 40);
    h.engine.register({ id: 'z', type: 'zone', layout: 'free' }, () => zone);
    h.engine.register({ id: 'first', type: 'item', parent: 'z' }, () => first);
    h.engine.register({ id: 'second', type: 'item', parent: 'z' }, () => second);
    h.flush();
    h.engine.focus('z');
    expect(h.at()).toEqual({ id: 'first' });
    h.press('left');
    expect(h.at()).toEqual({ id: 'second' });
    h.press('right');
    expect(h.at()).toEqual({ id: 'first' });
  });

  it('a free zone and a column zone of the same form agree on the vertical moves', () => {
    for (const layout of ['free', 'column'] as const) {
      const h = harness();
      form(h, layout);
      h.flush();
      h.engine.focus('server');
      h.press('down');
      h.press('down');
      expect(h.at()).toEqual({ id: 'pass' });
    }
  });
});
