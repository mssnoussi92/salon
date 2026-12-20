// ⋯ More (05 §4.5, §4.8, §4.9, §5.8, §8.2 "Select / OptionsMenu: ⋯ menus"): the rare actions of a
// film, a series or a Continue watching card, in a menu of actions (`role="menu"`, each an icon and
// a label, as a menu's option looks). A panel the shell centres on TV and desktop, the kit's Sheet
// on touch; the focus starts on the first action and stays inside (US-11 AC3); Back and ✕ close
// it, and the focus goes back to its opener. An action closes it first, then acts.
// US-40 puts "Remove from Continue watching" in it, US-45a "Copy stream link" before it on the
// desktop, US-45d "Open in another app" first on an Android phone or tablet; the player's ⋯ More
// (US-45d) opens the same menu (`openActionMenu`).
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';
import { Sheet } from '../../components/overlays.tsx';
import { Icon, type IconName } from '../../icons/index.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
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

/** What a detail page's ⋯ More needs (05 §4.8, §4.9). At least one of its entries is given. */
interface MoreProps {
  /** The menu's focus ID. */
  readonly menu: string;
  /** The film's or the series' name. */
  readonly title: string;
  /** The first action's ID (Resume, then Play): where the focus goes once the record is gone. */
  readonly first: string;
  /**
   * "Open in another app" (US-45d, an Android phone or tablet) and "Copy stream link" (US-45a, the
   * desktop), first in the menu (05 §4.8: "Open in another app (CHiQ) or Copy stream link
   * (desktop), Remove from Continue watching"), where the device offers them.
   */
  readonly openApp?: () => void;
  readonly copyLink?: () => void;
  /** Takes the item out of Continue watching (US-40 AC4); resolves with whether it went. */
  readonly remove?: () => Promise<boolean>;
  /** At the end of ‹ Back's line (the phone, 05 §4.8 and §4.9 phone wireframes): no fill. */
  readonly ghost: boolean;
}

/** ⋯'s focus ID on both pages. */
const MORE_ID = 'options';

/**
 * A detail page's ⋯ More (05 §4.8, §4.9 `[ ⋯ ]`), named "More actions": "Open in another app"
 * (US-45d), "Copy stream link" (US-45a) and "Remove from Continue watching" (US-40 AC4), a panel on
 * TV and desktop, the Sheet on
 * touch (05 §8.2). Once the record is gone, ↺ Start over leaves with it, and ⋯ too when it held
 * nothing else; then the focus goes to the first action if it was still on ⋯ or the engine had
 * rescued it to ☆ Favourite (anywhere else, the user moved it). Not sooner: the menu's trap holds
 * the focus until it goes.
 */
export function MoreButton(props: MoreProps) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const { engine, scoped } = useFocusEngine();
  const mode = useUiMode();
  const [expanded, setExpanded] = useState(false);
  const { openApp, copyLink, remove } = props;
  // Open in another app and Copy stream link open their dialogs once the menu has gone (within the
  // press: the other app opens from the user's tap only), so ⋯ is the dialog's opener and takes the
  // focus back when it closes (the menu's item would be gone by then).
  const afterMenu = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (expanded) return;
    const act = afterMenu.current;
    afterMenu.current = null;
    act?.();
  }, [expanded]);
  const stays = openApp !== undefined || copyLink !== undefined;
  const refocus = (gone: boolean): void => {
    const at = engine.focused.get()?.id;
    // ⋯ stays while it still holds another app or the link: the focus stays on it.
    if (gone && !stays && (at === scoped(MORE_ID) || at === scoped('favourite'))) {
      engine.focus(scoped(props.first));
    }
  };
  const actions: MenuAction[] = [];
  if (openApp !== undefined) {
    actions.push({
      key: 'app',
      label: t('link.app'),
      icon: 'external-app',
      onPress: () => {
        afterMenu.current = openApp;
      },
    });
  }
  if (copyLink !== undefined) {
    actions.push({
      key: 'link',
      label: t('link.copy'),
      icon: 'copy',
      onPress: () => {
        afterMenu.current = copyLink;
      },
    });
  }
  if (remove !== undefined) {
    actions.push({
      key: 'remove',
      label: t('movie.continue.remove'),
      icon: 'close',
      onPress: () => void remove().then(refocus),
    });
  }
  const open = (): void => {
    setExpanded(true);
    openActionMenu(overlays, {
      id: props.menu,
      title: props.title,
      sheet: mode === 'touch',
      onClose: () => setExpanded(false),
      actions,
    });
  };
  return (
    <Button
      id={MORE_ID}
      label={t('movie.actions')}
      icon="more"
      iconOnly
      haspopup="menu"
      expanded={expanded}
      variant={props.ghost ? 'ghost' : 'secondary'}
      onPress={open}
    />
  );
}
