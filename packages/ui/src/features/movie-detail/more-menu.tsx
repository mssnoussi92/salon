// A menu of actions (05 §4.5, §5.8, §8.2 "Select / OptionsMenu: ⋯ menus"): the rare actions of a Continue
// watching card, of an account, of the player (`role="menu"`, each an icon and a label, as a menu's option
// looks). A panel the shell centres on TV and desktop, the kit's Sheet on touch; the focus starts on the
// first action and stays inside (US-11 AC3); Back and ✕ close it, and the focus goes back to its opener. An
// action closes it first, then acts. The film's and the series' pages have a side sheet (./more-sheet.tsx).
import { cx, useControl } from '../../components/control.ts';
import { Sheet } from '../../components/overlays.tsx';
import { Icon, type IconName } from '../../icons/index.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import type { Overlays } from '../../shell/types.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import styles from './more-menu.module.css';

/** The kit's look of a control: the ring, the TV fill, hover and press (UI-02a). */
const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

/** One action of the menu. */
interface MenuAction {
  /** Unique in the menu; the action's focus ID is `<menu id>.<key>`. */
  readonly key: string;
  readonly label: string;
  readonly icon: IconName;
  readonly onPress: () => void;
}

export interface ActionMenuSpec {
  /** The menu's trap and the prefix of its actions' IDs. */
  readonly id: string;
  /** The item's name (provider text): the menu's title. */
  readonly title: string;
  readonly actions: readonly MenuAction[];
  /** The phone's Sheet (touch), else the panel (TV, desktop). */
  readonly sheet: boolean;
  /** Called once, however it closes (the trigger's `aria-expanded`). */
  readonly onClose?: () => void;
}

function ActionItem(props: { readonly id: string; readonly action: MenuAction }) {
  const { action } = props;
  const ref = useControl(props.id, undefined);
  return (
    <button
      ref={ref}
      type="button"
      role="menuitem"
      class={cx(styles.item, ...CONTROL)}
      onClick={action.onPress}
    >
      <Icon name={action.icon} />
      <span class={styles.label}>{action.label}</span>
    </button>
  );
}

function ActionMenu(props: ActionMenuSpec & { readonly close: () => void }) {
  const { id, actions, close } = props;
  const titleId = `${id}-title`;
  const first = actions[0];
  const entry = first === undefined ? {} : { defaultChild: `${id}.${first.key}` };
  const list = (
    <div role="menu" aria-labelledby={titleId} class={styles.list}>
      {actions.map((action) => (
        <ActionItem key={action.key} id={`${id}.${action.key}`} action={action} />
      ))}
    </div>
  );
  if (props.sheet) {
    return (
      <Sheet id={id} titleId={titleId} title={props.title} onClose={close} {...entry}>
        {list}
      </Sheet>
    );
  }
  return (
    <FocusZone id={id} type="trap" layout="column" class={styles.panel} {...entry}>
      <h2 id={titleId} class={styles.title} dir="auto">
        {props.title}
      </h2>
      {list}
    </FocusZone>
  );
}

/** Opens the menu in the shell's overlay layer; each action closes it, then acts. */
export function openActionMenu(overlays: Overlays, spec: ActionMenuSpec): () => void {
  return overlays.openDialog({
    labelledBy: `${spec.id}-title`,
    ...(spec.onClose === undefined ? {} : { onClose: spec.onClose }),
    render: (close) => (
      <ActionMenu
        {...spec}
        close={close}
        actions={spec.actions.map((action) => ({
          ...action,
          onPress: () => {
            close();
            action.onPress();
          },
        }))}
      />
    ),
  });
}
