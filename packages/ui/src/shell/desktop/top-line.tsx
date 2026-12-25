// The laptop's one line at the top (UI-13b; 05 §3.2, §4.4): the mark, Search as a magnifier where it has
// a screen (US-37), the five sections, the accounts
// with their words, and the clock at the far end; one level down the clock alone. It lies on the wall
// and stays where it is while the page scrolls under it. Its scope sits above every screen's in the
// engine's root column: Up from a screen's first line reaches the open section, Right past the last one
// the accounts, Down the wall's keys or the screen (05 §5.4).
import { useEffect, useRef, useState } from 'preact/hooks';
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
import { useSwitcher, useTabKeys } from '../header/header.tsx';
import { SEARCH_SECTION, TOP_SECTIONS } from '../header/sections.ts';
import { toTop } from '../stage/wall.tsx';
import { useMediaQuery } from '../touch-layout.ts';
import type { HeaderAccountsView, HeaderAccountView, TopSection } from '../types.ts';
import { useStore } from '../use-store.ts';
import styles from './desktop.module.css';

const CONTROL = [FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control];
const { truncate, tabularNums, visuallyHidden } = UTILITY_CLASSES;

/** A window too narrow for the sections' words (French, 05 §7.6): their icons, the words for readers. */
const ICONS_QUERY = '(max-width: 799.98px)';

function Sections({
  model,
  section,
}: {
  readonly model: HeaderModel;
  readonly section: TopSection;
}) {
  const { t } = useTranslator();
  const keys = useTabKeys(model, 'down');
  const icons = useMediaQuery(ICONS_QUERY, false);
  return (
    <nav aria-label={t('header.sections')}>
      <FocusZone
        id="tabs"
        layout="row"
        order={0}
        rememberLast={false}
        defaultChild={tabId(section)}
        reveal={keys.reveal}
        onAction={keys.onAction}
        class={styles.sections}
      >
        {(model.search ? [SEARCH_SECTION, ...TOP_SECTIONS] : TOP_SECTIONS).map((def) => (
          <Tab
            key={def.id}
            id={tabId(def.id)}
            label={t(def.label)}
            selected={def.id === section}
            onSelect={() => model.choose(def.id)}
            {...(icons || def.id === 'search' ? { icon: def.icon, labelHidden: true } : {})}
          />
        ))}
      </FocusZone>
    </nav>
  );
}

/**
 * The accounts (05 §4.4): the view's icon and its words, which stay because no remote stands on the
 * control; a nickname is cut before anything else gives way. The mark on the icon says that an account
 * ends, the accessible name when. It opens the switcher beside itself.
 */
function Accounts(props: {
  readonly account: HeaderAccountView;
  readonly several: HeaderAccountsView | null;
}) {
  const { account, several } = props;
  const translator = useTranslator();
  const { open, onOpen } = useSwitcher();
  const ref = useControl('account', { order: 1 });
  const box = useRef<HTMLSpanElement>(null);
  const { icon, name, mark } = accountsWords(account, several, translator);
  const press = (): void => {
    // Where the popover stands: under the icon, whatever the language and the nickname before it.
    const at = box.current;
    if (at !== null) {
      const { left, right } = at.getBoundingClientRect();
      const start = document.dir === 'rtl' ? document.documentElement.clientWidth - right : left;
      document.documentElement.style.setProperty('--popover-start', `${String(start)}px`);
    }
    onOpen();
  };
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.accounts, ...CONTROL)}
      aria-haspopup="dialog"
      aria-expanded={open ? 'true' : 'false'}
      aria-label={name}
      onClick={press}
    >
      <span ref={box} class={styles.accountsIcon}>
        <Icon name={icon} />
        {mark !== null && (
          <span class={cx(styles.mark, mark.danger && styles.danger)}>
            <Icon name={mark.icon} size="inline" />
          </span>
        )}
      </span>
      {several?.view === 'all' ? (
        <span class={cx(styles.accountsWords, truncate)}>{translator.t('header.view.all')}</span>
      ) : (
        <ProviderText
          as="span"
          text={account.nickname}
          class={cx(styles.accountsWords, truncate)}
        />
      )}
    </button>
  );
}

/** The clock, in the interface language's form ("21:14", 05 §7.6). */
function Clock({ model }: { readonly model: HeaderModel }) {
  const { format } = useTranslator();
  return <p class={cx(styles.clock, tabularNums)}>{format.time(useStore(model.now))}</p>;
}

/** The page has left its top: the line then has the wall behind it, so that nothing shows through. */
function useScrolled(): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const follow = (): void => setScrolled(window.pageYOffset > 0);
    follow();
    addEventListener('scroll', follow, { passive: true });
    return () => removeEventListener('scroll', follow);
  }, []);
  return scrolled;
}

export function TopLine({ model }: { readonly model: HeaderModel }) {
  const { t } = useTranslator();
  const app = useApp();
  const section = useStore(model.section);
  const account = useStore(model.account);
  const several = useStore(model.several);
  const covered = useStore(app.overlays.dialogOpen);
  const scrolled = useScrolled();
  return (
    <header
      class={cx(styles.line, scrolled && styles.grounded)}
      aria-hidden={covered ? true : undefined}
    >
      {section !== null && (
        <FocusScope scope={HEADER_SCOPE} order={-1}>
          <p class={styles.brand}>
            <Mark />
            <span class={visuallyHidden}>{t('shell.app.name')}</span>
          </p>
          <FocusZone
            id="bar"
            layout="row"
            rememberLast={false}
            defaultChild="tabs"
            reveal={toTop}
            class={styles.bar}
          >
            <Sections model={model} section={section} />
            {account !== null && <Accounts account={account} several={several} />}
          </FocusZone>
        </FocusScope>
      )}
      <Clock model={model} />
    </header>
  );
}
