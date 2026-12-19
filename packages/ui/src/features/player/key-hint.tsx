// One line of key glyphs and words (05 §8.2 `KeyHint`): under the channel list over the video
// (US-21) and under the live banner on a device's first 10 zaps (US-23a; 05 §4.11.3). The keys
// are the remote's, so it shows in TV mode only (each caller checks). On the strong scrim, so it
// reads over any picture; never focusable, and hidden from screen readers, which hear the focus.
import { cx } from '../../components/control.ts';
import styles from './key-hint.module.css';

/** A key's glyph or name, and what it does there: `['▲ ▼', 'browse']`. */
export type KeyHintItem = readonly [key: string, what: string];

export interface KeyHintProps {
  readonly keys: readonly KeyHintItem[];
  /** Where the caller places it (a CSS module's class). */
  readonly class?: string | undefined;
}

export function KeyHint({ keys, class: place }: KeyHintProps) {
  return (
    <p class={cx(styles.hint, place)} aria-hidden="true">
      {keys.map(([key, what]) => (
        <span key={key} class={styles.item}>
          <span class={styles.key}>{key}</span>
          <span>{what}</span>
        </span>
      ))}
    </p>
  );
}
