// SideSheet (UI-13b b4; 05 §2.13, §2.16, §8.2): one more choice beside what is on the screen, in the shell's
// overlay layer as the Dialog is (overlays.tsx). Groups of rows under their headings, each row with a
// value or, when one of its group is in use, a tick. The TV: 760 TV px from the inline-end edge, without a
// ✕ (Back closes it). The laptop: 420 px from there, or a popover beside the key that opened it when
// there are six lines at most. Touch: the kit's Sheet. The shell gives it the veil, Back, a click outside
// and the focus back on its opener.
//
// A list longer than the sheet opens with the rows one sees first; the others come right after the first
// picture, a few at a time (`useRowsInSight`): 22 accounts at once are most of what opening costs.
//
// A list longer than the sheet scrolls to the focus. A group at the `foot` doesn't scroll with it: it stays
// in sight, and Right goes to it from any row, Left back to the row one left (05 §5.4).
import type { InputEvent, UiMode } from '@salon/core/ports';
import type { ActionResult, FocusSource, FocusTarget } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from '../icons/index.ts';
import { useTranslator } from '../i18n/use-translator.ts';
import { afterPicture } from '../shell/after-picture.ts';
import { useUiMode } from '../shell/context.ts';
import { FocusZone, useFocusEngine } from '../shell/focus/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../styles/index.ts';
import { StatusBadge, type StatusBadgeProps } from './badges.tsx';
import { Button } from './button.tsx';
import choice from './choice.module.css';
import { cx, useControl } from './control.ts';
import overlays from './overlays.module.css';
import { Sheet } from './sheet.tsx';
import styles from './side-sheet.module.css';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

export interface SideSheetRow {
  /** Unique in the sheet; its focus ID is `<sheet id>.<row id>`. */
  readonly id: string;
  readonly label: string;
  /** The label's language when it is a language's own name (05 §4.18). */
  readonly lang?: string;
  /** `null` keeps its room, where the other rows of the sheet have one. */
  readonly icon?: IconName | null;
  /** After the label, in soft words: "(plays first)". */
  readonly note?: string;
  /** What it is set to, at the row's end; or why it can't be chosen. */
  readonly value?: string;
  /** Under the label, in soft words: "In use". */
  readonly line?: string;
  /** At the row's end, before the tick: an account that ends (05 §2.3). */
  readonly badge?: StatusBadgeProps;
  /** For screen readers alone, after everything else. */
  readonly spoken?: string;
  /** One of several: whether it is the one in use (a tick at its end). Left out: a row that acts. */
  readonly chosen?: boolean;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}

export interface SideSheetGroup {
  readonly id: string;
  readonly heading?: string;
  readonly rows?: readonly SideSheetRow[];
  /** Words that take no focus, over its rows: a channel's evening (05 §4.6). */
  readonly body?: ComponentChildren;
  /** Under the list, always in sight, one press away from any row (Right). Not on touch: one page. */
  readonly foot?: boolean;
}

export interface SideSheetProps {
  /** The trap's focus ID; the ✕ is `<id>.close`. */
  readonly id: string;
  /** The title's element ID: give the same to `openDialog({ labelledBy })`. */
  readonly titleId: string;
  readonly title: string;
  /** The title is read, not shown: on the TV, where the first group's heading says enough. */
  readonly titleHidden?: boolean;
  /** Before the title: a channel's plate. */
  readonly art?: ComponentChildren;
  readonly groups: readonly SideSheetGroup[];
  /** The row the focus enters first; default the first one in use, else the first. */
  readonly start?: string;
  /** The keys that aren't the sheet's own: a channel's options leave CH± to the zap. */
  readonly onAction?: ((event: InputEvent) => ActionResult) | undefined;
  /** Closes it, as Back does: the ✕. */
  readonly onClose: () => void;
}

/** The lines a popover holds at most: its rows and their headings (05 §2.16). */
const POPOVER_LINES = 6;
/** Between a popover and its key, and the least to the window's edges, in px. */
const POPOVER_GAP = 8;
const POPOVER_EDGE = 16;

/** The key a popover stands beside: what had the focus when the sheet opened. None: the side's. */
function openerFor(groups: readonly SideSheetGroup[], mode: UiMode): Element | null {
  let lines = 0;
  for (const { heading, rows, body } of groups) {
    if (body !== undefined) return null;
    lines += (rows?.length ?? 0) + (heading === undefined ? 0 : 1);
  }
  const opener = document.activeElement;
  if (mode !== 'desktop' || lines > POPOVER_LINES || opener === document.body) return null;
  return opener;
}

/**
 * Under its key, or over it when there is more room there, from the key's start and inside the window
 * (through the CSSOM: no style attribute, CSP).
 */
function placeBeside(panel: HTMLElement, opener: Element): void {
  const key = opener.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = panel;
  const { clientWidth, clientHeight } = document.documentElement;
  const under = key.bottom + POPOVER_GAP;
  const over = key.top - POPOVER_GAP - height;
  const top = under + height + POPOVER_EDGE <= clientHeight || over < POPOVER_EDGE ? under : over;
  const start = getComputedStyle(panel).direction === 'rtl' ? key.right - width : key.left;
  const inside = (at: number, size: number, of: number): string =>
    `${String(Math.max(POPOVER_EDGE, Math.min(at, of - POPOVER_EDGE - size)))}px`;
  panel.style.top = inside(top, height, clientHeight);
  panel.style.left = inside(start, width, clientWidth);
}

