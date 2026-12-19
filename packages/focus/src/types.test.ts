// The public API as a specification (US-11a design PR): what the types accept and refuse, and two
// screens of 05 §5.4 written with them. `pnpm typecheck` proves the type-level lines.
import type { InputEvent, ReadableStore } from '@salon/core/ports';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  createFocusEngine,
  FOCUS_CLASS,
  FOCUS_NODE_TYPES,
  FOCUS_SOURCES,
  FREE_ZONE_MAX,
  ZONE_LAYOUTS,
  type ActionResult,
  type CreateFocusEngine,
  type DistributiveOmit,
  type FocusEngine,
  type FocusNodeSpec,
  type FocusRegistration,
  type FocusSnapshot,
  type FocusTarget,
  type GridSpec,
  type IndexedSpec,
  type IndexKeys,
  type ItemSpec,
  type ListSpec,
  type RememberedPosition,
  type TrapSpec,
  type ZoneSpec,
} from './index.ts';

describe('constants', () => {
  it('names the six node types of ADR-0006 §2', () => {
    expect(FOCUS_NODE_TYPES).toEqual(['item', 'row', 'column', 'grid', 'zone', 'trap']);
    expectTypeOf<FocusNodeSpec['type']>().toEqualTypeOf<(typeof FOCUS_NODE_TYPES)[number]>();
  });

  it('has three zone layouts and four focus sources', () => {
    expect(ZONE_LAYOUTS).toEqual(['row', 'column', 'free']);
    expect(FOCUS_SOURCES).toEqual(['keys', 'pointer', 'restore', 'program']);
  });

  it('caps free zones at about 30 focusable elements (ADR-0006 §2) and names the ring class', () => {
    expect(FREE_ZONE_MAX).toBe(30);
    expect(FOCUS_CLASS).toBe('is-focused');
  });
});

describe('node specs', () => {
  it('index nodes carry a count; a grid also needs columns', () => {
    expectTypeOf<ListSpec>().toHaveProperty('count').toEqualTypeOf<number>();
    expectTypeOf<GridSpec>().toHaveProperty('columns').toEqualTypeOf<number>();
    // @ts-expect-error a grid without columns
    const noColumns: GridSpec = { id: 'g', type: 'grid', count: 10 };
    expect(noColumns.id).toBe('g');
  });

  it('items and containers have no count; containers need a layout', () => {
    // @ts-expect-error an item has no count
    const countedItem: ItemSpec = { id: 'i', type: 'item', count: 3 };
    // @ts-expect-error a zone needs a layout
    const noLayout: ZoneSpec = { id: 'z', type: 'zone' };
    expect([countedItem.id, noLayout.id]).toEqual(['i', 'z']);
  });

  it('nothing links out of a trap', () => {
    // @ts-expect-error a trap has no links
    const leaky: TrapSpec = { id: 't', type: 'trap', layout: 'row', next: { up: 'x' } };
    expect(leaky.type).toBe('trap');
  });

  it('links are written in logical directions, so RTL needs no change (05 §7.7)', () => {
    const grid: GridSpec = { id: 'g', type: 'grid', count: 1, columns: 1, next: { prev: 'rail' } };
    // @ts-expect-error "left" is physical: write "prev"
    const physical: ItemSpec = { id: 'i', type: 'item', next: { left: 'rail' } };
    expect([grid.next?.prev, physical.id]).toEqual(['rail', 'i']);
  });

  it('handlers get the focused position; onAction may leave the platform default alone', () => {
    expectTypeOf<NonNullable<ItemSpec['onBack']>>().parameters.toEqualTypeOf<[FocusTarget]>();
    expectTypeOf<NonNullable<ItemSpec['onAction']>>().parameters.toEqualTypeOf<
      [InputEvent, FocusTarget]
    >();
    expectTypeOf<'native'>().toExtend<ActionResult>();
    expectTypeOf<true>().toExtend<ActionResult>();
    expectTypeOf<undefined>().toExtend<ActionResult>();
  });
});

