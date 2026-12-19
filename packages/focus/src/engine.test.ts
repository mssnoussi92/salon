// The focus engine's behaviour (US-11a), part 1: the tree, index moves, zones, links, memory,
// right-to-left and traps. Part 2 (engine-input.test.ts): handle(), the DOM and free zones. Part 3
// (engine-memory.test.ts): pending focus, snapshots, count updates and rescue. References:
// ADR-0006 §2, 05 §5.2–§5.5, PRD US-11, and the DESIGN.md section in each describe title.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { button, harness, pool, ringed } from './test-harness.ts';
import type { FocusNodeSpec, GridSpec, IndexKeys, ItemSpec, ListSpec, ZoneSpec } from './types.ts';

afterEach(() => {
  document.body.replaceChildren();
});

describe('registration (DESIGN.md §3)', () => {
  it('accepts nodes in any order: a child registered before its parent waits for it', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'a', type: 'item', parent: 'z' });
    engine.register({ id: 'b', type: 'item', parent: 'z' });
    engine.focus('a');
    expect(at()).toBeNull(); // 'a' isn't in the tree until 'z' arrives
    engine.register({ id: 'z', type: 'zone', layout: 'row' });
    expect(at()).toEqual({ id: 'a' });
    press('right');
    expect(at()).toEqual({ id: 'b' });
  });

  it('treats a node without parent as a child of the root, a column', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'header', type: 'item' });
    engine.register({ id: 'content', type: 'item' });
    press('down');
    expect(at()).toEqual({ id: 'header' });
    press('down');
    expect(at()).toEqual({ id: 'content' });
    expect(press('right')).toBe(true); // the root is a column: nothing to the side
    expect(at()).toEqual({ id: 'content' });
  });

  it('a duplicate ID replaces the older node and logs a warning; the older unregister() is then a no-op', () => {
    const { engine, at, warnings } = harness();
    const first = button('first');
    const second = button('second');
    const older = engine.register({ id: 'a', type: 'item' }, () => first);
    engine.register({ id: 'a', type: 'item' }, () => second);
    expect(warnings.map((w) => w.fields)).toEqual([{ id: 'a' }]);
    engine.focus('a');
    expect(second.classList.contains('is-focused')).toBe(true);
    older.unregister();
    expect(at()).toEqual({ id: 'a' });
    expect(ringed()).toEqual([second]);
  });

  it('unregister() twice does nothing', () => {
    const { engine, at } = harness();
    engine.register({ id: 'a', type: 'item' });
    const b = engine.register({ id: 'b', type: 'item' });
    engine.focus('a');
    b.unregister();
    b.unregister();
    const again = engine.register({ id: 'b', type: 'item' });
    b.unregister(); // the old handle doesn't touch the new node
    engine.focus('b');
    expect(at()).toEqual({ id: 'b' });
    again.rendered();
    again.update({ count: 3 }); // an item has no count: ignored
    expect(at()).toEqual({ id: 'b' });
  });

  it('keeps a node’s memory, by ID, across unregister and a later register (a remount)', () => {
    const { engine, at } = harness();
    const grid: GridSpec = { id: 'g', type: 'grid', count: 50, columns: 5 };
    const first = engine.register(grid);
    engine.focus('g', { index: 17 });
    first.unregister();
    expect(at()).toBeNull();
    expect(engine.remembered('g')).toEqual({ id: 'g', index: 17 });
    engine.register(grid);
    engine.focus('g');
    expect(at()).toEqual({ id: 'g', index: 17 });
  });

  it('skips a row, column or grid whose count is 0, and a container with nothing focusable', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'empty-zone', type: 'zone', layout: 'row' });
    engine.register({ id: 'loading', type: 'grid', count: 0, columns: 4 });
    engine.register({ id: 'nested', type: 'zone', layout: 'column' });
    engine.register({ id: 'nested/empty', type: 'column', parent: 'nested', count: 0 });
    engine.register({ id: 'ok', type: 'item' });
    press('down');
    expect(at()).toEqual({ id: 'ok' });
    press('up');
    expect(at()).toEqual({ id: 'ok' });
    engine.focus('loading');
    expect(at()).toEqual({ id: 'ok' }); // waits until the grid has something
  });

  it('reads handlers, links and entryIndex from the spec when it uses them, never a copy', () => {
    const { engine, at, press } = harness();
    let selected = 1;
    let link = 'x';
    const onBack = vi.fn(() => true);
    const rail: ListSpec = {
      id: 'rail',
      type: 'column',
      count: 10,
      get entryIndex() {
        return () => selected;
      },
      get next() {
        return { next: link };
      },
      get onBack() {
        return onBack;
      },
    };
    engine.register(rail);
    engine.register({ id: 'x', type: 'item' });
    engine.register({ id: 'y', type: 'item' });
    selected = 4;
    engine.focus('rail');
    expect(at()).toEqual({ id: 'rail', index: 4 });
    link = 'y';
    press('right');
    expect(at()).toEqual({ id: 'y' });
    engine.focus('rail');
    press('back');
    expect(onBack).toHaveBeenCalledWith({ id: 'rail', index: 4 });
  });

  it('a parent that is not a zone or trap, or that lies inside the node, keeps the child waiting', () => {
    const { engine, at, warnings } = harness();
    engine.register({ id: 'item', type: 'item' });
    engine.register({ id: 'child', type: 'item', parent: 'item' });
    engine.register({ id: 'outer', type: 'zone', layout: 'row', parent: 'inner' });
    engine.register({ id: 'inner', type: 'zone', layout: 'row', parent: 'outer' });
    engine.register({ id: 'inner/x', type: 'item', parent: 'inner' });
    expect(warnings).toHaveLength(2);
    engine.focus('child');
    engine.focus('inner/x');
    expect(at()).toBeNull();
  });
});

