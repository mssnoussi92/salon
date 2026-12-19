// The public API as a specification (UI-04): what the props accept and refuse, and two screens of
// 05 §4 written with them, from a screen model's Cached list to the props. `pnpm typecheck` proves
// the type-level lines; the components' behaviour is in virtual*.test.tsx.
import type { Cached } from '@salon/core/app';
import type { ItemSummary } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { FocusTarget } from '@salon/focus';
import { createContext, render, type ComponentType, type VNode } from 'preact';
import { useContext } from 'preact/hooks';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { ProviderText } from '../i18n/provider-text.tsx';
import {
  CATEGORY_LIST,
  CHANNEL_LIST,
  listKeys,
  POSTER_GRID,
  type GridLayout,
  type ListLayout,
  type ListName,
  type SecondTileControl,
  type TileControl,
  type TileProps,
  type VirtualGridComponent,
  type VirtualGridProps,
  type VirtualListProps,
} from './index.ts';

describe('TileControl', () => {
  it('is what the engine needs on the focus target: a ref, tabIndex -1, data-focus-index', () => {
    expectTypeOf<TileControl['tabIndex']>().toEqualTypeOf<-1>();
    expectTypeOf<TileControl['data-focus-index']>().toEqualTypeOf<number>();
    expectTypeOf<TileControl['ref']>().toEqualTypeOf<(element: HTMLElement | null) => void>();
  });

  it('spreads on a button or a link', () => {
    const control: TileControl = { ref: () => undefined, tabIndex: -1, 'data-focus-index': 4 };
    const button = <button type="button" {...control} />;
    const link = <a href="#/movie/42" {...control} />;
    expect(button.props).toMatchObject({ tabIndex: -1, 'data-focus-index': 4 });
    expect(link.props).toMatchObject({ tabIndex: -1 });
  });

  it('has a second variant that names its own node, for a list with a second target', () => {
    expectTypeOf<SecondTileControl['data-focus-id']>().toEqualTypeOf<string>();
    expectTypeOf<TileProps<string>['second']>().toEqualTypeOf<SecondTileControl | undefined>();
    const second: SecondTileControl = {
      ref: () => undefined,
      tabIndex: -1,
      'data-focus-index': 4,
      'data-focus-id': 'live/stars',
    };
    const star = <button type="button" {...second} />;
    expect(star.props).toMatchObject({ 'data-focus-id': 'live/stars', 'data-focus-index': 4 });
  });
});

describe('props', () => {
  type GridProps = VirtualGridProps<ItemSummary>;
  type ListProps = VirtualListProps<ItemSummary>;
  const tile: ComponentType<TileProps<ItemSummary>> = () => <span />;
  const base = {
    id: 'grid',
    items: [] as readonly ItemSummary[],
    itemKey: (item: ItemSummary) => item.id,
    Tile: tile,
    label: { labelledBy: 'movies-title' },
  };
  const grid = POSTER_GRID.tv;
  const list = CHANNEL_LIST.tv;

  it('take a grid layout for VirtualGrid and a list layout for VirtualList', () => {
    expectTypeOf<GridProps['layout']>().toEqualTypeOf<GridLayout>();
    expectTypeOf<ListProps['layout']>().toEqualTypeOf<ListLayout>();
    const right: GridProps = { ...base, layout: grid };
    // @ts-expect-error a list layout is not a grid's
    const wrongGrid: GridProps = { ...base, layout: list };
    // @ts-expect-error a grid layout is not a list's
    const wrongList: ListProps = { ...base, layout: grid };
    expect([right, wrongGrid, wrongList]).toHaveLength(3);
  });

  it('need an item key, a tile for the same item type and a name', () => {
    const otherTile = (props: TileProps<string>) => <span>{props.item}</span>;
    // @ts-expect-error no itemKey: focus memory couldn't follow the item (05 §5.5)
    const noKey: GridProps = { ...base, itemKey: undefined, layout: grid };
    // @ts-expect-error a tile for another item type
    const wrongTile: GridProps = { ...base, Tile: otherTile, layout: grid };
    expectTypeOf<ListName>().toEqualTypeOf<string | { readonly labelledBy: string }>();
    expect([noKey, wrongTile]).toHaveLength(2);
  });

  it('accept the focus fields of an index node, with local IDs in links', () => {
    const props: GridProps = {
      ...base,
      layout: grid,
      order: 1,
      next: { prev: 'rail', up: 'toolbar' },
      entryIndex: () => 0,
      onBack: (at: FocusTarget) => at.index === 0,
      onAction: () => undefined,
    };
    // @ts-expect-error links are logical: prev and next, never left and right (05 §5.3 rule 10)
    const physical: GridProps = { ...base, layout: grid, next: { left: 'rail' } };
    expect([props, physical]).toHaveLength(2);
  });

  it('take a second target on a list only (DESIGN.md §8)', () => {
    const withStar: ListProps = { ...base, layout: list, second: { id: 'stars' } };
    // @ts-expect-error a grid has no second target: block-axis lists only
    const gridStar: GridProps = { ...base, layout: grid, second: { id: 'stars' } };
    expect([withStar, gridStar]).toHaveLength(2);
  });

  it('make VirtualGrid generic over the item type', () => {
    expectTypeOf<VirtualGridComponent>().toEqualTypeOf<<T>(props: VirtualGridProps<T>) => VNode>();
  });
});

