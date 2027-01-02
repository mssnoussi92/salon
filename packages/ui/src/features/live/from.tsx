// The account a screen across the accounts is about (US-67, US-69; 05 §4.6, §4.7): "From “Trial
// Monday”" over one account's channels, or over a failure that is about one, and the panel's
// actions, which are that account's. Live TV's, and Movies' and Series' (US-69c); in a file and a
// stylesheet of its own, so neither loads the other's screen.
import type { AccountId } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { AboutAccount } from '../errors/index.ts';
import styles from './live.module.css';
import type { AcrossAccounts } from './live-view.ts';

const NO_ACCOUNT: ReadableStore<AccountId | null> = writable(null);

type Failing = Pick<AcrossAccounts<never>, 'failing'> | undefined;

/** "From “Trial Monday”" (05 §4.6): one account's channels, or its failure, under All accounts. */
export function FromLine({ name }: { readonly name: string | null }) {
  const { t } = useTranslator();
  return name === null ? null : (
    <p class={cx(styles.from, UTILITY_CLASSES.secondary, UTILITY_CLASSES.truncate)}>
      {t('live.from', name)}
    </p>
  );
}

/** The nickname of the account a failure on screen is about; null when there is none. */
export function useFailing(across: Failing): string | null {
  const id = useStore(across?.failing ?? NO_ACCOUNT);
  const nickname = useNicknames();
  return id === null ? null : (nickname(id) ?? null);
}

/** Around an error panel: under All accounts, it is about the account that failed (US-08, US-50). */
export function AboutFailing(props: {
  readonly across: Failing;
  readonly children: ComponentChildren;
}) {
  const id = useStore(props.across?.failing ?? NO_ACCOUNT);
  return <AboutAccount id={id}>{props.children}</AboutAccount>;
}