describe('rows, lists and grids move by index (DESIGN.md §4.1; 05 §5.3 rules 2, 3)', () => {
  it('moves to a position whose tile is not rendered: element(index) may return null', () => {
    const { engine, at, press } = harness();
    const tiles = pool(0, 3);
    engine.register({ id: 'rail', type: 'row', count: 10 }, tiles.lookup);
    engine.focus('rail', { index: 2 });
    expect(ringed()).toEqual([tiles.tile(2)]);
    press('right');
    expect(at()).toEqual({ id: 'rail', index: 3 });
    expect(ringed()).toEqual([]); // nothing shows index 3 yet
  });

  it('calls element() only for the old and the new position on a move, whatever the count', () => {
    for (const count of [100, 2_000, 5_000]) {
      const { engine, press } = harness();
      const tiles = pool(0, 24);
      const reg = engine.register({ id: 'g', type: 'grid', count, columns: 6 }, tiles.lookup);
      engine.focus('g', { index: 7 });
      const moves: [number, number][] = [];
      let from = 7;
      for (const action of ['right', 'down', 'down', 'left', 'up'] as const) {
        tiles.asked.length = 0;
        press(action);
        const to = engine.focused.get()?.index ?? -1;
        moves.push([from, to]);
        expect(tiles.asked.every((i) => i === from || i === to)).toBe(true);
        expect(tiles.asked.length).toBeLessThanOrEqual(2);
        from = to;
      }
      expect(moves).toEqual([
        [7, 8],
        [8, 14],
        [14, 20],
        [20, 19],
        [19, 13],
      ]);
      tiles.asked.length = 0;
      reg.rendered();
      expect(tiles.asked).toEqual([13]);
    }
  });

  it('in a grid, Up and Down keep the column; Down onto a shorter last line lands on its last item', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'g', type: 'grid', count: 10, columns: 4 });
    engine.focus('g', { index: 6 });
    press('down');
    expect(at()).toEqual({ id: 'g', index: 9 });
    press('up');
    expect(at()).toEqual({ id: 'g', index: 5 });
    press('up');
    expect(at()).toEqual({ id: 'g', index: 1 });
  });

  it('never wraps: at an edge the move leaves the node (a link, then the parent layout)', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'top', type: 'item' });
    engine.register({ id: 'rail', type: 'row', count: 3, next: { next: 'side' } });
    engine.register({ id: 'side', type: 'item' });
    engine.focus('rail', { index: 2 });
    press('right'); // the edge: the link
    expect(at()).toEqual({ id: 'side' });
    engine.focus('rail', { index: 0 });
    press('left'); // the edge, no link, a column parent: nothing
    expect(at()).toEqual({ id: 'rail', index: 0 });
    press('up'); // the parent column
    expect(at()).toEqual({ id: 'top' });
  });

  it('enters on entryIndex() when given, else the remembered position, else 0', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'top', type: 'item' });
    engine.register({ id: 'list', type: 'column', count: 10 });
    engine.register({ id: 'rail', type: 'column', count: 10, entryIndex: () => 6 });
    engine.focus('top');
    press('down');
    expect(at()).toEqual({ id: 'list', index: 0 });
    press('down');
    press('down');
    engine.focus('top');
    press('down');
    expect(at()).toEqual({ id: 'list', index: 2 });
    engine.focus('rail');
    expect(at()).toEqual({ id: 'rail', index: 6 });
  });

  it('focus(id, { index }) clamps the index into 0..count-1', () => {
    const { engine, at } = harness();
    engine.register({ id: 'g', type: 'grid', count: 10, columns: 4 });
    engine.focus('g', { index: -3 });
    expect(at()).toEqual({ id: 'g', index: 0 });
    engine.focus('g', { index: 4.7 });
    expect(at()).toEqual({ id: 'g', index: 4 });
    engine.focus('g', { index: Number.NaN });
    expect(at()).toEqual({ id: 'g', index: 0 });
    engine.focus('g', { index: 9 });
    expect(at()).toEqual({ id: 'g', index: 9 });
    // At or past the count, it waits for the count (DESIGN.md §8): the focus stays.
    engine.focus('g', { index: 10 });
    expect(at()).toEqual({ id: 'g', index: 9 });
  });

  it('cleans count and columns at registration as update() does: whole numbers, count ≥ 0, columns ≥ 1', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'none', type: 'row', count: Number.NaN });
    engine.register({ id: 'g', type: 'grid', count: 7.9, columns: 2.5 });
    engine.register({ id: 'flat', type: 'grid', count: 3, columns: 0 });
    press('down');
    expect(at()).toEqual({ id: 'g', index: 0 }); // a NaN count is 0: the row is skipped
    press('down');
    expect(at()).toEqual({ id: 'g', index: 2 }); // 2 columns, not 2.5
    engine.focus('g', { index: 7 });
    expect(at()).toEqual({ id: 'g', index: 2 }); // 7 items, not 7.9: index 7 waits
    engine.focus('flat', { index: 1 });
    press('down');
    expect(at()).toEqual({ id: 'flat', index: 2 }); // one column: Down is the next item
  });
});