/** The rows above the focused one that stay in sight (05 §5.3 rule 4: a list's focus in the third slot). */
const CONTEXT_ROWS = 2;

/**
 * Brings the focused row of `list` into view. By the laptop's keys as little as it can; on the TV, and
 * where the focus starts, with two rows over it, so that one sees where one is among twenty accounts.
 */
function revealIn(list: Element | null, at: FocusTarget, source: FocusSource, tv: boolean): void {
  const row = document.querySelector<HTMLElement>(`[data-focus-id="${at.id}"]`);
  if (source === 'pointer' || row === null || list === null || !list.contains(row)) return;
  if (tv || source !== 'keys') {
    const rows = [...list.querySelectorAll('button')];
    const above = rows[rows.indexOf(row as HTMLButtonElement) - CONTEXT_ROWS];
    // An eighth of a row: the room of its ring.
    list.scrollTop =
      above === undefined || above === rows[0]
        ? 0
        : list.scrollTop +
          above.getBoundingClientRect().top -
          list.getBoundingClientRect().top -
          above.offsetHeight / 8;
  }
  row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** The rows drawn at first: what the highest sheet shows at once, and one over it. */
const FIRST_ROWS = { tv: 10, desktop: 20, touch: 20 } as const;
/** The rows that come with each picture after it: a frame's work on a slow TV. */
const NEXT_ROWS = 8;

/** The rows drawn, by their order: from `from`, up to `to`. */
interface Drawn {
  readonly from: number;
  readonly to: number;
}

/**
 * Which of `count` rows to draw: at first those around `start`, the row the focus enters, then all of
 * them, those above first so that the list soon has its place. `grew`: rows came above the focus.
 */
function useRowsInSight(count: number, start: number, mode: UiMode, grew: () => void): Drawn {
  const [drawn, setDrawn] = useState((): Drawn => {
    const size = FIRST_ROWS[mode];
    // The kit's Sheet doesn't follow the focus: its list keeps its top.
    if (mode === 'touch') return { from: 0, to: Math.max(size, start + NEXT_ROWS) };
    const from = Math.max(0, Math.min(start - CONTEXT_ROWS - 1, count - size));
    return { from, to: from + size };
  });
  const { from, to } = drawn;
  useEffect(() => {
    if (from === 0 && to >= count) return undefined;
    return afterPicture(() =>
      setDrawn(
        from > 0 ? { from: Math.max(0, from - NEXT_ROWS), to } : { from, to: to + NEXT_ROWS },
      ),
    );
  }, [from, to, count]);
  const last = useRef(from);
  useLayoutEffect(() => {
    if (from < last.current) grew();
    last.current = from;
  });
  return drawn;
}

/** A sheet of groups, from the side, beside its key or, on touch, from the foot (above). */
export function SideSheet(props: SideSheetProps) {
  const { t } = useTranslator();
  const { id, titleId, title, art, groups } = props;
  const mode = useUiMode();
  const { engine, scoped } = useFocusEngine();
  const listId = `${id}.list`;
  const footId = `${id}.foot`;
  // Once, as it opens: a sheet whose rows change while it is open stays where it is.
  const [opener] = useState(() => openerFor(groups, mode));
  // Each opening starts on `start`, not on the row the last one ended on.
  useState(() => {
    engine.forget(scoped(listId));
    engine.forget(scoped(footId));
    return null;
  });
  const head = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (opener === null) return undefined;
    const place = (): void => {
      const panel = head.current?.parentElement;
      if (panel) placeBeside(panel, opener);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  });
  const rows = groups.flatMap((group) => group.rows ?? []);
  const orderOf = (row: SideSheetRow): number => rows.indexOf(row);
  const start =
    rows.find((row) => row.id === props.start) ?? rows.find((row) => row.chosen) ?? rows[0];
  const tv = mode === 'tv';
  const reveal = (at: FocusTarget, source: FocusSource): void =>
    revealIn(document.querySelector(`[data-focus-id="${scoped(listId)}"]`), at, source, tv);
  const sight = useRowsInSight(
    rows.length,
    start === undefined ? 0 : orderOf(start),
    mode,
    // The list stays where it is under the focus.
    () => {
      const at = engine.focused.get();
      if (at !== null) reveal(at, 'restore');
    },
  );
  const inSight = (row: SideSheetRow): boolean => {
    const order = orderOf(row);
    return order >= sight.from && order < sight.to;
  };
  const drawn = (some: readonly SideSheetGroup[]) =>
    some.map((group) => (
      <Group
        key={group.id}
        sheet={id}
        group={group}
        rows={(group.rows ?? []).filter((row) => group.foot === true || inSight(row))}
        orderOf={orderOf}
      />
    ));
  const startId = `${id}.${start?.id ?? 'close'}`;
  if (mode === 'touch') {
    return (
      <Sheet {...{ id, titleId, title, art }} defaultChild={startId} onClose={props.onClose}>
        {drawn(groups)}
      </Sheet>
    );
  }
  const foot = groups.filter((group) => group.foot === true);
  const list = groups.filter((group) => group.foot !== true);
  const inFoot = foot.some((group) => start !== undefined && group.rows?.includes(start));
  const first = foot[0]?.rows?.[0];
  // An arrow on the last row drawn so far waits for the next one: it doesn't jump over it to the foot.
  const ahead = (event: InputEvent, at: FocusTarget): ActionResult => {
    const [edge, next] =
      event.action === 'down'
        ? [rows[sight.to - 1], rows[sight.to]]
        : event.action === 'up'
          ? [rows[sight.from], rows[sight.from - 1]]
          : [];
    return (
      next !== undefined &&
      list.some((group) => group.rows?.includes(next)) &&
      at.id === scoped(`${id}.${edge?.id ?? ''}`)
    );
  };
  const closes = !tv && opener === null;
  return (
    <FocusZone
      id={id}
      type="trap"
      layout="column"
      reveal={reveal}
      {...(props.onAction === undefined ? {} : { onAction: props.onAction })}
      defaultChild={start === undefined ? startId : inFoot ? footId : listId}
      class={cx(overlays.sheet, opener === null ? styles.side : styles.popover)}
    >
      <div
        ref={head}
        class={props.titleHidden === true ? UTILITY_CLASSES.visuallyHidden : styles.head}
      >
        {art}
        <h2 id={titleId} class={styles.title}>
          {title}
        </h2>
        {closes && (
          <Button
            id={`${id}.close`}
            label={t('components.close')}
            icon="close"
            iconOnly
            variant="ghost"
            onPress={props.onClose}
            focus={{ order: -1 }}
          />
        )}
      </div>
      <FocusZone
        id={listId}
        layout="column"
        order={0}
        defaultChild={startId}
        onAction={ahead}
        class={cx(styles.body, props.titleHidden === true && styles.bare)}
        {...(foot.length === 0 ? {} : { next: { next: footId } })}
      >
        {drawn(list)}
      </FocusZone>
      {foot.length > 0 && (
        <FocusZone
          id={footId}
          layout="column"
          order={1}
          rememberLast={false}
          class={cx(styles.body, styles.foot)}
          next={{ prev: listId }}
          {...(first === undefined ? {} : { defaultChild: `${id}.${first.id}` })}
        >
          {drawn(foot)}
        </FocusZone>
      )}
    </FocusZone>
  );
}

