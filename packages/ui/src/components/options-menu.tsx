// OptionsMenu (UI-02b; 05 §2.8, §7.3, §8.1): the list a Select or a ⋯ button opens, as a panel or in
// the kit's Sheet. choice.tsx gives it to the rest of the kit.
import type { ComponentChildren } from 'preact';
import { Icon } from '../icons/index.ts';
import { FocusZone, useFocusEngine } from '../shell/focus/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../styles/index.ts';
import styles from './choice.module.css';
import { cx, useControl } from './control.ts';
import { Sheet } from './sheet.tsx';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

export interface MenuOption {
  /** Unique in the menu; what `onChoose` gets. The option's focus ID is `<menu id>.<key>`. */
  readonly key: string;
  readonly label: string;
  /** The label's language when it is a language's own name (05 §4.18 track menus). */
  readonly lang?: string;
  /** After the label, in secondary text: "(automatic)" (05 §4.18). */
  readonly note?: string;
  readonly disabled?: boolean;
}

export interface OptionsMenuProps {
  /** The menu's trap: the focus stays inside until it closes (US-11 AC3); Back closes it. */
  readonly id: string;
  readonly title: string;
  readonly options: readonly MenuOption[];
  /** The option with the check; the focus starts on it. */
  readonly chosen?: string;
  readonly onChoose: (key: string) => void;
  /**
   * The phone's menu (05 §8.2 "Sheet on phone"; UI-06a): the same options in the kit's Sheet, with
   * its title and ✕, which call `onClose` as Back does. Without it, the panel a host places as a
   * popover or in the middle of the screen (TV, desktop).
   */
  readonly sheet?: { readonly onClose: () => void };
  /**
   * Rows after the options, inside the menu's trap: the player's "Load a subtitle file…" and its
   * timing (PLY-07a). Their focus IDs are the host's own; Down from the last option reaches them.
   */
  readonly children?: ComponentChildren;
}

/**
 * The list a Select or a ⋯ button opens (05 §8.1 Select / OptionsMenu, §8.2): a check on the
 * chosen option, where the focus starts. A panel the host places as a popover on TV and desktop,
 * or a Sheet on the phone (`sheet`).
 */
export function OptionsMenu(props: OptionsMenuProps) {
  const { id, options, chosen, sheet } = props;
  const titleId = `${useFocusEngine().scoped(id)}-title`;
  const start = options.find((o) => o.key === chosen) ?? options[0];
  const entry = start === undefined ? {} : { defaultChild: `${id}.${start.key}` };
  const list = (
    <div role="menu" aria-labelledby={titleId} class={styles.menuList}>
      {options.map((option) => (
        <MenuItem
          key={option.key}
          id={`${id}.${option.key}`}
          option={option}
          chosen={option.key === chosen}
          onChoose={props.onChoose}
        />
      ))}
    </div>
  );
  if (sheet !== undefined) {
    return (
      <Sheet id={id} titleId={titleId} title={props.title} onClose={sheet.onClose} {...entry}>
        {list}
        {props.children}
      </Sheet>
    );
  }
  return (
    <FocusZone id={id} type="trap" layout="column" class={styles.menu} {...entry}>
      <h2 id={titleId} class={styles.menuTitle}>
        {props.title}
      </h2>
      {list}
      {props.children}
    </FocusZone>
  );
}

function MenuItem(props: {
  id: string;
  option: MenuOption;
  chosen: boolean;
  onChoose: (key: string) => void;
}) {
  const { option, chosen } = props;
  const disabled = option.disabled === true;
  const ref = useControl(props.id, undefined);
  return (
    <button
      ref={ref}
      type="button"
      role="menuitemradio"
      class={cx(styles.option, chosen && styles.chosen, ...CONTROL)}
      aria-checked={chosen ? 'true' : 'false'}
      aria-disabled={disabled ? 'true' : undefined}
      data-autofocus={chosen ? '' : undefined}
      onClick={() => {
        if (!disabled) props.onChoose(option.key);
      }}
    >
      <span class={styles.check} aria-hidden="true">
        {chosen && <Icon name="check" />}
      </span>
      <span lang={option.lang} dir="auto" class={styles.optionLabel}>
        {option.label}
      </span>
      {option.note !== undefined && <span class={styles.note}>{option.note}</span>}
    </button>
  );
}