describe('zones, links and memory (DESIGN.md §4.2–§4.4; 05 §5.4)', () => {
  it('a row zone moves prev and next between children by order; a column zone, up and down', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'row', type: 'zone', layout: 'row' });
    engine.register({ id: 'r2', type: 'item', parent: 'row', order: 2 });
    engine.register({ id: 'r1', type: 'item', parent: 'row', order: 1 });
    engine.register({ id: 'col', type: 'zone', layout: 'column', next: { up: 'row' } });
    engine.register({ id: 'c1', type: 'item', parent: 'col' });
    engine.register({ id: 'c2', type: 'item', parent: 'col' });
    engine.focus('row');
    expect(at()).toEqual({ id: 'r1' });
    press('right');
    expect(at()).toEqual({ id: 'r2' });
    press('left');
    expect(at()).toEqual({ id: 'r1' });
    engine.focus('c1');
    press('down');
    expect(at()).toEqual({ id: 'c2' });
    press('right'); // a column zone has no sideways move; the root is a column too
    expect(at()).toEqual({ id: 'c2' });
    press('up');
    press('up'); // the column's edge: its link
    expect(at()).toEqual({ id: 'r1' });
  });

  it('ties and missing order values keep registration order', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'row', type: 'zone', layout: 'row' });
    engine.register({ id: 'b', type: 'item', parent: 'row', order: 1 });
    engine.register({ id: 'a', type: 'item', parent: 'row' });
    engine.register({ id: 'c', type: 'item', parent: 'row', order: 1 });
    engine.register({ id: 'z', type: 'item', parent: 'row' });
    engine.focus('row');
    const seen = [at()?.id];
    for (let i = 0; i < 4; i += 1) {
      press('right');
      seen.push(at()?.id);
    }
    expect(seen).toEqual(['a', 'z', 'b', 'c', 'c']);
  });

  it('skips a sibling with nothing focusable and goes on to the next one', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'row', type: 'zone', layout: 'row' });
    engine.register({ id: 'a', type: 'item', parent: 'row' });
    engine.register({ id: 'empty', type: 'row', parent: 'row', count: 0 });
    engine.register({ id: 'none', type: 'zone', layout: 'column', parent: 'row' });
    engine.register({ id: 'b', type: 'item', parent: 'row' });
    engine.focus('a');
    press('right');
    expect(at()).toEqual({ id: 'b' });
    press('left');
    expect(at()).toEqual({ id: 'a' });
  });

  it('a move that cannot happen inside a node bubbles: its link, the parent layout, the parent link, up to the root', () => {
    const { engine, at, press } = harness();
    // Movies (05 §5.4): content (row: rail, main), main (column: toolbar, grid), and a header.
    engine.register({ id: 'header', type: 'item' });
    engine.register({ id: 'content', type: 'zone', layout: 'row', next: { down: 'footer' } });
    engine.register({
      id: 'rail',
      type: 'column',
      parent: 'content',
      count: 20,
      entryIndex: () => 3,
    });
    engine.register({ id: 'main', type: 'zone', layout: 'column', parent: 'content' });
    engine.register({ id: 'toolbar', type: 'zone', layout: 'row', parent: 'main' });
    engine.register({ id: 'sort', type: 'item', parent: 'toolbar' });
    engine.register({ id: 'grid', type: 'grid', parent: 'main', count: 100, columns: 6 });
    engine.register({ id: 'footer', type: 'item' });
    engine.focus('grid', { index: 12 });
    press('left'); // column 1: grid edge → content row → rail, on the selected category
    expect(at()).toEqual({ id: 'rail', index: 3 });
    engine.focus('grid', { index: 2 });
    press('up'); // line 1: main column → toolbar
    expect(at()).toEqual({ id: 'sort' });
    press('up'); // toolbar → main edge → content (row) → root column → header
    expect(at()).toEqual({ id: 'header' });
    engine.focus('grid', { index: 98 });
    press('down'); // the last line: main edge → content's own link
    expect(at()).toEqual({ id: 'footer' });
  });

  it('an explicit link wins over the parent layout and enters its target by the entry rule', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'row', type: 'zone', layout: 'row' });
    engine.register({ id: 'a', type: 'item', parent: 'row', next: { next: 'far' } });
    engine.register({ id: 'b', type: 'item', parent: 'row' });
    engine.register({ id: 'far', type: 'zone', layout: 'column', defaultChild: 'far/2' });
    engine.register({ id: 'far/1', type: 'item', parent: 'far' });
    engine.register({ id: 'far/2', type: 'item', parent: 'far' });
    engine.focus('a');
    press('right');
    expect(at()).toEqual({ id: 'far/2' });
  });

  it('a link to a missing or empty node is skipped with a warning and the layout applies', () => {
    const { engine, at, press, warnings } = harness();
    engine.register({ id: 'row', type: 'zone', layout: 'row' });
    engine.register({
      id: 'a',
      type: 'item',
      parent: 'row',
      next: { next: 'gone', prev: 'empty' },
    });
    engine.register({ id: 'b', type: 'item', parent: 'row' });
    engine.register({ id: 'empty', type: 'grid', count: 0, columns: 3 });
    engine.focus('a');
    press('right');
    expect(at()).toEqual({ id: 'b' });
    engine.focus('a');
    press('left');
    expect(at()).toEqual({ id: 'a' });
    expect(warnings.map((w) => w.fields)).toEqual([
      { id: 'a', dir: 'next', target: 'gone' },
      { id: 'a', dir: 'prev', target: 'empty' },
    ]);
  });

  it('entering a zone lands on its remembered child, else defaultChild, else the first by order', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'top', type: 'item' });
    engine.register({ id: 'z', type: 'zone', layout: 'row', defaultChild: 'z/2' });
    engine.register({ id: 'z/1', type: 'item', parent: 'z' });
    engine.register({ id: 'z/2', type: 'item', parent: 'z' });
    engine.register({ id: 'z/3', type: 'item', parent: 'z' });
    engine.register({ id: 'plain', type: 'zone', layout: 'row', defaultChild: 'missing' });
    engine.register({ id: 'plain/1', type: 'item', parent: 'plain', order: 2 });
    engine.register({ id: 'plain/0', type: 'item', parent: 'plain', order: 1 });
    engine.focus('top');
    press('down');
    expect(at()).toEqual({ id: 'z/2' }); // the default the first time
    press('right');
    engine.focus('top');
    press('down');
    expect(at()).toEqual({ id: 'z/3' }); // then the remembered child
    engine.focus('plain');
    expect(at()).toEqual({ id: 'plain/0' }); // a missing default: the first by order
  });

  it('focus(containerId) enters the container by its entry rule', () => {
    const { engine, at } = harness();
    engine.register({ id: 'z', type: 'zone', layout: 'column' });
    engine.register({ id: 'z/inner', type: 'zone', layout: 'row', parent: 'z' });
    engine.register({ id: 'z/inner/a', type: 'item', parent: 'z/inner' });
    engine.register({ id: 'z/grid', type: 'grid', parent: 'z', count: 9, columns: 3 });
    engine.focus('z');
    expect(at()).toEqual({ id: 'z/inner/a' });
    engine.focus('z/grid', { index: 4 });
    engine.focus('z');
    expect(at()).toEqual({ id: 'z/grid', index: 4 });
  });

  it('rememberLast: false always enters defaultChild (or the first child)', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'top', type: 'item' });
    engine.register({ id: 'z', type: 'zone', layout: 'row', rememberLast: false });
    engine.register({ id: 'z/1', type: 'item', parent: 'z' });
    engine.register({ id: 'z/2', type: 'item', parent: 'z' });
    engine.focus('z/2');
    engine.focus('top');
    press('down');
    expect(at()).toEqual({ id: 'z/1' });
  });

  it('memory is kept on every container on the path, so Down from the tabs returns to the remembered zone', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'tabs', type: 'zone', layout: 'row' });
    engine.register({ id: 'tab', type: 'item', parent: 'tabs' });
    engine.register({ id: 'content', type: 'zone', layout: 'row' });
    engine.register({ id: 'rail', type: 'column', parent: 'content', count: 5 });
    engine.register({ id: 'main', type: 'zone', layout: 'column', parent: 'content' });
    engine.register({ id: 'grid', type: 'grid', parent: 'main', count: 30, columns: 6 });
    engine.focus('grid', { index: 9 });
    expect(engine.remembered('content')).toEqual({ id: 'content', child: 'main' });
    expect(engine.remembered('main')).toEqual({ id: 'main', child: 'grid' });
    engine.focus('tab');
    press('down');
    expect(at()).toEqual({ id: 'grid', index: 9 });
  });

  it('an arrow at the root edge does nothing and is still consumed (the page never scrolls natively)', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'only', type: 'item' });
    engine.focus('only');
    for (const action of ['up', 'down', 'left', 'right'] as const) {
      expect(press(action)).toBe(true);
      expect(at()).toEqual({ id: 'only' });
    }
  });
});

