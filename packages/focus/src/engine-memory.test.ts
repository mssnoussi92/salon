// The focus engine's behaviour (US-11a), part 3: pending focus, snapshots and restore, count
// updates and rescue. References: DESIGN.md §8, 03 §3.6, 05 §5.3 rules 1 and 8, §5.5, US-11 AC2.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { harness } from './test-harness.ts';
import type { FocusSnapshot, FocusTarget, IndexKeys } from './types.ts';

afterEach(() => {
  document.body.replaceChildren();
});

/** Keys over a list of item IDs the test changes in place (a revalidation, a re-sort). */
function keyed(ids: string[]): IndexKeys {
  return { at: (i) => ids[i], indexOf: (key) => ids.indexOf(key) };
}

const range = (from: number, to: number): string[] =>
  Array.from({ length: to - from }, (_, i) => `k${String(from + i)}`);

describe('pending focus, snapshots and restore (DESIGN.md §8; US-11 AC2; 05 §5.5)', () => {
  it('focus() on a node not registered yet waits; it applies when the node registers with something to focus', () => {
    const { engine, at } = harness();
    engine.register({ id: 'here', type: 'item' });
    engine.focus('here');
    engine.focus('dialog-zone');
    engine.register({ id: 'dialog-zone', type: 'zone', layout: 'row' });
    expect(at()).toEqual({ id: 'here' }); // registered, but nothing to focus in it yet
    engine.register({ id: 'dialog-zone/ok', type: 'item', parent: 'dialog-zone' });
    expect(at()).toEqual({ id: 'dialog-zone/ok' });
  });

  it('a menu’s opener that goes while the menu closes isn’t waited for: back later, it takes no focus', () => {
    const { engine, at } = harness();
    engine.register({ id: 's', type: 'zone', layout: 'column' });
    const opener = engine.register({ id: 's/from', type: 'item', parent: 's' });
    engine.register({ id: 's/film', type: 'item', parent: 's' });
    engine.focus('s/from');
    const before = engine.snapshot('s');
    const menu = engine.register({ id: 'menu', type: 'trap', layout: 'column' });
    engine.register({ id: 'menu/all', type: 'item', parent: 'menu' });
    engine.restore(before); // the menu's choice closes it; it is still registered
    expect(at()).toEqual({ id: 'menu/all' });
    opener.unregister();
    menu.unregister();
    expect(at()).toEqual({ id: 's/film' });
    engine.register({ id: 's/from', type: 'item', parent: 's' });
    expect(at()).toEqual({ id: 's/film' });
  });

  it('focus(id, { index }) on an index node waits until count is above index', () => {
    const { engine, at } = harness();
    engine.register({ id: 'rail', type: 'row', count: 5 });
    engine.focus('rail');
    const grid = engine.register({ id: 'g', type: 'grid', count: 0, columns: 6 });
    engine.focus('g', { index: 30 });
    grid.update({ count: 20 });
    expect(at()).toEqual({ id: 'rail', index: 0 });
    grid.update({ count: 40 });
    expect(at()).toEqual({ id: 'g', index: 30 });
  });

  it('snapshot(scope) holds the focused position and the memory of IDs under the scope only, with keys', () => {
    const { engine } = harness();
    engine.register({ id: 's1', type: 'zone', layout: 'column' });
    engine.register({
      id: 's1/grid',
      type: 'grid',
      parent: 's1',
      count: 500,
      columns: 6,
      keys: keyed(range(0, 500)),
    });
    engine.register({ id: 's10', type: 'zone', layout: 'column' });
    engine.register({ id: 's10/list', type: 'column', parent: 's10', count: 9 });
    engine.register({ id: 's1x', type: 'item' });
    engine.focus('s10/list', { index: 2 });
    engine.focus('s1x');
    engine.focus('s1/grid', { index: 437 });
    const s1 = engine.snapshot('s1');
    expect(s1).toEqual({
      scope: 's1',
      focused: { id: 's1/grid', index: 437, key: 'k437' },
      memory: [
        { id: 's1', child: 's1/grid' },
        { id: 's1/grid', index: 437, key: 'k437' },
      ],
    });
    expect(JSON.parse(JSON.stringify(s1))).toEqual(s1); // plain data
    expect(engine.snapshot('s10')).toEqual({
      scope: 's10',
      focused: null,
      memory: [
        { id: 's10', child: 's10/list' },
        { id: 's10/list', index: 2 },
      ],
    });
    expect(engine.snapshot().scope).toBe('');
    expect(engine.snapshot().memory).toHaveLength(4);
  });

  it('restore() puts the memory back at once, so remembered() feeds the virtualiser’s first window', () => {
    const { engine } = harness();
    const snapshot: FocusSnapshot = {
      scope: 's1',
      focused: { id: 's1/grid', index: 437, key: 'k437' },
      memory: [
        { id: 's1', child: 's1/grid' },
        { id: 's1/grid', index: 437, key: 'k437' },
      ],
    };
    engine.restore(snapshot);
    expect(engine.remembered('s1/grid')).toEqual({ id: 's1/grid', index: 437, key: 'k437' });
    expect(engine.remembered('s1')).toEqual({ id: 's1', child: 's1/grid' });
    expect(engine.remembered('s2')).toBeUndefined();
  });

  it('restore() focuses the saved position when its node registers, by key when the node has keys', () => {
    const { engine, at } = harness();
    engine.register({ id: 'header', type: 'item' });
    engine.focus('header');
    engine.restore({
      scope: 's1',
      focused: { id: 's1/grid', index: 437, key: 'k437' },
      memory: [],
    });
    expect(at()).toEqual({ id: 'header' });
    // A revalidation moved the item: it is at 12 now.
    const ids = range(425, 925);
    engine.register({
      id: 's1/grid',
      type: 'grid',
      count: ids.length,
      columns: 6,
      keys: keyed(ids),
    });
    expect(at()).toEqual({ id: 's1/grid', index: 12 });
    // Without keys: the same index.
    engine.restore({ scope: 's2', focused: { id: 's2/list', index: 7 }, memory: [] });
    engine.register({ id: 's2/list', type: 'column', count: 10 });
    expect(at()).toEqual({ id: 's2/list', index: 7 });
  });

  it('while restore() waits, the focus sits on the entry of the snapshot’s scope if it has one (05 §5.3 rule 1)', () => {
    const { engine, at } = harness();
    engine.register({ id: 'header', type: 'item' });
    engine.focus('header');
    engine.restore({
      scope: 's1',
      focused: { id: 's1/grid', index: 40 },
      memory: [
        { id: 's1', child: 's1/main' },
        { id: 's1/main', child: 's1/grid' },
      ],
    });
    // Preact registers children first: the toolbar waits for s1, then s1 arrives.
    engine.register({ id: 's1/main', type: 'zone', layout: 'column', parent: 's1' });
    engine.register({ id: 's1/sort', type: 'item', parent: 's1/main' });
    expect(at()).toEqual({ id: 'header' });
    engine.register({ id: 's1', type: 'zone', layout: 'column' });
    expect(at()).toEqual({ id: 's1/sort' }); // the grid isn't there: the nearest real control
    const grid = engine.register({
      id: 's1/grid',
      type: 'grid',
      parent: 's1/main',
      count: 0,
      columns: 6,
    });
    expect(at()).toEqual({ id: 's1/sort' }); // loading
    grid.update({ count: 100 });
    expect(at()).toEqual({ id: 's1/grid', index: 40 });
  });

  it('a pending focus() leaves the current focus where it is until the target can take it (OK on the rail, grid loading)', () => {
    const { engine, at } = harness();
    engine.register({ id: 'row', type: 'zone', layout: 'row' });
    engine.register({ id: 'rail', type: 'column', parent: 'row', count: 8 });
    const grid = engine.register({ id: 'grid', type: 'grid', parent: 'row', count: 0, columns: 6 });
    engine.focus('rail', { index: 3 });
    engine.focus('grid');
    expect(at()).toEqual({ id: 'rail', index: 3 });
    grid.update({ count: 120 });
    expect(at()).toEqual({ id: 'grid', index: 0 });
  });

  it('restore() of a position whose key is gone lands on the same index, clamped (05 §5.3 rule 8)', () => {
    const { engine, at } = harness();
    engine.restore({ scope: 's', focused: { id: 's/g', index: 50, key: 'gone' }, memory: [] });
    engine.register({ id: 's/g', type: 'grid', count: 30, columns: 6, keys: keyed(range(0, 30)) });
    expect(at()).toEqual({ id: 's/g', index: 29 });
    engine.restore({ scope: 's', focused: { id: 's/g', index: 4, key: 'gone' }, memory: [] });
    expect(at()).toEqual({ id: 's/g', index: 4 });
  });

  it('restore() with no focused position only puts the memory back', () => {
    const { engine, at } = harness();
    engine.register({ id: 'a', type: 'item' });
    engine.focus('a');
    engine.focus('later');
    engine.restore({ scope: 's', focused: null, memory: [{ id: 's/g', index: 3 }] });
    engine.register({ id: 'later', type: 'item' }); // the restore cancelled the pending focus
    expect(at()).toEqual({ id: 'a' });
    expect(engine.remembered('s/g')).toEqual({ id: 's/g', index: 3 });
  });

  it('forget(scope) drops the memory under the scope; forget() drops all of it (an account switch)', () => {
    const { engine } = harness();
    engine.restore({
      scope: '',
      focused: null,
      memory: [
        { id: 's1', child: 's1/a' },
        { id: 's1/a', index: 1 },
        { id: 's10/b', index: 2 },
      ],
    });
    engine.forget('s1');
    expect(['s1', 's1/a', 's10/b'].map((id) => engine.remembered(id))).toEqual([
      undefined,
      undefined,
      { id: 's10/b', index: 2 },
    ]);
    engine.forget();
    expect(engine.remembered('s10/b')).toBeUndefined();
  });
});

