// What a list across the accounts says at its foot (US-67; 05 §4.6): the accounts still being read,
// then each one left out. Live TV's list has it (./live-screen.tsx), and the channel list over the
// video (../player/guide.tsx, CHORE-LIVE-15); in a file and a stylesheet of its own, so the player
// loads nothing else of Live TV's screen. The nicknames are the shell's (`AppContext.accounts`,
// US-69): an account removed meanwhile has none, and no line.
import type { GroupNote } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import { cx } from '../../components/control.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { LoadingLine } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStore } from '../../shell/use-store.ts';
import type { ListLayout } from '../../virtual/geometry.ts';
import styles from './live.module.css';
import type { AcrossAccounts } from './live-view.ts';

const NO_NOTES: ReadableStore<readonly never[]> = writable([]);
const NOT_AWAITING = writable(false);
const NOBODY: ReadableStore<readonly AccountId[]> = writable([]);

/** Accounts named in a line, before "and 4 others": a household can have twenty. */
const NAMED = 2;

/** The accounts of one line, by their nicknames: two at most, and how many others. */
export function namesInLine(
  t: ReturnType<typeof useTranslator>['t'],
  nicknames: readonly string[],
): string {
  const said = nicknames.slice(0, NAMED).map(isolate).join(', ');
  const others = nicknames.length - NAMED;
  return others <= 0 ? said : t('live.salon.names.more', said, others);
}

/**
 * The list's foot (05 §4.6): other accounts still being read (the kit's line shows itself after
 * 500 ms), then one quiet line for each account left out. Never focusable; screen readers hear the
 * lines as they come. `ready`: rows are on screen, or none came; while the list loads, the line
 * over it says so.
 */
export function Foot<N extends GroupNote>(props: {
  readonly across:
    | (Pick<AcrossAccounts<never>, 'awaiting'> & {
        readonly notes: ReadableStore<readonly N[]>;
        /** Those awaited for long: the line names them (Movies and Series, US-71). */
        readonly late?: ReadableStore<readonly AccountId[]>;
      })
    | undefined;
  readonly ready: boolean;
  /** Other words for a note than Live TV's, where the screen has some (Movies and Series, US-71). */
  readonly say?: (note: N, nickname: string) => string | undefined;
}) {
  const { t } = useTranslator();
  const nickname = useNicknames();
  const notes = useStore<readonly N[]>(props.across?.notes ?? NO_NOTES);
  const awaiting = useStore(props.across?.awaiting ?? NOT_AWAITING);
  const slow = useStore(props.across?.late ?? NOBODY);
  const late = namesInLine(
    t,
    slow.flatMap((id) => nickname(id) ?? []),
  );
  if (props.across === undefined) return null;
  const lines = props.ready
    ? notes.flatMap((note) => {
        const { accountId, error } = note;
        const name = nickname(accountId);
        if (name === undefined) return [];
        const tooBig = error.code === 'CATEGORY_TOO_LARGE';
        return [
          {
            key: accountId,
            text:
              props.say?.(note, name) ?? t(tooBig ? 'live.left.out.large' : 'live.left.out', name),
          },
        ];
      })
    : [];
  const waits = props.ready && awaiting;
  return (
    <div class={cx((waits || lines.length > 0) && styles.foot)}>
      {waits && (
        <LoadingLine text={late === '' ? t('live.awaiting') : t('live.awaiting.late', late)} />
      )}
      <div role="status">
        {lines.map(({ key, text }) => (
          <p key={key} class={UTILITY_CLASSES.secondary}>
            {text}
          </p>
        ))}
      </div>
    </div>
  );
}

/** The block size of a list of `count` rows, in rem (16 design px each): its foot goes under it. */
export function listExtent({ tileSize, gap, padding }: ListLayout, count: number): string {
  const rows = count * tileSize + Math.max(0, count - 1) * gap;
  return `${String((padding.start + rows + padding.end) / 16)}rem`;
}
