// The table on the phone and the Fold (UI-13c; 05 §2.13, §3.1): what one does lies on it. Fixed at the
// foot of the screen it holds the slot, what one does most here, and the tabs; on a phone held
// sideways it stands on its side at the inline start, the tabs' icons alone and the slot's key at its
// foot. A screen fills the slot with `useTableSlot`; an empty one takes no height, and a page one level
// down has no tabs.
import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Tab } from '../../components/choice.tsx';
import { cx, useControl } from '../../components/control.ts';
import { lineDir } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import { useApp, useUiMode } from '../context.ts';
import { FocusScope, FocusZone } from '../focus/index.ts';
import { TABLE_SCOPE, tabId, type HeaderModel } from '../header/header-model.ts';
import { useTabKeys } from '../header/controls.ts';
import type { SlotKey, StageControl, TableSlot } from '../stage/types.ts';
import { useMediaQuery, useTouchLayout } from '../touch-layout.ts';
import type { TopSection } from '../types.ts';
import { useStore } from '../use-store.ts';
import { tabsOf, tabsWith } from './tabs.ts';
import styles from './touch.module.css';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

/**
 * Two pages side by side, the Fold opened (05 §3.5): the tabs stand under the first, the slot under the
 * second. A narrower tablet has one page and the phone's order.
 */
const PAGES_QUERY = '(min-width: 744px) and (min-height: 500px)';

/**
 * How the table lies (05 §2.13, §3.1): the slot over the tabs (`stacked`, a phone held upright), the
 * tabs at the start and the slot at the end (`beside`, the Fold opened), or on its side at the inline
 * start (`side`, a phone held sideways).
 */
type TableLayout = 'stacked' | 'beside' | 'side';

function useTableLayout(): TableLayout {
  const pages = useMediaQuery(PAGES_QUERY, false);
  if (useTouchLayout(useUiMode()) === 'landscape') return 'side';
  return pages ? 'beside' : 'stacked';
}

/**
 * The slot's main key, painted with the lamp's three stops (05 §2.16): its icon and word, the hour it
 * ends at its end, the thread along its foot. At the side it is its icon, named in full, its words small
 * under it where no tabs need the room.
 */
function MainKey(props: {
  readonly slotKey: SlotKey;
  readonly words: 'beside' | 'under' | 'none';
}) {
  const { slotKey, words } = props;
  const alone = words !== 'beside';
  const { id, label, name = label, note, progress, icon = 'check', disabled } = slotKey;
  const ref = useControl(id, { order: 0 });
  const full = note === undefined ? name : `${name}, ${note}`;
  const part = Math.min(1, Math.max(0, progress ?? 0));
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        styles.key,
        alone && styles.keyAlone,
        words === 'under' && styles.keyTall,
        disabled === true && styles.keyOff,
        ...CONTROL,
      )}
      aria-label={alone || name !== label ? full : undefined}
      aria-disabled={disabled === true ? 'true' : undefined}
      onClick={() => {
        if (disabled !== true) slotKey.onPress();
      }}
    >
      {(alone || slotKey.icon !== undefined) && <Icon name={icon} />}
      {words !== 'none' && (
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
  readonly withTabs: boolean;
}) {
  const { main, others, under } = props.slot;
  const side = props.layout === 'side';
  const words = !side ? 'beside' : props.withTabs ? 'none' : 'under';
  return (
    <>
      <FocusZone id="slot" layout="row" order={props.order} class={styles.slot}>
        {main !== undefined && <MainKey key={main.id} slotKey={main} words={words} />}
        {/* Everything in the slot is on the page too, or a shortcut to it: 72 px hold the one key. */}
        {!side && others}
      </FocusZone>
      {props.layout === 'stacked' && under !== undefined && (
        <FocusZone id="under" layout="row" order={props.order + 0.5} class={styles.under}>
          {under}
        </FocusZone>
      )}
    </>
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
        {tabsWith(model.search).map((def) => (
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

/** Less than this is a browser's own bars coming and going, never a keyboard. */
const KEYBOARD_PX = 120;

/**
 * A form's table stands on the on-screen keyboard, never under it (05 §4.2); Search's stays covered, so
 * that the results keep the room (05 §3.6, S14). What is fixed to the foot of the
 * page stays behind the keyboard on the phones, which shrink the visual viewport alone. By a transform:
 * the room the frame keeps for the table stays the same, so nothing moves under the field.
 */
function useOverKeyboard(ref: RefObject<HTMLDivElement>, on: boolean): void {
  useLayoutEffect(() => {
    const seen = window.visualViewport;
    if (!on || seen === null || seen === undefined) return undefined;
    const follow = (): void => {
      const table = ref.current;
      if (table === null) return;
      const hidden = window.innerHeight - seen.height - seen.offsetTop;
      // A page the fingers enlarged is not one with a keyboard.
      const over = seen.scale === 1 && hidden > KEYBOARD_PX;
      table.style.transform = over ? `translateY(${String(-Math.round(hidden))}px)` : '';
    };
    follow();
    seen.addEventListener('resize', follow);
    seen.addEventListener('scroll', follow);
    return () => {
      seen.removeEventListener('resize', follow);
      seen.removeEventListener('scroll', follow);
      if (ref.current !== null) ref.current.style.transform = '';
    };
  }, [ref, on]);
}

/** The table with what lies on it now; nothing when there is neither a tab nor a key. */
export function TouchTable(props: { readonly model: HeaderModel; readonly stage: StageControl }) {
  const { model, stage } = props;
  const layout = useTableLayout();
  const section = useStore(model.section);
  const slot = useStore(stage.parts.slot);
  const side = layout === 'side';
  const filled =
    slot !== null && (slot.main !== undefined || (!side && (slot.others ?? null) !== null));
  const tabs = tabsOf(section) ? section : null;
  if (tabs === null && !filled) return null;
  return <Table model={model} layout={layout} section={tabs} slot={filled ? slot : null} />;
}

function Table(props: {
  readonly model: HeaderModel;
  readonly layout: TableLayout;
  readonly section: TopSection | null;
  readonly slot: TableSlot | null;
}) {
  const { model, layout, section, slot } = props;
  const covered = useStore(useApp().overlays.dialogOpen);
  const ref = useRef<HTMLDivElement>(null);
  const side = layout === 'side';
  useOverKeyboard(ref, slot?.overKeyboard === true);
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
          {slot !== null && (
            <Slot
              slot={slot}
              layout={layout}
              order={slotFirst ? 0 : 1}
              withTabs={section !== null}
            />
          )}
          {section !== null && (
            <Tabs model={model} section={section} layout={layout} order={slotFirst ? 1 : 0} />
          )}
        </FocusZone>
      </div>
    </FocusScope>
  );
}