describe('count updates and rescue (DESIGN.md §8; 05 §5.3 rules 1, 8)', () => {
  it('update({ count }) with keys: the focus and every memory follow their key', () => {
    const { engine, at } = harness();
    const ids = range(0, 20);
    const other = range(0, 10);
    const grid = engine.register({
      id: 'g',
      type: 'grid',
      count: 20,
      columns: 5,
      keys: keyed(ids),
    });
    const list = engine.register({ id: 'list', type: 'column', count: 10, keys: keyed(other) });
    engine.focus('list', { index: 2 });
    engine.focus('g', { index: 5 });
    const seen: (FocusTarget | null)[] = [];
    engine.focused.subscribe((t) => seen.push(t));
    ids.unshift('n1', 'n2', 'n3'); // three new items arrive first
    grid.update({ count: ids.length });
    expect(at()).toEqual({ id: 'g', index: 8 });
    expect(seen).toEqual([{ id: 'g', index: 8 }]);
    expect(engine.remembered('g')).toEqual({ id: 'g', index: 8, key: 'k5' });
    other.splice(0, 1);
    list.update({ count: other.length });
    expect(engine.remembered('list')).toEqual({ id: 'list', index: 1, key: 'k2' });
    expect(at()).toEqual({ id: 'g', index: 8 });
  });

  it('update({ count }) with keys: a focused key that is gone keeps the same index, clamped', () => {
    const { engine, at } = harness();
    const ids = range(0, 10);
    const grid = engine.register({
      id: 'g',
      type: 'grid',
      count: 10,
      columns: 5,
      keys: keyed(ids),
    });
    engine.focus('g', { index: 4 });
    ids.splice(4, 1);
    grid.update({ count: ids.length });
    expect(at()).toEqual({ id: 'g', index: 4 });
    expect(engine.remembered('g')).toEqual({ id: 'g', index: 4, key: 'k5' }); // the item now there
    engine.focus('g', { index: 8 });
    ids.splice(5, 4);
    grid.update({ count: ids.length });
    expect(at()).toEqual({ id: 'g', index: 4 });
  });

  it('update({}) after a re-sort with the same count: the focus follows its key', () => {
    const { engine, at } = harness();
    const ids = range(0, 6);
    const rail = engine.register({ id: 'rail', type: 'row', count: 6, keys: keyed(ids) });
    engine.focus('rail', { index: 1 });
    ids.reverse();
    rail.update({});
    expect(at()).toEqual({ id: 'rail', index: 4 });
  });

  it('update({ count }) without keys: the same position, clamped to the last item', () => {
    const { engine, at } = harness();
    const list = engine.register({ id: 'list', type: 'column', count: 10 });
    engine.focus('list', { index: 9 });
    list.update({ count: 5 });
    expect(at()).toEqual({ id: 'list', index: 4 });
    list.update({ count: 20 });
    expect(at()).toEqual({ id: 'list', index: 4 });
    list.update({ count: Number.NaN });
    expect(at()).toBeNull(); // a bad count is 0: nothing left to focus
  });

  it('update({ columns }) keeps the focused index (the same item) and moves no focus', () => {
    const { engine, at, press } = harness();
    const grid = engine.register({ id: 'g', type: 'grid', count: 30, columns: 6 });
    engine.focus('g', { index: 7 });
    const seen = vi.fn();
    engine.focused.subscribe(seen);
    grid.update({ columns: 4 });
    expect(seen).not.toHaveBeenCalled();
    expect(at()).toEqual({ id: 'g', index: 7 });
    press('down');
    expect(at()).toEqual({ id: 'g', index: 11 });
    grid.update({ columns: 0 }); // at least one column
    press('down');
    expect(at()).toEqual({ id: 'g', index: 12 });
  });

  it('update({ count: 0 }) on the focused node hands the focus on by the rescue rule', () => {
    const { engine, at } = harness();
    engine.register({ id: 'row', type: 'zone', layout: 'row' });
    engine.register({ id: 'before', type: 'item', parent: 'row' });
    const rail = engine.register({ id: 'rail', type: 'row', parent: 'row', count: 5 });
    engine.register({ id: 'after', type: 'item', parent: 'row' });
    engine.focus('rail', { index: 3 });
    rail.update({ count: 0 });
    expect(at()).toEqual({ id: 'after' });
    expect(engine.remembered('rail')).toEqual({ id: 'rail', index: 3 });
  });

  it('unregistering the focused node focuses the sibling now at its place, else the previous one, else up the tree', () => {
    const { engine, at } = harness();
    engine.register({ id: 'top', type: 'item' });
    engine.register({ id: 'col', type: 'zone', layout: 'column' });
    const a = engine.register({ id: 'a', type: 'item', parent: 'col' });
    const b = engine.register({ id: 'b', type: 'item', parent: 'col' });
    const c = engine.register({ id: 'c', type: 'item', parent: 'col' });
    engine.focus('b');
    b.unregister();
    expect(at()).toEqual({ id: 'c' });
    c.unregister();
    expect(at()).toEqual({ id: 'a' });
    a.unregister();
    expect(at()).toEqual({ id: 'top' });
  });

  it('unregistering a container that holds the focus rescues from the container’s place', () => {
    const { engine, at } = harness();
    engine.register({ id: 'header', type: 'item' });
    const screen = engine.register({ id: 's1', type: 'zone', layout: 'column' });
    const grid = engine.register({
      id: 's1/grid',
      type: 'grid',
      parent: 's1',
      count: 9,
      columns: 3,
    });
    engine.focus('s1/grid', { index: 4 });
    // Preact unmounts the parent first, then its children.
    screen.unregister();
    expect(at()).toEqual({ id: 'header' });
    grid.unregister();
    expect(at()).toEqual({ id: 'header' });
  });

  it('a rescue never leaves a trap', () => {
    const { engine, at } = harness();
    engine.register({ id: 'page', type: 'item' });
    engine.focus('page');
    const one = engine.register({ id: 'dlg/one', type: 'item', parent: 'dlg' });
    const two = engine.register({ id: 'dlg/two', type: 'item', parent: 'dlg' });
    engine.register({ id: 'dlg', type: 'trap', layout: 'row' });
    expect(at()).toEqual({ id: 'dlg/one' });
    one.unregister();
    expect(at()).toEqual({ id: 'dlg/two' });
    two.unregister();
    expect(at()).toBeNull();
  });

  it('a pending focus() or restore() takes over from the rescue target as soon as its node can take the focus', () => {
    const { engine, at } = harness();
    const a = engine.register({ id: 'a', type: 'item' });
    engine.register({ id: 'b', type: 'item' });
    engine.focus('a');
    engine.focus('later');
    a.unregister();
    expect(at()).toEqual({ id: 'b' });
    engine.register({ id: 'later', type: 'item' });
    expect(at()).toEqual({ id: 'later' });
    engine.restore({ scope: 's', focused: { id: 's/x', index: 2 }, memory: [] });
    const later = engine.register({ id: 'x-holder', type: 'item' });
    later.unregister();
    expect(at()).toEqual({ id: 'later' });
    engine.register({ id: 's/x', type: 'row', count: 5 });
    expect(at()).toEqual({ id: 's/x', index: 2 });
  });

  it('background updates never move the focus otherwise', () => {
    const { engine, at } = harness();
    engine.register({ id: 'a', type: 'item' });
    const rail = engine.register({ id: 'rail', type: 'row', count: 10 });
    engine.focus('a');
    const seen = vi.fn();
    engine.focused.subscribe(seen);
    rail.update({ count: 3 });
    rail.update({ count: 0 });
    engine.register({ id: 'new', type: 'item' }).unregister();
    engine.register({ id: 'z', type: 'zone', layout: 'free' });
    engine.relayout();
    expect(at()).toEqual({ id: 'a' });
    expect(seen).not.toHaveBeenCalled();
  });
});
