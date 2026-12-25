// SideSheet (UI-13b b4; 05 §2.13, §2.16, §8.2): one more choice beside what is on the screen, in the shell's
// overlay layer as the Dialog is (overlays.tsx). Groups of rows under their headings, each row with a
// value or, when one of its group is in use, a tick. The laptop: 420 px from the inline-end edge, or a
// popover beside the key that opened it when there are six lines at most. Touch: the kit's Sheet. The
// shell gives it the veil, Back, a click outside and the focus back on its opener.
//
// The TV's sizes (760 wide, options 92 high) come with the TV's half of UI-13b: nothing opens one there yet.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from '../icons/index.ts';
import { useTranslator } from '../i18n/use-translator.ts';
import { useUiMode } from '../shell/context.ts';
import { FocusZone, useFocusEngine } from '../shell/focus/index.ts';
import { pageReveal } from '../shell/page-reveal.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../styles/index.ts';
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
  readonly icon?: IconName;
  /** After the label, in soft words: "(plays first)". */
  readonly note?: string;
  /** What it is set to, at the row's end; or why it can't be chosen. */
  readonly value?: string;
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
}

export interface SideSheetProps {
  /** The trap's focus ID; the ✕ is `<id>.close`. */
  readonly id: string;
  /** The title's element ID: give the same to `openDialog({ labelledBy })`. */
  readonly titleId: string;
  readonly title: string;
  /** Before the title: a channel's plate. */
  readonly art?: ComponentChildren;
  readonly groups: readonly SideSheetGroup[];
  /** The row the focus enters first; default the first one in use, else the first. */
  readonly start?: string;
  /** Closes it, as Back does: the ✕. */
  readonly onClose: () => void;
}

/** The lines a popover holds at most: its rows and their headings (05 §2.16). */
const POPOVER_LINES = 6;
/** Between a popover and its key, and the least to the window's edges, in px. */
const POPOVER_GAP = 8;
const POPOVER_EDGE = 16;

/** The key a popover stands beside: what had the focus when the sheet opened. None: the side's. */
function openerFor(groups: readonly SideSheetGroup[], touch: boolean): Element | null {
  let lines = 0;
  for (const { heading, rows, body } of groups) {
    if (body !== undefined) return null;
    lines += (rows?.length ?? 0) + (heading === undefined ? 0 : 1);
  }
  const opener = document.activeElement;
  if (touch || lines > POPOVER_LINES || opener === document.body) return null;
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

/** A sheet of groups, from the side, beside its key or, on touch, from the foot (above). */
export function SideSheet(props: SideSheetProps) {
  const { t } = useTranslator();
  const { id, titleId, title, art, groups } = props;
  const touch = useUiMode() === 'touch';
  // Once, as it opens: a sheet whose rows change while it is open stays where it is.
  const [opener] = useState(() => openerFor(groups, touch));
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
  const start =
    rows.find((row) => row.id === props.start) ?? rows.find((row) => row.chosen) ?? rows[0];
  const defaultChild = `${id}.${start?.id ?? 'close'}`;
  const list = groups.map((group) => (
    <Group key={group.id} sheet={id} group={group} orderOf={(row) => rows.indexOf(row)} />
  ));
  if (touch) {
    return (
      <Sheet {...{ id, titleId, title, art, defaultChild }} onClose={props.onClose}>
        {list}
      </Sheet>
    );
  }
  return (
    <FocusZone
      id={id}
      type="trap"
      layout="column"
      reveal={pageReveal}
      defaultChild={defaultChild}
      class={cx(overlays.sheet, opener === null ? styles.side : styles.popover)}
    >
      <div ref={head} class={styles.head}>
        {art}
        <h2 id={titleId} class={styles.title}>
          {title}
        </h2>
        {opener === null && (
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
      <div class={styles.body}>{list}</div>
    </FocusZone>
  );
}

function Group(props: {
  readonly sheet: string;
  readonly group: SideSheetGroup;
  /** The engine keeps the order a row came in; this is the one it is drawn in. */
  readonly orderOf: (row: SideSheetRow) => number;
}) {
  const { sheet, group } = props;
  const headingId = `${useFocusEngine().scoped(sheet)}-${group.id}`;
  const rows = group.rows ?? [];
  const oneOf = rows.some((row) => row.chosen !== undefined);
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
  return (
    <button
      ref={ref}
      type="button"
      class={cx(choice.option, chosen === true && choice.chosen, ...CONTROL)}
      {...(chosen === undefined
        ? {}
        : { role: 'radio', 'aria-checked': chosen ? 'true' : 'false' })}
      aria-disabled={disabled ? 'true' : undefined}
      onClick={() => {
        if (!disabled) row.onPress();
      }}
    >
      {row.icon !== undefined && (
        <span class={styles.icon}>
          <Icon name={row.icon} />
        </span>
      )}
      <span lang={row.lang} dir="auto" class={choice.optionLabel}>
        {row.label}
      </span>
      {row.note !== undefined && <span class={choice.note}>{row.note}</span>}
      <span class={styles.end}>
        {row.value !== undefined && <bdi class={choice.note}>{row.value}</bdi>}
        {chosen === true && <Icon name="check" />}
      </span>
    </button>
  );
}
