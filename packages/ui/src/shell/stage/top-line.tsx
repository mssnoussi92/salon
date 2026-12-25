// The one line at the top, on the TV and on the laptop (UI-13b; 05 §3.2, §4.4): the mark, Search as a
// magnifier where it has a screen (US-37; the laptop), the five sections, the accounts, and the clock at the far end; one level down the clock alone. Its scope sits
// above every screen's in the engine's root column: Up from a screen's first line reaches the open
// section, Right past the last one the accounts, Down the wall's keys or the screen (05 §5.4). How it
// looks, and when the accounts have their words, is each frame's (shell/tv, shell/desktop).
import { useRef } from 'preact/hooks';
import { Tab } from '../../components/choice.tsx';
import { cx, useControl } from '../../components/control.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, Mark } from '../../icons/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { useApp } from '../context.ts';
import { FocusScope, FocusZone } from '../focus/index.ts';
import { accountsWords } from '../header/accounts-words.ts';
import { HEADER_SCOPE, tabId, type HeaderModel } from '../header/header-model.ts';
import { useSwitcher, useTabKeys } from '../header/controls.ts';
import { SEARCH_SECTION, TOP_SECTIONS } from '../header/sections.ts';
import type { HeaderAccountsView, HeaderAccountView, TopSection } from '../types.ts';
import { useStore } from '../use-store.ts';
import { toTop } from './wall.tsx';

const { truncate, tabularNums, visuallyHidden } = UTILITY_CLASSES;

/** A frame's classes for the parts of its line. */
export interface LineLook {
  readonly line: string | undefined;
  readonly brand: string | undefined;
  readonly bar: string | undefined;
  readonly sections: string | undefined;
  readonly accounts: string | undefined;
  readonly accountsIcon: string | undefined;
  readonly accountsWords: string | undefined;
  /** The TV's: words that stand there only while the remote is on the control (05 §4.4). */
  readonly onFocus?: string | undefined;
  /** The TV's, with one account chosen of several: its name stays, on a ground of its own over the light. */
  readonly named?: string | undefined;
  readonly mark: string | undefined;
  readonly danger: string | undefined;
  readonly clock: string | undefined;
}

const ACCOUNT = 'account';

interface PartProps {
  readonly look: LineLook;
}

function Sections(
  props: PartProps & {
    readonly model: HeaderModel;
    readonly section: TopSection;
    readonly icons: boolean;
    readonly tv: boolean;
    /** The TV: Up goes to the accounts, though they stand in the same line (05 §5.4, US-07's 4 presses). */
    readonly up: boolean;
  },
) {
  const { t } = useTranslator();
  const { model } = props;
  const keys = useTabKeys(model, 'down');
  // The TV waits for a way to type with its remote (UV-4, UI-10).
  const sections = model.search && !props.tv ? [SEARCH_SECTION, ...TOP_SECTIONS] : TOP_SECTIONS;
  return (
    <nav aria-label={t('header.sections')}>
      <FocusZone
        id="tabs"
        layout="row"
        order={0}
        rememberLast={false}
        defaultChild={tabId(props.section)}
        {...(props.up ? { next: { up: ACCOUNT } } : {})}
        reveal={keys.reveal}
        onAction={keys.onAction}
        class={props.look.sections}
      >
        {sections.map((def) => (
          <Tab
            key={def.id}
            id={tabId(def.id)}
            label={t(def.label)}
            selected={def.id === props.section}
            onSelect={() => model.choose(def.id)}
            {...(props.icons || def.id === 'search' ? { icon: def.icon, labelHidden: true } : {})}
          />
        ))}
      </FocusZone>
    </nav>
  );
}

/**
 * The accounts (05 §4.4): the view's icon, its words, and the mark that says that an account ends. On the
 * laptop the words stay, because no remote stands on the control. On the TV (`look.onFocus`) they come with
 * the focus and the time left with them; the name of one account chosen of several stays, because one
 * forgets that the view is narrowed, and the mark waits for the last six hours. The accessible name says it
 * all, always. It opens the switcher beside itself.
 */
