// The languages of Salon's own categories (US-72 PR 7; ADR-0024 §2; 05 §4.6): Left on the rail puts
// the short list of them in the rail's place, on the TV and with the laptop's keys. Down chooses, Right or
// OK goes there: to the same theme when that language has it, else to its first entry, which opens at once
// and has the focus on the rail. Back goes to the row that Left was pressed on. Movies and Series have the
// same (US-72). A finger and the mouse press the language over its first row: no stop of the remote. In the
// phone's sheet of the categories a language is gone to, and opens nothing.
// - The rail stays behind it, unseen, and takes what comes meanwhile: its rows are followed by their IDs.
// - It is open as long as the focus is in it: Up to the top line, or a click elsewhere, closes it.
import type { InputEvent } from '@salon/core/ports';
import { toLogicalDir, type ActionResult } from '@salon/focus';
import type { ComponentType, VNode } from 'preact';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import type { ListLayout } from '../../virtual/geometry.ts';
import type { TileControl, TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import type { LiveEntry, SalonLanguage } from './live-view.ts';
import { LANGUAGES } from './lists.ts';

/** The languages that have an entry, in the rail's order; "Adult" has none. */
export const languagesOf = (rows: readonly LiveEntry[]): readonly SalonLanguage[] => [
  ...new Set(
    rows.flatMap(({ salon }) => {
      const group = salon?.of?.group;
      return group === undefined || group === 'all' ? [] : [group];
    }),
  ),
];

/** The entry of `group` to land on, from the row `from`: the same theme, else its first. */
export function entryIn(
  rows: readonly LiveEntry[],
  group: SalonLanguage,
  from: LiveEntry | undefined,
): LiveEntry | undefined {
  const own = rows.filter(({ salon }) => salon?.of?.group === group && salon.isUnder !== true);
  const about = from?.salon?.of?.about;
  return own.find(({ salon }) => salon?.of?.about === about) ?? own[0];
}

/** How a look draws a language. */
export interface LanguageRow {
  readonly control: TileControl;
  readonly name: string;
  /** The open entry is of this language. */
  readonly open: boolean;
  readonly onSelect: () => void;
}

const languageKey = (group: SalonLanguage): string => group;

interface Rail<E extends LiveEntry> {
  readonly model: { readonly selected: { get(): E | null }; select(id: string): void };
  readonly shown: readonly E[];
  readonly layout: ListLayout;
  readonly Row: ComponentType<LanguageRow>;
  /** The list's focus ID, when it isn't the rail's. */
  readonly listId?: string;
  /** The entry is gone to and not opened. */
  readonly goes?: true;
}

/** `list`: what stands in the rail's place, or null. `onKey`: the rail's key; true when it opened. */
export function useLanguages<E extends LiveEntry>({
  model,
  shown,
  layout,
  Row,
  listId = 'rail',
  goes,
}: Rail<E>): {
  readonly list: VNode | null;
  /** Opens it from this row; null: there is one language at most. */
  readonly open: ((row: E) => void) | null;
  readonly onKey: (event: InputEvent, index: number | undefined) => boolean;
} {
  const { t, dir } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  /** The row that Left was pressed on. */
  const [from, setFrom] = useState<E | null>(null);
  /** The row of the rail to go to, once the rail shows again. */
  const [to, setTo] = useState<string | null>(null);
  const groups = useMemo(() => languagesOf(shown), [shown]);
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
  const choose = (group: SalonLanguage | undefined): void => {
    const entry = group && entryIn(shown, group, from ?? undefined);
    if (entry === undefined) return;
    if (goes !== true) model.select(entry.id);
    leave(entry.id);
  };
  const latest = useRef(choose);
  latest.current = choose;
  const openGroup = (from?.salon?.of ?? model.selected.get()?.salon?.of)?.group;
  const Tile = useMemo(
    () =>
      function Language({ item, control }: TileProps<SalonLanguage>) {
        const { t: say } = useTranslator();
        return (
          <Row
            control={control}
            name={say(`live.salon.group.${item}`)}
            open={model.selected.get()?.salon?.of?.group === item}
            onSelect={() => latest.current(item)}
          />
        );
      },
    [model, Row],
  );
  const onAction = (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    const { action, phase } = event;
    const isRight =
      (action === 'left' || action === 'right') && toLogicalDir(action, dir) === 'next';
    if (action !== 'ok' && !isRight) return undefined;
    if (phase === 'down' && at.index !== undefined) choose(groups[at.index]);
    return true;
  };

  return {
    open: groups.length < 2 ? null : setFrom,
    onKey({ action, phase }, index) {
      if (action !== 'left' && action !== 'right') return false;
      const row = index === undefined ? undefined : shown[index];
      // Held, it came from the channels and stops on the rail.
      if (toLogicalDir(action, dir) !== 'prev' || phase !== 'down') return false;
      if (row === undefined || groups.length < 2) return false;
      setFrom(row);
      return true;
    },
    list: isOpen ? (
      <VirtualList
        id={LANGUAGES}
        order={-1}
        items={groups}
        itemKey={languageKey}
        Tile={Tile}
        label={t('live.salon.languages')}
        layout={layout}
        entryIndex={() =>
          Math.max(
            0,
            groups.findIndex((group) => group === openGroup),
          )
        }
        onAction={onAction}
        onBack={() => {
          leave(from.id);
          return true;
        }}
      />
    ) : null,
  };
}
