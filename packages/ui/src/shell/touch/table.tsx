// The table on the phone and the Fold (UI-13c; 05 §2.13, §3.1): what one does lies on it. Fixed at the
// foot of the screen it holds the slot, what one does most here, and the four tabs; on a phone held
// sideways it stands on its side at the inline start, the tabs' icons alone and the slot's key at its
// foot. A screen fills the slot with `useTableSlot`; an empty one takes no height, and a page one level
// down has no tabs.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Tab } from '../../components/choice.tsx';
import { cx, useControl } from '../../components/control.ts';
import { lineDir } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import { useApp } from '../context.ts';
import { FocusScope, FocusZone } from '../focus/index.ts';
import { TABLE_SCOPE, tabId, type HeaderModel } from '../header/header-model.ts';
import { useTabKeys } from '../header/header.tsx';
import { TOP_SECTIONS } from '../header/sections.ts';
import type { SlotKey, StageControl, TableSlot } from '../stage/types.ts';
import type { TableLayout } from '../touch-layout.ts';
import type { TopSection } from '../types.ts';
import { useStore } from '../use-store.ts';
import styles from './touch.module.css';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

/** Settings has no tab: it is the last row of the accounts' sheet (05 §4.4). */
const TABS = TOP_SECTIONS.filter((def) => def.apart !== true);

/** Whether the tabs stand under a screen of `section`: the four sections', and what is inside them. */
export const tabsOf = (section: TopSection | null): section is TopSection =>
  TABS.some((def) => def.id === section);

/**
 * The slot's main key, painted with the lamp's three stops (05 §2.16): its icon and word, the hour it
 * ends at its end, the thread along its foot. At the side it is its icon, named in full.
 */
function MainKey({ slotKey, alone }: { readonly slotKey: SlotKey; readonly alone: boolean }) {
  const { id, label, note, progress, icon = 'check' } = slotKey;
  const ref = useControl(id, { order: 0 });
  const full = note === undefined ? label : `${label}, ${note}`;
  const part = Math.min(1, Math.max(0, progress ?? 0));
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.key, alone && styles.keyAlone, ...CONTROL)}
      aria-label={alone ? full : undefined}
      onClick={() => slotKey.onPress()}
    >
      {(alone || slotKey.icon !== undefined) && <Icon name={icon} />}
      {!alone && (
        <span class={cx(styles.keyWords, note !== undefined && styles.withNote)}>
          <span dir={lineDir(label)}>{label}</span>
          {note !== undefined && <span class={styles.keyNote}>{note}</span>}
        </span>
      )}
      {progress !== undefined && (
        <span class={styles.keyFoot} aria-hidden="true">
          <span class={styles.keyThread} style={{ transform: `scaleX(${String(part)})` }} />
        </span>
      )}
    </button>
  );
}

function Slot(props: {
  readonly slot: TableSlot;
  readonly layout: TableLayout;
  readonly order: number;
}) {
  const { main, others } = props.slot;
  const side = props.layout === 'side';
  return (
    <FocusZone id="slot" layout="row" order={props.order} class={styles.slot}>
      {main !== undefined && <MainKey key={main.id} slotKey={main} alone={side} />}
      {/* Everything in the slot is on the page too, or a shortcut to it: 72 px hold the one key. */}
      {!side && others}
    </FocusZone>
  );
}

function Tabs(props: {
  readonly model: HeaderModel;
  readonly section: TopSection;
  readonly layout: TableLayout;
  readonly order: number;
}) {
  const { t, dir } = useTranslator();
  const { model, section } = props;
  const side = props.layout === 'side';
  const keys = useTabKeys(model, !side ? 'up' : dir === 'rtl' ? 'left' : 'right');
  return (
    <nav class={styles.tabs} aria-label={t('header.sections')}>
      <FocusZone
        id="tabs"
        layout={side ? 'column' : 'row'}
        order={props.order}
        rememberLast={false}
        defaultChild={tabId(section)}
        reveal={keys.reveal}
        onAction={keys.onAction}
        class={styles.tabRow}
      >
        {TABS.map((def) => (
          <div key={def.id} class={cx(styles.tab, def.id === section && styles.open)}>
            <Tab
              id={tabId(def.id)}
              label={t(def.label)}
              icon={def.icon}
              selected={def.id === section}
              onSelect={() => model.choose(def.id)}
              layout="stacked"
              labelHidden={side}
            />
          </div>
        ))}
      </FocusZone>
    </nav>
  );
}

export interface TouchTableProps {
  readonly model: HeaderModel;
  readonly stage: StageControl;
  readonly layout: TableLayout;
}

/** The table with what lies on it now; nothing when there is neither a tab nor a key. */
export function TouchTable(props: TouchTableProps) {
  const section = useStore(props.model.section);
  const slot = useStore(props.stage.parts.slot);
  const side = props.layout === 'side';
  const filled =
    slot !== null && (slot.main !== undefined || (!side && (slot.others ?? null) !== null));
  const tabs = tabsOf(section) ? section : null;
  if (tabs === null && !filled) return null;
  return <Table {...props} section={tabs} slot={filled ? slot : null} />;
}

function Table(
  props: TouchTableProps & {
    readonly section: TopSection | null;
    readonly slot: TableSlot | null;
  },
) {
  const { model, layout, section, slot } = props;
  const covered = useStore(useApp().overlays.dialogOpen);
  const ref = useRef<HTMLDivElement>(null);
  const side = layout === 'side';
  // The room it takes, kept by the frame around it: measured, because the slot's height is what the
  // screen puts in it. Written through the CSSOM on the frame, before the paint.
  useLayoutEffect(() => {
    const table = ref.current;
    const frame = table?.parentElement;
    if (table === null || frame === null || frame === undefined) return undefined;
    const room = side ? '--nav-inline-start-size' : '--nav-block-end-size';
    const follow = (): void => {
      const size = side ? table.offsetWidth : table.offsetHeight;
      if (size > 0) frame.style.setProperty(room, `${String(size)}px`);
    };
    follow();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(follow) : null;
    observer?.observe(table, { box: 'border-box' });
    return () => {
      observer?.disconnect();
      frame.style.removeProperty(room);
    };
  }, [side]);
  const slotFirst = layout === 'stacked';
  return (
    <FocusScope scope={TABLE_SCOPE} order={1}>
      <div
        ref={ref}
        class={cx(styles.table, styles[layout], section !== null && styles.withTabs)}
        aria-hidden={covered ? true : undefined}
      >
        <FocusZone
          id="table"
          layout={layout === 'beside' ? 'row' : 'column'}
          {...(slotFirst || section === null ? {} : { defaultChild: 'tabs' })}
          class={styles.lay}
        >
          {slot !== null && <Slot slot={slot} layout={layout} order={slotFirst ? 0 : 1} />}
          {section !== null && (
            <Tabs model={model} section={section} layout={layout} order={slotFirst ? 1 : 0} />
          )}
        </FocusZone>
      </div>
    </FocusScope>
  );
}
