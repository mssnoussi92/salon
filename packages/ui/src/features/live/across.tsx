// What Live TV says of its rows' accounts (US-67; 05 §4.6): the accounts a row plays from and in which
// order. Whose channels these are when the accounts aren't together is ./from.tsx's; the lines about the
// accounts a list is without are ./foot.tsx's.
import type { ChannelSource } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useNicknames } from '../../shell/nicknames.ts';

/** What a channel row says of its other sources; undefined with one (05 §4.6). */
export function useRowSources(
  sources: readonly ChannelSource[],
): { readonly count: string; readonly also: string } | undefined {
  const { t } = useTranslator();
  return sourcesSaid(sources, useNicknames(), t);
}

/** The same, for a row that is no component (the TV's painted ones, ./tv-rows.tsx). */
export function sourcesSaid(
  sources: readonly ChannelSource[],
  nickname: ReturnType<typeof useNicknames>,
  t: Translator['t'],
): { readonly count: string; readonly also: string } | undefined {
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

/** One of a row's sources, as its sheet names it (05 §4.6). */
export interface NamedSource {
  readonly key: string;
  readonly source: ChannelSource;
  readonly name: string;
  /** The channel's own name there, when the account has it more than once. */
  readonly which?: string;
}

/**
 * The row's sources in the order they play, each named by its account. One of an account that isn't saved
 * any more has no line.
 */
export function useNamedSources(sources: readonly ChannelSource[]): readonly NamedSource[] {
  const nickname = useNicknames();
  const times = (id: AccountId): number =>
    sources.filter((source) => source.accountId === id).length;
  return sources.flatMap((source) => {
    const name = nickname(source.accountId);
    if (name === undefined) return [];
    const which = times(source.accountId) > 1 ? { which: source.item.title } : {};
    return [{ key: `${source.accountId} ${source.itemKey}`, source, name, ...which }];
  });
}
