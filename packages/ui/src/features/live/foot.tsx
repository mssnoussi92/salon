// What a list across the accounts says at its foot (US-67; 05 §4.6): the accounts still being read,
// then each one left out. Live TV's list has it (./live-screen.tsx), and the channel list over the
// video (../player/guide.tsx, CHORE-LIVE-15); in a file and a stylesheet of its own, so the player
// loads nothing else of Live TV's screen. The nicknames are the shell's (`AppContext.accounts`,
// US-69): an account removed meanwhile has none, and no line.
import type { GroupNote } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import { useMemo } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { LoadingLine } from '../../components/spinner.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import type { AccountPages } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import type { ListLayout } from '../../virtual/geometry.ts';
import styles from './foot.module.css';
import type { AcrossAccounts } from './live-view.ts';

const NO_ACCOUNTS: AccountPages['list'] = writable([]);
const NO_NOTES: ReadableStore<readonly GroupNote[]> = writable([]);
const NOT_AWAITING = writable(false);

/** The nickname of a saved account; undefined for one that isn't saved any more. */
export function useNicknames(): (id: AccountId) => string | undefined {
  const list = useStore(useApp().accounts?.list ?? NO_ACCOUNTS);
  return useMemo(
    () => (id: AccountId) => list.find((account) => account.id === id)?.nickname,
    [list],
  );
}

/**
 * The list's foot (05 §4.6): other accounts still being read (the kit's line shows itself after
 * 500 ms), then one quiet line for each account left out. Never focusable; screen readers hear the
 * lines as they come. `ready`: rows are on screen, or none came; while the list loads, the line
 * over it says so.
 */
export function Foot(props: {
  readonly across: Pick<AcrossAccounts<never>, 'notes' | 'awaiting'> | undefined;
  readonly ready: boolean;
}) {
  const { t } = useTranslator();
  const nickname = useNicknames();
  const notes = useStore(props.across?.notes ?? NO_NOTES);
  const awaiting = useStore(props.across?.awaiting ?? NOT_AWAITING);
  if (props.across === undefined) return null;
  const lines = props.ready
    ? notes.flatMap(({ accountId, error }) => {
        const name = nickname(accountId);
        if (name === undefined) return [];
        const tooBig = error.code === 'CATEGORY_TOO_LARGE';
        return [
          { key: accountId, text: t(tooBig ? 'live.left.out.large' : 'live.left.out', name) },
        ];
      })
    : [];
  const waits = props.ready && awaiting;
  return (
    <div class={cx((waits || lines.length > 0) && styles.foot)}>
      {waits && <LoadingLine text={t('live.awaiting')} />}
      <div role="status">
        {lines.map(({ key, text }) => (
          <p key={key} class={styles.line}>
            {text}
          </p>
        ))}
      </div>
    </div>
  );
}

/** The block size of a list of `count` rows, in rem (16 design px each): its foot goes under it. */
export function listExtent({ tileSize, padding }: ListLayout, count: number): string {
  return `${String((padding.start + count * tileSize + padding.end) / 16)}rem`;
}
