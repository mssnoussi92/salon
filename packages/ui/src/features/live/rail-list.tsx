// A short list that stands in the rail's place with the remote and the laptop's keys (US-72 PR 7, UI-22):
// the languages of Salon's own categories (./languages.tsx), and those of the rail by language and by year
// with their countries (../browse/origins-places.tsx). Left on a row of the rail opens it; Back goes to the
// row that Left was pressed on. What OK or Right does on one is its owner's.
// - The rail stays behind it, unseen, and takes what comes meanwhile: its rows are followed by their IDs.
// - It is open as long as the focus is in it: Up to the top line, or a click elsewhere, closes it.
import type { InputEvent } from '@salon/core/ports';
import { toLogicalDir, type ActionResult } from '@salon/focus';
import type { ComponentType, VNode } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import type { ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import type { LiveEntry } from './live-view.ts';
import { LANGUAGES } from './lists.ts';

/** What the rail gives to whoever makes the list. */
export interface RailPlace<E extends LiveEntry> {
  readonly shown: readonly E[];
  readonly layout: ListLayout;
  /** The list's focus ID, when it isn't the rail's. */
  readonly listId?: string;
}

/** What the rail does with it. */
export interface RailList<E extends LiveEntry> {
  /** What stands in the rail's place, or null. */
  readonly list: VNode | null;
  /** Opens it from this row; null: there is one line at most. */
  readonly open: ((row: E) => void) | null;
  /** The rail's key; true when it opened. */
  readonly onKey: (event: InputEvent, index: number | undefined) => boolean;
}

interface Lines<E extends LiveEntry, T> {
  readonly items: readonly T[];
  readonly itemKey: (item: T) => string;
  readonly Tile: ComponentType<TileProps<T>>;
  /** Where it is entered, from this row of the rail. */
  readonly entryIndex: (from: E) => number;
  /** OK, or an arrow toward the list, on one: `leave` closes it on a row of the rail. */
  readonly onPress: (
    item: T,
    at: { readonly from: E; readonly leave: (id: string) => void; readonly isArrow: boolean },
  ) => void;
  /** An arrow away from the list, on one. */
  readonly onAway?: (item: T) => void;
}

export function useRailList<E extends LiveEntry, T>(
  { shown, layout, listId = 'rail' }: RailPlace<E>,
  { items, itemKey, Tile, entryIndex, onPress, onAway }: Lines<E, T>,
): RailList<E> & { readonly press: (item: T) => void } {
  const { t, dir } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  /** The row that Left was pressed on. */
  const [from, setFrom] = useState<E | null>(null);
  /** The row of the rail to go to, once the rail shows again. */
  const [to, setTo] = useState<string | null>(null);
  const isOpen = from !== null;

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    const id = scoped(LANGUAGES);
    let isIn = false;
    const stop = engine.focused.subscribe((at) => {
      if (at?.id === id) isIn = true;
      else if (isIn) setFrom(null);
    });
    engine.focus(id);
    isIn = engine.focused.get()?.id === id;
    return stop;
  }, [isOpen, engine, scoped]);

  useLayoutEffect(() => {
    if (to === null || isOpen) return;
    setTo(null);
    const index = shown.findIndex(({ id }) => id === to);
    // Gone meanwhile: on the open entry.
    engine.focus(scoped(listId), index === -1 ? {} : { index });
  }, [to, isOpen, shown, engine, scoped, listId]);

  const leave = (id: string): void => {
    setTo(id);
    setFrom(null);
  };
  const press = (item: T, isArrow = false): void => {
    if (from !== null) onPress(item, { from, leave, isArrow });
  };
  const onAction = (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    const { action, phase } = event;
    const way = action === 'left' || action === 'right' ? toLogicalDir(action, dir) : undefined;
    const act = action === 'ok' || way === 'next' ? press : way === 'prev' ? onAway : undefined;
    if (act === undefined) return undefined;
    const item = at.index === undefined ? undefined : items[at.index];
    if (phase === 'down' && item !== undefined) act(item, way === 'next');
    return true;
  };

  return {
    press,
    open: items.length < 2 ? null : setFrom,
    onKey({ action, phase }, index) {
      if (action !== 'left' && action !== 'right') return false;
      const row = index === undefined ? undefined : shown[index];
      // Held, it came from the channels and stops on the rail.
      if (toLogicalDir(action, dir) !== 'prev' || phase !== 'down') return false;
      if (row === undefined || items.length < 2) return false;
      setFrom(row);
      return true;
    },
    list: isOpen ? (
      <VirtualList
        id={LANGUAGES}
        order={-1}
        items={items}
        itemKey={itemKey}
        Tile={Tile}
        label={t('live.salon.languages')}
        layout={layout}
        entryIndex={() => entryIndex(from)}
        onAction={onAction}
        onBack={() => {
          leave(from.id);
          return true;
        }}
      />
    ) : null,
  };
}