function Group(props: {
  readonly sheet: string;
  readonly group: SideSheetGroup;
  /** Those of its rows that are drawn by now. */
  readonly rows: readonly SideSheetRow[];
  /** The engine keeps the order a row came in; this is the one it is drawn in. */
  readonly orderOf: (row: SideSheetRow) => number;
}) {
  const { sheet, group, rows } = props;
  const headingId = `${useFocusEngine().scoped(sheet)}-${group.id}`;
  const oneOf = (group.rows ?? []).some((row) => row.chosen !== undefined);
  return (
    <div
      role={oneOf ? 'radiogroup' : 'group'}
      aria-labelledby={group.heading === undefined ? undefined : headingId}
      class={styles.group}
    >
      {group.heading !== undefined && (
        <h3 id={headingId} class={styles.heading}>
          {group.heading}
        </h3>
      )}
      {group.body}
      {rows.map((row) => (
        <Row key={row.id} id={`${sheet}.${row.id}`} row={row} order={props.orderOf(row)} />
      ))}
    </div>
  );
}

function Row(props: { readonly id: string; readonly row: SideSheetRow; readonly order: number }) {
  const { row } = props;
  const { chosen, disabled } = row;
  const ref = useControl(props.id, { order: props.order });
  const label = (
    <span lang={row.lang} dir="auto" class={choice.optionLabel}>
      {row.label}
    </span>
  );
  return (
    <button
      ref={ref}
      type="button"
      class={cx(choice.option, styles.row, chosen === true && choice.chosen, ...CONTROL)}
      {...(chosen === undefined
        ? {}
        : { role: 'radio', 'aria-checked': chosen ? 'true' : 'false' })}
      aria-disabled={disabled ? 'true' : undefined}
      onClick={() => {
        if (!disabled) row.onPress();
      }}
    >
      {row.icon !== undefined && (
        <span class={styles.icon}>{row.icon !== null && <Icon name={row.icon} />}</span>
      )}
      {row.line === undefined ? (
        label
      ) : (
        <span class={styles.words}>
          {label}
          <span class={styles.line}>{row.line}</span>
        </span>
      )}
      {row.note !== undefined && <span class={choice.note}>{row.note}</span>}
      <span class={styles.end}>
        {row.value !== undefined && <bdi class={choice.note}>{row.value}</bdi>}
        {row.badge !== undefined && <StatusBadge {...row.badge} />}
        {chosen === true && <Icon name="check" />}
      </span>
      {row.spoken !== undefined && <span class={UTILITY_CLASSES.visuallyHidden}>{row.spoken}</span>}
    </button>
  );
}
