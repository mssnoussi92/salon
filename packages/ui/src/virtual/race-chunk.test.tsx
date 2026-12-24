// The race’s code comes in a chunk of its own (US-14b; DESIGN.md §17). Nothing here asks for it first,
// so the first list is the first on this TV: what a held key does until it is here.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { POSTER_GRID } from './layouts.ts';
import {
  films,
  harness,
  installDom,
  mount,
  NameTile,
  pass,
  Screen,
  sync,
  unmount,
  type Dom,
  type Film,
  type Harness,
} from './test-support.tsx';
import { VirtualGrid } from './virtual-grid.tsx';
import { loadRace } from './virtual-view.tsx';

const key = (film: Film): string => film.id;
const items = films(2_000);
const pillText = (position: number, total: number): string => `${position} of ${total}`;

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  unmount();
  dom.restore();
});

function grid(): Harness {
  const h = harness();
  mount(
    <Screen h={h}>
      <VirtualGrid
        id="grid"
        items={items}
        itemKey={key}
        Tile={NameTile}
        label="Films"
        layout={POSTER_GRID.tv}
        pillText={pillText}
      />
    </Screen>,
  );
  sync(() => h.engine.focus('s/grid', { index: 0 }));
  return h;
}

it('one row a repeat until it is here, then the race; a list that went before it came is left alone', async () => {
  const gone = grid();
  unmount();
  const h = grid();
  const index = (): number | undefined => h.engine.focused.get()?.index;
  h.press('down');
  for (let n = 0; n < 9; n += 1) h.press('down', 'repeat');
  expect(index()).toBe(60);
  h.press('down', 'up');

  await loadRace();
  await Promise.resolve();
  h.press('down');
  for (let n = 0; n < 9; n += 1) h.press('down', 'repeat');
  expect(index()).toBe(66);
  pass(h, dom, 3_000, 'down');
  expect(index()).toBeGreaterThan(200);
  expect(gone.clock.pending()).toBe(0);
});