describe('engine', () => {
  it('createFocusEngine has the approved type', () => {
    expectTypeOf(createFocusEngine).toEqualTypeOf<CreateFocusEngine>();
  });

  it('DistributiveOmit keeps each member’s own keys; Omit over the union loses them (TL review)', () => {
    const grid: DistributiveOmit<IndexedSpec, 'parent'> = {
      id: 'g',
      type: 'grid',
      count: 1,
      columns: 2,
    };
    // @ts-expect-error Omit over the union keeps only the common keys: no columns
    const lost: Omit<IndexedSpec, 'parent'> = { id: 'g', type: 'grid', count: 1, columns: 2 };
    // @ts-expect-error a grid still needs its columns
    const noColumns: DistributiveOmit<IndexedSpec, 'parent'> = { id: 'g', type: 'grid', count: 1 };
    expect([grid.type, lost.type, noColumns.type]).toEqual(['grid', 'grid', 'grid']);
  });

  it('exposes the focused position as a store and snapshots as plain data', () => {
    expectTypeOf<FocusEngine['focused']>().toEqualTypeOf<ReadableStore<FocusTarget | null>>();
    expectTypeOf<FocusEngine['snapshot']>().returns.toEqualTypeOf<FocusSnapshot>();
    expectTypeOf<FocusEngine['register']>().returns.toEqualTypeOf<FocusRegistration>();
    expectTypeOf<FocusEngine['remembered']>().returns.toEqualTypeOf<
      RememberedPosition | undefined
    >();
    expectTypeOf<CreateFocusEngine>().returns.toEqualTypeOf<FocusEngine>();
    const snapshot: FocusSnapshot = {
      scope: 's1',
      focused: { id: 's1/grid', index: 437, key: 'item-key-placeholder' },
      memory: [
        { id: 's1/content', child: 's1/main' },
        { id: 's1/grid', index: 437, key: 'item-key-placeholder' },
      ],
    };
    expect(isPlainData(snapshot)).toBe(true);
  });
});

/** No functions or elements: survives a JSON round trip unchanged. */
function isPlainData(value: unknown): boolean {
  return JSON.stringify(JSON.parse(JSON.stringify(value))) === JSON.stringify(value);
}

describe('05 §5.4 written with the types', () => {
  it('Movies (S11): rail, toolbar and grid; the rail is entered on the selected category', () => {
    const selected = 3;
    const keys: IndexKeys = { at: (i) => `item-${String(i)}`, indexOf: (k) => Number(k.slice(5)) };
    const movies = [
      { id: 's1', type: 'zone', layout: 'row', defaultChild: 's1/rail' },
      // Up from the first category leaves the row zone and reaches the header (the root column).
      {
        id: 's1/rail',
        parent: 's1',
        order: 0,
        type: 'column',
        count: 103,
        entryIndex: () => selected,
      },
      { id: 's1/main', parent: 's1', order: 1, type: 'zone', layout: 'column' },
      { id: 's1/toolbar', parent: 's1/main', order: 0, type: 'zone', layout: 'row' },
      { id: 's1/sort', parent: 's1/toolbar', type: 'item' },
      {
        id: 's1/grid',
        parent: 's1/main',
        order: 1,
        type: 'grid',
        count: 5_000,
        columns: 6,
        keys,
        // US-12 AC5: past the first line, Back is consumed (the view focuses index 0); on the
        // first line it bubbles on and the shell leaves the screen.
        onBack: (at) => (at.index ?? 0) >= 6,
      },
    ] satisfies readonly FocusNodeSpec[];
    expect(movies.map((n) => n.type)).toEqual(['zone', 'column', 'zone', 'zone', 'item', 'grid']);
  });

  it('"Leave Salon?" (05 §5.4 Dialog, §4.16): a trap with Stay focused; Back bubbles to the shell', () => {
    const dialog = {
      id: 'leave',
      type: 'trap',
      layout: 'row',
      defaultChild: 'leave/stay',
    } satisfies TrapSpec;
    const buttons = [
      { id: 'leave/stay', parent: 'leave', order: 0, type: 'item' },
      { id: 'leave/go', parent: 'leave', order: 1, type: 'item' },
    ] satisfies readonly ItemSpec[];
    expect(buttons.map((b) => b.id)).toContain(dialog.defaultChild);
  });

  it('a form (S02): a free zone of fields and buttons', () => {
    const form = [
      { id: 's2/form', type: 'zone', layout: 'free', defaultChild: 's2/server' },
      { id: 's2/server', parent: 's2/form', type: 'item' },
      { id: 's2/user', parent: 's2/form', type: 'item' },
      { id: 's2/pass', parent: 's2/form', type: 'item' },
      { id: 's2/show', parent: 's2/form', type: 'item' },
      { id: 's2/check', parent: 's2/form', type: 'item' },
    ] satisfies readonly FocusNodeSpec[];
    expect(form.length).toBeLessThanOrEqual(FREE_ZONE_MAX + 1);
  });
});
