// The title's line on the phone and the Fold (UI-13c; 05 §3.6, §4.4): the greeting or the section's
// title at the start; at its end the accounts button, then ⋯ where the screen has one. One level down,
// ‹ Back and the title. A screen says its title with `useTitleLine`; until it does, a section's
// screen has the section's name and every other keeps the top line of its own page.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { cx, useControl } from '../../components/control.ts';
import { lineDir } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { useApp } from '../context.ts';
import { FocusScope, FocusZone, useFocusEngine } from '../focus/index.ts';
import { accountsWords } from '../header/accounts-words.ts';
import { HEADER_SCOPE, TABLE_SCOPE, type HeaderModel } from '../header/header-model.ts';
import { useSwitcher } from '../header/controls.ts';
import { sectionDef } from '../header/sections.ts';
import type { TitleKey } from '../stage/types.ts';
import type { AppContext, HeaderAccountsView, HeaderAccountView } from '../types.ts';
import { useStore } from '../use-store.ts';
import { useLightPlace, type LightProps } from './light.tsx';
import { tabsOf } from './tabs.ts';
import styles from './touch.module.css';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

interface RoundKeyProps {
  readonly id: string;
  readonly order: number;
  readonly icon: IconName;
  readonly lit?: boolean;
  readonly name: string;
  /** It opens a sheet, and whether that sheet is open. */
  readonly open?: boolean;
  readonly class?: string | undefined;
  readonly onPress: () => void;
  readonly children?: ComponentChildren;
}

/** A round key on its own dark plate (05 §3.7 rule 3), 48 px, 52 on the Fold. */
function RoundKey(props: RoundKeyProps) {
  const ref = useControl(props.id, { order: props.order });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.round, props.class, ...CONTROL)}
      aria-label={props.name}
      {...(props.open === undefined
        ? {}
        : { 'aria-haspopup': 'dialog', 'aria-expanded': props.open })}
      onClick={props.onPress}
    >
      <Icon name={props.icon} lit={props.lit === true} />
      {props.children}
    </button>
  );
}

/** The title as a key (05 §4.7.1): its words, then a chevron. It opens a sheet. */
function OpensKey(props: { readonly opens: TitleKey; readonly children: ComponentChildren }) {
  const { name, isOpen, onPress } = props.opens;
  const ref = useControl('title', { order: 0 });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.titleKey, FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control)}
      aria-label={name}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      onClick={onPress}
    >
      {props.children}
      <Icon name="chevron-down" />
    </button>
  );
}

/**
 * The accounts, one tap away from the four sections (05 §4.4): round, the view's icon alone; a pill with
 * the account's name when one of several is chosen, because one forgets that the view is narrowed. An
 * account that ends within 7 days puts a mark on its corner. It opens the accounts' sheet.
 */
function AccountsButton(props: {
  readonly account: HeaderAccountView;
  readonly several: HeaderAccountsView | null;
}) {
  const { open, onOpen } = useSwitcher();
  const { account, several } = props;
  const { icon, name, mark } = accountsWords(account, several, useTranslator());
  const chosen = several?.view === 'one';
  return (
    <RoundKey
      id="account"
      order={2}
      icon={icon}
      name={name}
      open={open}
      class={cx(chosen && styles.pill)}
      onPress={onOpen}
    >
      {chosen && (
        <ProviderText
          as="span"
          text={account.nickname}
          class={cx(styles.pillName, UTILITY_CLASSES.truncate)}
        />
      )}
      {mark !== null && (
        <span class={cx(styles.mark, mark.danger && styles.danger)}>
          <Icon name={mark.icon} size="inline" />
        </span>
      )}
    </RoundKey>
  );
}

/**
 * The title: `type-wall-1`; where it has no room beside the keys `type-display`, then an ellipsis. It
 * is `small` from the start beside the account's name, and one level down, where a film's is long. There,
 * and where it is a key (`wraps`), one that is still too long goes on two lines of `type-title-1`, then an
 * ellipsis.
 */
