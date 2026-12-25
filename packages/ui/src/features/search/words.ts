// The status line's words (US-37; 05 §4.10): one sentence for all the accounts searched.
import type { ScopeLine } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import type { Translator } from '../../i18n/types.ts';

const STEPS = {
  categories: 'search.step.categories',
  live: 'search.step.live',
  movie: 'search.step.movies',
  series: 'search.step.series',
  saving: 'search.step.saving',
} as const;

export function lineWords(
  line: ScopeLine,
  t: Translator['t'],
  nickname: (id: AccountId) => string | undefined,
): string {
  if (line.say === 'soon') {
    return t(line.wait === 'a-minute' ? 'search.line.minute' : 'search.line.minutes');
  }
  if (line.say === 'late') {
    // The server may not have said yet what it is doing.
    return line.step === undefined
      ? t('search.line.late')
      : t('search.line.late.step', t(STEPS[line.step]));
  }
  if (line.say === 'limited') return t('search.line.limited');
  const { count, accountId } = line;
  const name = accountId === undefined ? undefined : nickname(accountId);
  const isSoon = line.say === 'soon-for';
  if (name !== undefined)
    return t(isSoon ? 'search.line.soon.one' : 'search.line.limited.one', name);
  return t(isSoon ? 'search.line.soon.some' : 'search.line.limited.some', count);
}