// --- Two screens written with the API (05 §4.6 Live TV, §4.7 Movies). Screen models hold one open
// category's Cached list (03 §3.5); views read it with useStore and pass `data` as `items`. Each
// shows one way to keep `Tile` the same component across renders (DESIGN.md §9). ---

/** What a Movies screen model exposes for its grid (US-26 writes the real one). */
interface MoviesGridModel {
  /** Null until the first answer; `Cached.data` is one category's items, never the catalogue. */
  readonly list: ReadableStore<Cached<ItemSummary[]> | null>;
  readonly loading: ReadableStore<boolean>;
  open(item: ItemSummary): void;
}

/** One array for "nothing yet", so an empty list keeps its identity across renders. */
const NO_ITEMS: readonly ItemSummary[] = [];

/** The Movies screen provides its model here; its tiles read the actions from it. */
const MoviesModel = createContext<MoviesGridModel | null>(null);

/** A module-level tile: the same component on every render, the model's actions from context. */
function PosterTile(props: TileProps<ItemSummary>): VNode {
  const model = useContext(MoviesModel);
  const { item, control } = props;
  return (
    <button type="button" {...control} onClick={() => model?.open(item)}>
      <ProviderText text={item.title} />
    </button>
  );
}

/** What the Movies view computes on each render: `list` and `loading` come from useStore. */
function moviesGrid(
  list: Cached<ItemSummary[]> | null,
  loading: boolean,
): VirtualGridProps<ItemSummary> {
  return {
    id: 'grid',
    items: list?.data ?? NO_ITEMS,
    itemKey: (item) => item.id,
    Tile: PosterTile,
    label: { labelledBy: 'movies-title' },
    layout: POSTER_GRID.tv,
    loading,
    next: { prev: 'rail', up: 'toolbar' },
    pillText: (position, total) => `${String(position)} / ${String(total)}`,
  };
}

/** What the Live screen model exposes for its channel list (US-19 and US-25 write the real one). */
interface LiveListModel {
  readonly channels: ReadableStore<Cached<ItemSummary[]> | null>;
  play(item: ItemSummary): void;
  toggleFavourite(item: ItemSummary): void;
}

/**
 * A tile created once per model: the view calls `useMemo(() => channelRowFor(model), [model])`,
 * so the component changes only with the model. The row plays; its star, the second target
 * (05 §4.6), toggles the favourite.
 */
function channelRowFor(model: LiveListModel): ComponentType<TileProps<ItemSummary>> {
  return function ChannelRow(props: TileProps<ItemSummary>): VNode {
    const { item, control, second } = props;
    return (
      <div>
        <button type="button" {...control} onClick={() => model.play(item)}>
          <ProviderText text={item.name} />
        </button>
        {second === undefined ? null : (
          <button type="button" {...second} onClick={() => model.toggleFavourite(item)} />
        )}
      </div>
    );
  };
}