function Title(props: {
  readonly text: string;
  readonly small: boolean;
  readonly wraps: boolean;
  /** It is a key's words. */
  readonly inKey: boolean;
}) {
  const { text, small, wraps } = props;
  const box = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return undefined;
    const fit = (): void => {
      el.toggleAttribute('data-two', false);
      el.toggleAttribute('data-small', small);
      if (el.scrollWidth > el.clientWidth) el.toggleAttribute('data-small', true);
      if (wraps && el.scrollWidth > el.clientWidth) el.toggleAttribute('data-two', true);
    };
    fit();
    // The font may come after the first paint, and folding changes the room.
    void document.fonts?.ready.then(fit);
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, small, wraps]);
  const Line = props.inKey ? 'span' : 'p';
  return (
    <Line
      ref={(el: HTMLElement | null) => {
        box.current = el;
      }}
      class={cx(styles.title, UTILITY_CLASSES.truncate)}
      dir={lineDir(text)}
    >
      {text}
    </Line>
  );
}

/** As long as the player's (features/player/sheets.ts): two sentences to read. */
const NOT_LOADED_MS = 8_000;

const fetched = async () => (await import('./choices-sheet.tsx')).openChoicesSheet;

/** The last tap on ⋯, a new object each time: an older one's answer finds it replaced. */
let tapped: object | null = null;

/**
 * The sheet of the category's choices, a chunk of its own: no screen needs it before a tap on ⋯. One
 * that doesn't come is what it is for the player's sheets: a toast in the same words, and the next tap
 * asks again. The handler isn't on the import itself: a stylesheet that fails goes past it (entry.ts).
 */
function openChoices(app: AppContext): void {
  const mine = {};
  tapped = mine;
  fetched().then(
    (open) => {
      if (tapped === mine) open(app);
    },
    () => {
      // Nothing to say either once the screen that offered them is gone.
      if (tapped !== mine || (app.stage?.parts.choices.get() ?? null) === null) return;
      app.overlays.showToast({
        text: app.i18n.translator.get().t('player.sheets.unloaded'),
        durationMs: NOT_LOADED_MS,
      });
    },
  );
}

export function TitleLine({
  model,
  stage,
  word,
}: LightProps & {
  readonly model: HeaderModel;
}) {
  const { t } = useTranslator();
  const app = useApp();
  const { engine } = useFocusEngine();
  const section = useStore(model.section);
  const said = useStore(stage.parts.titleLine);
  const choices = useStore(stage.parts.choices);
  const account = useStore(model.account);
  const several = useStore(model.several);
  const covered = useStore(app.overlays.dialogOpen);
  const top = tabsOf(section);
  const light = useLightPlace({ stage, word });
  const { opens, beside } = said ?? {};
  const title = (
    <Title
      text={said?.title ?? (section === null ? '' : t(sectionDef(section).label))}
      small={!top || several?.view === 'one'}
      wraps={!top || opens !== undefined}
      inKey={opens !== undefined}
    />
  );
  const more = said?.onMore ?? (choices === null ? undefined : () => openChoices(app));
  return (
    <FocusScope scope={HEADER_SCOPE} order={-1}>
      <header
        class={cx(styles.line, light, said?.over === true && styles.over)}
        aria-hidden={covered ? true : undefined}
      >
        <FocusZone
          id="line"
          layout="row"
          rememberLast={false}
          // The table is at the other end of a long page: Up from the line goes round to it.
          onAction={(event) => {
            if (!top || event.action !== 'up' || event.phase !== 'down') return undefined;
            engine.focus(`${TABLE_SCOPE}/tabs`);
            return true;
          }}
          class={styles.lineKeys}
        >
          {!top && said?.onBack !== null && (
            <RoundKey
              id="back"
              order={0}
              icon="back"
              name={t('header.back')}
              class={styles.back}
              onPress={() =>
                typeof said?.onBack === 'function' ? said.onBack() : void app.navigation.back()
              }
            />
          )}
          {opens === undefined ? title : <OpensKey opens={opens}>{title}</OpensKey>}
          {beside !== undefined && (
            <RoundKey
              id="beside"
              order={1}
              icon={beside.icon}
              lit={beside.isOn}
              name={beside.name}
              open={beside.isOpen}
              class={cx(styles.pill, styles.besidePill)}
              onPress={beside.onPress}
            >
              <span class={cx(styles.pillName, UTILITY_CLASSES.truncate)}>{beside.text}</span>
            </RoundKey>
          )}
          {top && account !== null && <AccountsButton account={account} several={several} />}
          {more !== undefined && (
            <RoundKey id="more" order={3} icon="more" name={t('header.more')} onPress={more} />
          )}
        </FocusZone>
      </header>
    </FocusScope>
  );
}