describe('right-to-left (DESIGN.md §4.5; 05 §5.3 rule 10, §7.7)', () => {
  it('with dir rtl, Left moves to next and Right to prev in rows, grids and row zones', () => {
    const { engine, at, press } = harness('rtl');
    engine.register({ id: 'rail', type: 'row', count: 5 });
    engine.register({ id: 'g', type: 'grid', count: 9, columns: 3 });
    engine.register({ id: 'z', type: 'zone', layout: 'row' });
    engine.register({ id: 'z/1', type: 'item', parent: 'z' });
    engine.register({ id: 'z/2', type: 'item', parent: 'z' });
    engine.focus('rail', { index: 2 });
    press('left');
    expect(at()).toEqual({ id: 'rail', index: 3 });
    press('right');
    press('right');
    expect(at()).toEqual({ id: 'rail', index: 1 });
    engine.focus('g', { index: 4 });
    press('left');
    expect(at()).toEqual({ id: 'g', index: 5 });
    engine.focus('z/1');
    press('left');
    expect(at()).toEqual({ id: 'z/2' });
    press('right');
    expect(at()).toEqual({ id: 'z/1' });
  });

  it('links written as prev/next follow the direction with no change', () => {
    const { engine, at, press, dir } = harness('rtl');
    engine.register({ id: 'row', type: 'zone', layout: 'row' });
    engine.register({ id: 'rail', type: 'column', parent: 'row', count: 5 });
    engine.register({
      id: 'g',
      type: 'grid',
      parent: 'row',
      count: 9,
      columns: 3,
      next: { prev: 'rail' },
    });
    engine.focus('g', { index: 3 });
    press('right'); // column 1 is on the right in rtl: Right is prev
    expect(at()).toEqual({ id: 'rail', index: 0 });
    dir.set('ltr');
    engine.focus('g', { index: 3 });
    press('left');
    expect(at()).toEqual({ id: 'rail', index: 0 });
  });

  it('a change of options.dir applies at the next key press, with no re-registration', () => {
    const { engine, at, press, dir } = harness();
    engine.register({ id: 'rail', type: 'row', count: 5 });
    engine.focus('rail', { index: 2 });
    press('right');
    expect(at()).toEqual({ id: 'rail', index: 3 });
    dir.set('rtl');
    press('right');
    expect(at()).toEqual({ id: 'rail', index: 2 });
  });

  it('onAction receives the physical action, so the player seeks with physical Left/Right', () => {
    const { engine, press } = harness('rtl');
    const seen: string[] = [];
    engine.register({
      id: 'seek',
      type: 'item',
      onAction: (event) => {
        seen.push(event.action);
        return true;
      },
    });
    engine.focus('seek');
    press('left');
    press('right');
    expect(seen).toEqual(['left', 'right']);
  });
});