/** The Live channel list: the third-slot anchor, a star per row, now/next for what shows. */
function channelList(
  channels: Cached<ItemSummary[]> | null,
  onVisible: (first: number, end: number) => void,
  Tile: ComponentType<TileProps<ItemSummary>>,
): VirtualListProps<ItemSummary> {
  return {
    id: 'channels',
    items: channels?.data ?? NO_ITEMS,
    itemKey: (item) => item.id,
    Tile,
    label: { labelledBy: 'live-category' },
    layout: CHANNEL_LIST.tv,
    second: { id: 'stars' },
    next: { prev: 'rail' },
    onVisible: (range) => onVisible(range.start, range.end),
  };
}

describe('two screens written with the types', () => {
  const summary = (id: string): ItemSummary => ({
    kind: 'movie',
    id,
    name: `Film ${id}`,
    title: `Film ${id}`,
    categoryIds: ['10'],
  });
  const cached = (...ids: string[]): Cached<ItemSummary[]> => ({
    data: ids.map(summary),
    fetchedAt: 0,
    stale: false,
    origin: 'cache',
  });
  const store = <T,>(value: T): ReadableStore<T> => ({
    get: () => value,
    subscribe: () => () => undefined,
  });

  it('Movies: the Cached list becomes items, keys follow the item id, the tile is module-level', () => {
    const model: MoviesGridModel = {
      list: store(cached('7', '8')),
      loading: store(false),
      open: () => undefined,
    };
    const props = moviesGrid(model.list.get(), model.loading.get());
    expect(props.items.map((item) => item.id)).toEqual(['7', '8']);
    expect(listKeys(props.items, props.itemKey).indexOf('8')).toBe(1);
    expect(moviesGrid(null, true).items).toBe(NO_ITEMS);
    expect(moviesGrid(null, true).Tile).toBe(props.Tile);
    expect(props.pillText?.(1240, 5000)).toBe('1240 / 5000');
  });

  it('Live: the third-slot anchor, a star per row, the category rail on its inline-start side', () => {
    const seen: number[][] = [];
    const model: LiveListModel = {
      channels: store(cached('1', '2', '3')),
      play: () => undefined,
      toggleFavourite: () => undefined,
    };
    const props = channelList(
      model.channels.get(),
      (first, end) => seen.push([first, end]),
      channelRowFor(model),
    );
    props.onVisible?.({ start: 0, end: 3 });
    expect(seen).toEqual([[0, 3]]);
    expect(props.second).toEqual({ id: 'stars' });
    expect(props.layout.anchor.linesBefore).toBe(2);
    expect(CATEGORY_LIST.tv.axis).toBe('block');
  });
});

describe('Tile identity (DESIGN.md §9)', () => {
  const control = (index: number): TileControl => ({
    ref: () => undefined,
    tabIndex: -1,
    'data-focus-index': index,
  });
  function NameTile(props: TileProps<string>): VNode {
    return (
      <button type="button" {...props.control}>
        {props.item}
      </button>
    );
  }
  /** Keyed slots, as the transform model's pool renders them (key = slot, DESIGN.md §7). */
  function Slots(props: {
    readonly Tile: ComponentType<TileProps<string>>;
    readonly items: readonly string[];
  }): VNode {
    const { Tile, items } = props;
    return (
      <ul>
        {items.map((item, slot) => (
          <li key={slot}>
            <Tile item={item} index={slot} control={control(slot)} />
          </li>
        ))}
      </ul>
    );
  }

  it('the same Tile patches a slot in place and keeps the DOM focus; a new component type remounts it', () => {
    const host = document.createElement('div');
    document.body.append(host);
    render(<Slots Tile={NameTile} items={['a', 'b']} />, host);
    const first = host.querySelector('button');
    first?.focus();
    render(<Slots Tile={NameTile} items={['c', 'd']} />, host);
    expect(host.querySelector('button')).toBe(first);
    expect(first?.textContent).toBe('c');
    expect(document.activeElement).toBe(first);
    const inline = (props: TileProps<string>) => <NameTile {...props} />;
    render(<Slots Tile={inline} items={['c', 'd']} />, host);
    expect(host.querySelector('button')).not.toBe(first);
    expect(host.contains(document.activeElement)).toBe(false);
    render(null, host);
    host.remove();
  });
});
