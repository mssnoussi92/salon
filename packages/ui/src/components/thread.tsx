// Thread (UI-13a; 05 §2.15): how far something begun has got, a line of the lamp's two colours that ends
// in a dot. It takes the place of v2's progress bar everywhere. Time runs left to right in both writing
// directions (05 §7.7), so it doesn't mirror. Decorative: the words beside it carry the value.
import { cx } from './control.ts';
import styles from './thread.module.css';

export interface ThreadProps {
  /** The place reached, from 0 to 1; outside, it is clamped. */
  readonly at: number;
  /** `card` on a picture, `small` on a small card or in a row, `player` there and on a film's page. */
  readonly size: 'card' | 'small' | 'player';
  /** On a light ground (the main key): ink. In a focused control on TV the tokens are ink already. */
  readonly ink?: boolean;
  /** The place its screen gives it. */
  readonly class?: string | undefined;
}

export function Thread({ at, size, ink = false, class: className }: ThreadProps) {
  const part = Math.min(1, Math.max(0, Number.isFinite(at) ? at : 0));
  return (
    <span
      class={cx(styles.thread, styles[size], ink && styles.ink, className)}
      dir="ltr"
      aria-hidden="true"
      style={{ '--at': String(part) }}
    >
      <span class={styles.done} />
      <span class={styles.dot} />
    </span>
  );
}