describe('traps (DESIGN.md §4.6; US-11 AC3; 05 §5.2 row 2)', () => {
  const leave = (): readonly FocusNodeSpec[] => [
    { id: 'leave/stay', type: 'item', parent: 'leave', order: 0 },
    { id: 'leave/go', type: 'item', parent: 'leave', order: 1 },
    { id: 'leave', type: 'trap', layout: 'row', defaultChild: 'leave/stay' },
  ];

  it('registering a trap moves the focus to its defaultChild and remembers the previous focus', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'home', type: 'grid', count: 20, columns: 5 });
    engine.focus('home', { index: 7 });
    // Preact registers children first: they wait for the trap, which then takes the focus.
    const regs = leave().map((spec) => engine.register(spec));
    expect(at()).toEqual({ id: 'leave/stay' });
    press('right');
    expect(at()).toEqual({ id: 'leave/go' });
    for (const reg of regs.reverse()) reg.unregister();
    expect(at()).toEqual({ id: 'home', index: 7 });
  });

  it('opens on its defaultChild every time, whatever was focused in it last time', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'home', type: 'item' });
    let regs = leave().map((spec) => engine.register(spec));
    press('right');
    expect(at()).toEqual({ id: 'leave/go' });
    for (const reg of regs) reg.unregister();
    regs = leave().map((spec) => engine.register(spec));
    expect(at()).toEqual({ id: 'leave/stay' });
  });

  it('a trap whose children are not registered yet takes the focus when the first one arrives', () => {
    const { engine, at } = harness();
    engine.register({ id: 'home', type: 'item' });
    engine.focus('home');
    engine.register({ id: 'menu', type: 'trap', layout: 'column' });
    expect(at()).toEqual({ id: 'home' });
    engine.register({ id: 'menu/1', type: 'item', parent: 'menu' });
    expect(at()).toEqual({ id: 'menu/1' });
  });

  it('no move leaves the trap; focus() on a node outside the topmost trap is ignored', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'above', type: 'item' });
    for (const spec of leave()) engine.register(spec);
    engine.register({ id: 'below', type: 'item' });
    engine.register({
      id: 'leave/linked',
      type: 'item',
      parent: 'leave',
      order: 2,
      next: { down: 'below' },
    });
    for (const action of ['up', 'down', 'left'] as const) {
      press(action);
      expect(at()).toEqual({ id: 'leave/stay' });
    }
    engine.focus('above');
    expect(at()).toEqual({ id: 'leave/stay' });
    engine.focus('leave/linked');
    press('down'); // its link points out of the trap: skipped
    expect(at()).toEqual({ id: 'leave/linked' });
  });

  it('a key press outside an open trap that has nothing to focus yet enters it, or does nothing', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'home', type: 'item' });
    engine.focus('home');
    engine.register({ id: 'menu', type: 'trap', layout: 'column' });
    expect(press('down')).toBe(true); // a key move cancels the trap's pending entry
    expect(at()).toEqual({ id: 'home' });
    engine.register({ id: 'menu/1', type: 'item', parent: 'menu' });
    expect(at()).toEqual({ id: 'home' });
    press('ok');
    expect(at()).toEqual({ id: 'menu/1' });
  });

  it('unregistering it returns the focus to the previous focus if still registered, else the rescue rule', () => {
    const { engine, at } = harness();
    engine.register({ id: 'a', type: 'item' });
    const b = engine.register({ id: 'b', type: 'item' });
    engine.register({ id: 'c', type: 'item' });
    engine.focus('b');
    const regs = leave().map((spec) => engine.register(spec));
    b.unregister(); // the opener goes while the dialog is open
    for (const reg of regs.reverse()) reg.unregister();
    expect(at()).toEqual({ id: 'c' }); // the trap's place in the root: nothing after it, so before
  });

  it('stacked traps return the focus last in, first out', () => {
    const { engine, at } = harness();
    engine.register({ id: 'page', type: 'item' });
    engine.focus('page');
    engine.register({ id: 'one/a', type: 'item', parent: 'one' });
    const one = engine.register({ id: 'one', type: 'trap', layout: 'row' });
    engine.register({ id: 'two/a', type: 'item', parent: 'two' });
    const two = engine.register({ id: 'two', type: 'trap', layout: 'row' });
    expect(at()).toEqual({ id: 'two/a' });
    two.unregister();
    expect(at()).toEqual({ id: 'one/a' });
    one.unregister();
    expect(at()).toEqual({ id: 'page' });
  });

  it('closing a trap that holds an open trap, outer first as Preact unmounts, returns the focus to before the outer one', () => {
    const { engine, at, press } = harness();
    const a = button('a');
    const b = button('b');
    engine.register({ id: 'a', type: 'item' }, () => a);
    engine.register({ id: 'b', type: 'item' }, () => b);
    engine.focus('b');
    const ok = engine.register({ id: 'dlg/ok', type: 'item', parent: 'dlg' }, () => button('ok'));
    const dlg = engine.register({ id: 'dlg', type: 'trap', layout: 'column' });
    expect(at()).toEqual({ id: 'dlg/ok' });
    // The dialog's dropdown opens: its menu is a trap inside the dialog's trap.
    const m1 = engine.register({ id: 'menu/1', type: 'item', parent: 'menu' }, () => button('m1'));
    const menu = engine.register({ id: 'menu', type: 'trap', layout: 'column', parent: 'dlg' });
    expect(at()).toEqual({ id: 'menu/1' });
    // Back isn't consumed by the menu, so the shell closes the top overlay: the dialog.
    for (const reg of [dlg, menu, ok, m1]) reg.unregister();
    expect(at()).toEqual({ id: 'b' });
    expect(ringed()).toEqual([b]);
    expect(document.activeElement).toBe(b);
    press('up'); // no trap is left on the stack: the page moves again
    expect(at()).toEqual({ id: 'a' });
  });

  it('unmounting a zone that holds an open trap closes the trap with it (a screen with a popover)', () => {
    const { engine, at } = harness();
    engine.register({ id: 'nav', type: 'item' });
    const screen = engine.register({ id: 'screen', type: 'zone', layout: 'row' });
    const x = engine.register({ id: 'screen/x', type: 'item', parent: 'screen' });
    engine.focus('screen/x');
    const p1 = engine.register({ id: 'pop/1', type: 'item', parent: 'pop' });
    const pop = engine.register({ id: 'pop', type: 'trap', layout: 'column', parent: 'screen' });
    expect(at()).toEqual({ id: 'pop/1' });
    for (const reg of [screen, x, pop, p1]) reg.unregister();
    expect(at()).toEqual({ id: 'nav' }); // the opener went with the screen: the rescue rule
    engine.register({ id: 'next', type: 'item' });
    engine.focus('next'); // not ignored: no trap is open any more
    expect(at()).toEqual({ id: 'next' });
  });

  it('a trap that mounts with a trap inside it already open stays below it, child-first as Preact registers', () => {
    const { engine, at, press } = harness();
    engine.register({ id: 'b', type: 'item' });
    engine.focus('b');
    const m1 = engine.register({ id: 'menu/1', type: 'item', parent: 'menu' });
    const menu = engine.register({ id: 'menu', type: 'trap', layout: 'column', parent: 'dlg' });
    const ok = engine.register({ id: 'dlg/ok', type: 'item', parent: 'dlg', order: 1 });
    const dlg = engine.register({
      id: 'dlg',
      type: 'trap',
      layout: 'column',
      defaultChild: 'dlg/ok',
    });
    expect(at()).toEqual({ id: 'menu/1' }); // the innermost trap has the focus
    press('down'); // and nothing leaves it, not even to the dialog's other children
    expect(at()).toEqual({ id: 'menu/1' });
    menu.unregister();
    m1.unregister();
    expect(at()).toEqual({ id: 'dlg/ok' }); // b lies outside the dialog: the rescue rule inside it
    dlg.unregister();
    ok.unregister();
    expect(at()).toEqual({ id: 'b' });
  });

  it('Back stops at the trap: the shell closes it', () => {
    const { engine, press } = harness();
    const pageBack = vi.fn(() => true);
    const trapBack = vi.fn(() => false);
    engine.register({ id: 'page', type: 'zone', layout: 'column', onBack: pageBack });
    engine.register({ id: 'dlg', type: 'trap', layout: 'row', parent: 'page', onBack: trapBack });
    engine.register({ id: 'dlg/ok', type: 'item', parent: 'dlg' });
    expect(press('back')).toBe(false);
    expect(trapBack).toHaveBeenCalledWith({ id: 'dlg/ok' });
    expect(pageBack).not.toHaveBeenCalled();
  });
});

describe('the types with the engine (05 §5.4)', () => {
  it('Movies: keys on the grid, a rail entered on its selected category', () => {
    const { engine, at, press } = harness();
    const keys: IndexKeys = { at: (i) => `k${String(i)}`, indexOf: (k) => Number(k.slice(1)) };
    const specs: readonly (ZoneSpec | ListSpec | GridSpec | ItemSpec)[] = [
      { id: 's1', type: 'zone', layout: 'row', defaultChild: 's1/rail' },
      { id: 's1/rail', parent: 's1', order: 0, type: 'column', count: 103, entryIndex: () => 3 },
      { id: 's1/main', parent: 's1', order: 1, type: 'zone', layout: 'column' },
      { id: 's1/grid', parent: 's1/main', type: 'grid', count: 5_000, columns: 6, keys },
    ];
    for (const spec of specs) engine.register(spec);
    engine.focus('s1');
    expect(at()).toEqual({ id: 's1/rail', index: 3 });
    press('right');
    expect(at()).toEqual({ id: 's1/grid', index: 0 });
    expect(engine.remembered('s1/grid')).toEqual({ id: 's1/grid', index: 0, key: 'k0' });
  });
});
