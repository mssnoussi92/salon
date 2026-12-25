// A rail of Home's page (UI-14; 05 §3.3, §4.5): the favourite films and series as posters, and the
// favourite channels as plates when nobody says what they show. UI-04's list on the inline axis, scrolled
// by the browser; its numbers are design px (CSS px at the browser's text size).
import type { ItemKey } from '@salon/core/domain';
import type { ComponentType } from 'preact';
import { useMemo } from 'preact/hooks';
import { useUiMode } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { useTouchLayout } from '../../shell/touch-layout.ts';
import { RAIL_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { NextContext, TwinsContext } from './cards.tsx';
import { nextDrawings } from './ornaments.ts';
import styles from './page.module.css';
import { cardKey, titleOf, twinsOf } from './rows.ts';
import type { HomeChannel } from './types.ts';

export type RailKind = 'poster' | 'plate';
type Screen = 'phone' | 'tablet' | 'desktop';

/** A card's width (05 §3.3), and the gap after it. */
const SIZES: Readonly<
  Record<Screen, Readonly<Record<RailKind, number>> & { readonly gap: number }>
> = {
  phone: { poster: 120, plate: 144, gap: 12 },
  tablet: { poster: 124, plate: 160, gap: 16 },
  desktop: { poster: 160, plate: 192, gap: 16 },
};
/** Under the picture: the margin over its words, and a line of them (`type-secondary`). */
const WORDS_GAP = 8;
const LINE = 20;
/** The room around the cards: the page's margin, and the desktop's ring. */
const ROOM = { touch: 20, desktop: 12 } as const;

function layoutFor(kind: RailKind, screen: Screen, named: boolean): ListLayout {
  const { [kind]: inline, gap } = SIZES[screen];
  const desktop = screen === 'desktop';
  // On touch a film's title and year take two lines; a channel's name one everywhere (05 §2.16).
  const lines = (kind === 'poster' && !desktop ? 2 : 1) + (named ? 1 : 0);
  const room = desktop ? ROOM.desktop : ROOM.touch;
  return {
    kind: 'list',
    scroll: 'native',
    axis: 'inline',
    tileSize: inline,
    tileCross: inline * (kind === 'poster' ? 1.5 : 0.5625) + WORDS_GAP + lines * LINE,
    gap,
    padding: { start: room, end: desktop ? 48 : ROOM.touch, cross: desktop ? ROOM.desktop : 0 },
    anchor: RAIL_ANCHOR,
  };
}

const rem = (px: number): string => `${String(px / 16)}rem`;

export interface PageRailProps<Item extends HomeChannel> {
  readonly id: 'movies' | 'series' | 'channels';
  readonly title: string;
  readonly order: number;
  readonly kind: RailKind;
  readonly items: readonly Item[];
  readonly Tile: ComponentType<TileProps<Item>>;
}

export function PageRail<Item extends HomeChannel>(props: PageRailProps<Item>) {
  const { id, items, kind } = props;
  const { scoped } = useFocusEngine();
  const touch = useTouchLayout(useUiMode());
  const screen = touch === null ? 'desktop' : touch === 'tablet' ? 'tablet' : 'phone';
  const twins = useMemo(() => twinsOf(items), [items]);
  const named = twins.size > 0;
  // One object per kind of rail and screen: a new one makes the list measure again.
  const layout = useMemo(() => layoutFor(kind, screen, named), [kind, screen, named]);
  const next = useMemo(
    () =>
      nextDrawings<ItemKey>(
        items.flatMap((item) =>
          'sources' in item
            ? []
            : [
                {
                  key: item.itemKey,
                  title: titleOf(item),
                  pictured: item.snapshot.image !== undefined,
                },
              ],
        ),
      ),
    [items],
  );
  const titleId = scoped(`title-${id}`);
  const { start, cross } = layout.padding;
  return (
    <section class={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} class={styles.heading}>
        {props.title}
      </h2>
      <div
        class={styles.rail}
        style={{
          '--rail-block': rem((layout.tileCross ?? 0) + 2 * cross),
          '--rail-start': rem(start),
          '--rail-cross': rem(cross),
        }}
      >
        <TwinsContext.Provider value={twins}>
          <NextContext.Provider value={next}>
            <VirtualList<Item>
              id={`row.${id}`}
              label={{ labelledBy: titleId }}
              layout={layout}
              order={props.order}
              class={styles.railViewport ?? ''}
              items={items}
              itemKey={cardKey}
              Tile={props.Tile}
            />
          </NextContext.Provider>
        </TwinsContext.Provider>
      </div>
    </section>
  );
}
