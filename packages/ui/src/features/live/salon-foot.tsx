// The foot of an entry of Salon's own (US-72; ADR-0024 §5; 05 §4.6): how many of its lists are read while
// they come, or that the bound is reached, then in one line each the accounts that gave nothing, those
// with a list too big, and those that aren't all here. One line whatever their number: a household can
// have twenty, half of them down. Never focusable. ./foot.tsx is the grouped lists'.
import type { AccountId } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { cx } from '../../components/control.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStore } from '../../shell/use-store.ts';
import styles from './live.module.css';
import { namesInLine } from './foot.tsx';
import type { AcrossAccounts } from './live-view.ts';

type Across = Pick<AcrossAccounts<never>, 'notes' | 'salon'>;

const NO_NOTES: Across['notes'] = writable([]);
/** The lists that aren't Salon's own: whole as they are. */
const NO_SALON: NonNullable<Across['salon']> = {
  reading: writable(null),
  waiting: writable([]),
};

/** The lines of now; none when the entry and the rail are whole. */
export function useSalonLines(
  across: Across | undefined,
  rows: number,
  /** What is said when the device holds no more: of channels, films or series. */
  over: 'live.salon.over' | 'browse.movie.over' | 'browse.series.over' = 'live.salon.over',
): readonly string[] {
  const { t, format } = useTranslator();
  const nickname = useNicknames();
  const reading = useStore(across?.salon?.reading ?? NO_SALON.reading);
  const waiting = useStore(across?.salon?.waiting ?? NO_SALON.waiting);
  const notes = useStore(across?.notes ?? NO_NOTES);
  // An account removed meanwhile has no name, and is in no line.
  const names = (ids: readonly AccountId[]): string =>
    namesInLine(
      t,
      ids.flatMap((id) => nickname(id) ?? []),
    );
  const isLarge = (code: string): boolean => code === 'CATEGORY_TOO_LARGE';
  const out = names(notes.flatMap((note) => (isLarge(note.error.code) ? [] : note.accountId)));
  const large = names(notes.flatMap((note) => (isLarge(note.error.code) ? note.accountId : [])));
  const late = names(waiting.filter((id) => !notes.some((note) => note.accountId === id)));
  const lines: string[] = [];
  if (reading?.rest === 'over') lines.push(reading.over?.() ?? t(over, format.number(rows)));
  else if (reading !== null && reading.rest !== 'none' && reading.read > 0) {
    // Titles that the home server gives come without a list read: there is no number to say.
    lines.push(t('live.salon.read', format.number(reading.read), format.number(reading.lists)));
  }
  if (out !== '') lines.push(t('live.salon.out', out));
  if (large !== '') lines.push(t('live.salon.out.large', large));
  if (late !== '') lines.push(t('live.salon.waiting', late));
  return lines;
}

/** `lines`: `useSalonLines`, for the room the list leaves them. */
export function SalonFoot({ lines }: { readonly lines: readonly string[] }) {
  return (
    <div class={cx(lines.length > 0 && styles.foot)}>
      {lines.map((text) => (
        <p key={text} class={UTILITY_CLASSES.secondary}>
          {text}
        </p>
      ))}
    </div>
  );
}
