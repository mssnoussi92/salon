// The timing of a file's subtitles (PLY-07a; OD-09 §2; 05 §4.11.1), under the choices of the sheet of sound and
// subtitles (./track-sheet.tsx).
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { SHIFT_STEP_SEC } from './subtitle-files.ts';
import type { FileRows } from './track-menu.tsx';
import styles from './tracks.module.css';

/** The offset as the timing row shows it: "+1.5 s", "−0.5 s", "0 s". */
function useOffsetText(): (sec: number) => string {
  const { t, format } = useTranslator();
  return (sec) => {
    const sign = sec > 0 ? '+' : sec < 0 ? '\u2212' : '';
    return t('tracks.timing.value', `${sign}${format.number(Math.abs(sec))}`);
  };
}

/**
 * The timing of the subtitles from a file while they are on (PLY-07a; 05 §4.11.1): −0.5 s, the offset, read
 * out as it changes, +0.5 s, and a line saying which way to press.
 */
export function FileTiming(props: {
  /** The sheet's focus ID: the keys are `<id>.earlier` and `<id>.later`. */
  readonly id: string;
  readonly files: FileRows;
  readonly offsetSec: number;
  readonly order?: number;
}) {
  const { id, files, offsetSec, order } = props;
  const { t } = useTranslator();
  const offsetText = useOffsetText();
  const labelId = `${id}-timing-label`;
  return (
    <div class={styles.timing} role="group" aria-labelledby={labelId}>
      <span id={labelId} class={cx(styles.timingLabel, UTILITY_CLASSES.secondary)}>
        {t('tracks.timing')}
      </span>
      <FocusZone
        id={`${id}.timing`}
        layout="row"
        class={styles.timingRow}
        {...(order === undefined ? {} : { order })}
      >
        <Button
          id={`${id}.earlier`}
          label={t('tracks.timing.earlier')}
          onPress={() => files.shift(-SHIFT_STEP_SEC)}
        />
        <span
          class={cx(styles.timingValue, UTILITY_CLASSES.tabularNums)}
          role="status"
          aria-live="polite"
        >
          {offsetText(offsetSec)}
        </span>
        <Button
          id={`${id}.later`}
          label={t('tracks.timing.later')}
          onPress={() => files.shift(SHIFT_STEP_SEC)}
        />
      </FocusZone>
      <p class={cx(styles.timingHint, UTILITY_CLASSES.secondary)}>{t('tracks.timing.hint')}</p>
    </div>
  );
}
