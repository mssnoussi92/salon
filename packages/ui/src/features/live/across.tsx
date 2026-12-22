// What Live TV says of its accounts (US-67; 05 §4.6), drawn by ./live-screen.tsx: whose channels
// these are when the accounts aren't together, and the accounts a row plays from and in which
// order. The lines about the accounts a list is without are ./foot.tsx's.
import type { ChannelSource } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { cx } from '../../components/control.ts';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStore } from '../../shell/use-store.ts';
import { AboutAccount } from '../errors/index.ts';
import type { AcrossAccounts } from './live-view.ts';
import styles from './live.module.css';

const NO_ACCOUNT: ReadableStore<AccountId | null> = writable(null);

/** "From “Trial Monday”" (05 §4.6): one account's channels, or its failure, under All accounts. */
export function FromLine({ name }: { readonly name: string | null }) {
  const { t } = useTranslator();
  return name === null ? null : <p class={styles.from}>{t('live.from', name)}</p>;
}

/** The nickname of the account a failure on screen is about; null when there is none. */
export function useFailing(across: AcrossAccounts<never> | undefined): string | null {
  const id = useStore(across?.failing ?? NO_ACCOUNT);
  const nickname = useNicknames();
  return id === null ? null : (nickname(id) ?? null);
}

/** Around an error panel: under All accounts, it is about the account that failed (US-08, US-50). */
export function AboutFailing(props: {
  readonly across: AcrossAccounts<never> | undefined;
  readonly children: ComponentChildren;
}) {
  const id = useStore(props.across?.failing ?? NO_ACCOUNT);
  return <AboutAccount id={id}>{props.children}</AboutAccount>;
}

/** What a channel row says of its other sources; undefined with one (05 §4.6). */
export function useRowSources(
  sources: readonly ChannelSource[],
): { readonly count: string; readonly also: string } | undefined {
  const { t } = useTranslator();
  const nickname = useNicknames();
  if (sources.length < 2) return undefined;
  // The accounts after the one that plays, each once: one account can have the channel twice.
  const others = new Set(sources.map((source) => source.accountId));
  if (sources[0] !== undefined) others.delete(sources[0].accountId);
  const names = [...others].map(nickname).filter((name) => name !== undefined);
  return {
    count: t('live.sources', sources.length),
    also: names.length === 0 ? '' : t('live.sources.also', names.map(isolate).join(', ')),
  };
}

/** One source a row's menu can play instead of its first (US-67b). */
export interface OtherSource {
  readonly key: string;
  readonly source: ChannelSource;
  /** "Play from “Backup”" (05 §4.11.7's words); "… · Channel A HD" when the account has two. */
  readonly label: string;
}

/**
 * The row's source chooser (its menu, US-67b): every source after the first, in the order they
 * play, named by its account. One of an account that isn't saved any more has no line.
 */
export function useOtherSources(sources: readonly ChannelSource[]): readonly OtherSource[] {
  const { t } = useTranslator();
  const nickname = useNicknames();
  const times = (id: AccountId): number =>
    sources.filter((source) => source.accountId === id).length;
  return sources.slice(1).flatMap((source) => {
    const name = nickname(source.accountId);
    if (name === undefined) return [];
    const which = times(source.accountId) > 1 ? ` · ${isolate(source.item.title)}` : '';
    const label = `${t('live.menu.from', name)}${which}`;
    return [{ key: `${source.accountId} ${source.itemKey}`, source, label }];
  });
}

/**
 * A row's sources in the order they play, a line each, the first "(plays first)" (05 §4.6): the
 * information column's (TV) and the row's menu (touch). An account that has the channel more than
 * once says which one: "Backup · Channel A HD".
 */
export function Sources(props: {
  readonly sources: readonly ChannelSource[];
  readonly class?: string | undefined;
}) {
  const { t } = useTranslator();
  const nickname = useNicknames();
  const times = (id: AccountId): number =>
    props.sources.filter((source) => source.accountId === id).length;
  const lines = props.sources.flatMap(({ accountId, itemKey, item }) => {
    const name = nickname(accountId);
    if (name === undefined) return [];
    return [{ key: `${accountId} ${itemKey}`, name, which: times(accountId) > 1 && item.title }];
  });
  if (lines.length === 0) return null;
  return (
    <div class={cx(styles.sources, props.class)}>
      <p class={styles.sourcesTitle}>{t('live.sources.title', lines.length)}</p>
      {lines.map(({ key, name, which }, i) => (
        <p key={key} class={styles.source}>
          <ProviderText text={name} />
          {which !== false && (
            <span class={styles.sourceNote}>
              {' · '}
              <ProviderText text={which} />
            </span>
          )}
          {i === 0 && lines.length > 1 && (
            <span class={styles.sourceNote}>{` ${t('live.sources.first')}`}</span>
          )}
        </p>
      ))}
    </div>
  );
}