function Accounts(
  props: PartProps & {
    readonly account: HeaderAccountView;
    readonly several: HeaderAccountsView | null;
  },
) {
  const { account, several, look } = props;
  const translator = useTranslator();
  const { open, onOpen } = useSwitcher();
  const box = useRef<HTMLSpanElement>(null);
  const { icon, name, mark, left } = accountsWords(account, several, translator);
  const all = several?.view === 'all';
  const { onFocus } = look;
  const chosen = several !== null && !all;
  const words = cx(look.accountsWords, truncate, !chosen && onFocus);
  // From the TV's, Down leads back to the open section (05 §5.4), as Up led here.
  const ref = useControl(ACCOUNT, {
    order: 1,
    ...(onFocus === undefined ? {} : { next: { down: 'tabs' } }),
  });
  const press = (): void => {
    // Where the popover stands: under the icon, whatever the language and the nickname before it.
    const at = box.current;
    if (at !== null) {
      const { left: start, right } = at.getBoundingClientRect();
      const from = document.dir === 'rtl' ? document.documentElement.clientWidth - right : start;
      document.documentElement.style.setProperty('--popover-start', `${String(from)}px`);
    }
    onOpen();
  };
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        look.accounts,
        chosen && look.named,
        FOCUS_RING_CLASSES.ring,
        onFocus !== undefined && FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      aria-haspopup="dialog"
      aria-expanded={open ? 'true' : 'false'}
      aria-label={name}
      onClick={press}
    >
      <span ref={box} class={look.accountsIcon}>
        <Icon name={icon} />
        {mark !== null && (onFocus === undefined || mark.soon) && (
          <span class={cx(look.mark, mark.danger && look.danger)}>
            <Icon name={mark.icon} size="inline" />
          </span>
        )}
      </span>
      {all ? (
        <span class={words}>{translator.t('header.view.all')}</span>
      ) : (
        <ProviderText as="span" text={account.nickname} class={words} />
      )}
      {onFocus !== undefined && left !== null && (
        <span class={cx(look.accountsWords, onFocus, tabularNums)}>{left}</span>
      )}
    </button>
  );
}

/** The clock, in the interface language's form ("21:14", 05 §7.6). */
function Clock({ model, look }: PartProps & { readonly model: HeaderModel }) {
  const { format } = useTranslator();
  return <p class={cx(look.clock, tabularNums)}>{format.time(useStore(model.now))}</p>;
}

export interface TopLineProps extends PartProps {
  readonly model: HeaderModel;
  /** A window too narrow for the sections' words: their icons, the words for readers. */
  readonly icons?: boolean;
}

export function TopLine({ model, look, icons = false }: TopLineProps) {
  const { t } = useTranslator();
  const app = useApp();
  const section = useStore(model.section);
  const account = useStore(model.account);
  const several = useStore(model.several);
  const covered = useStore(app.overlays.dialogOpen);
  return (
    <header class={look.line} aria-hidden={covered ? true : undefined}>
      {section !== null && (
        <FocusScope scope={HEADER_SCOPE} order={-1}>
          <p class={look.brand}>
            <Mark />
            <span class={visuallyHidden}>{t('shell.app.name')}</span>
          </p>
          <FocusZone
            id="bar"
            layout="row"
            rememberLast={false}
            defaultChild="tabs"
            reveal={toTop}
            class={look.bar}
          >
            <Sections
              model={model}
              section={section}
              look={look}
              icons={icons}
              tv={look.onFocus !== undefined}
              up={look.onFocus !== undefined && account !== null}
            />
            {account !== null && <Accounts account={account} several={several} look={look} />}
          </FocusZone>
        </FocusScope>
      )}
      <Clock model={model} look={look} />
    </header>
  );
}
