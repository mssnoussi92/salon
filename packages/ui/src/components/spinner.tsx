// Loading shapes (UI-02b; 05 §4.15.1, §8.2 Spinner, Skeleton): a spinner that appears only after
// 500 ms, skeleton blocks in the final layout's shapes, and the "Loading Action…" line. The 500 ms
// wait is the stylesheet's (an animation delay): no timer, no render.
import { cx } from './control.ts';
import styles from './spinner.module.css';

export interface SpinnerProps {
  /** `control` (default): in a button, beside a field · `inline`: the size of the text around it. */
  readonly size?: 'control' | 'inline';
  /** Default true: hidden for the first 500 ms (05 §2.8 Loading). */
  readonly delayed?: boolean;
  readonly class?: string | undefined;
}

/** Decorative: the control or the line around it says what is loading (`aria-busy`, the text). */
export function Spinner({ size = 'control', delayed = true, class: className }: SpinnerProps) {
  return (
    <span
      class={cx(styles.spinner, styles[size], delayed && styles.delayed, className)}
      aria-hidden="true"
    />
  );
}

export interface SkeletonProps {
  /** `block` fills its parent (a poster, a still, a logo box) · `text` is one line of text. */
  readonly shape?: 'block' | 'text';
  /** A shorter text bar, for a second line. */
  readonly short?: boolean;
  readonly class?: string | undefined;
}

/**
 * A grey shape on surface-1 where content will be (05 §4.15.1): static on TV, a slow pulse on the
 * phone and desktop, still with reduced motion. Never focusable and hidden from screen readers.
 */
export function Skeleton({ shape = 'block', short = false, class: className }: SkeletonProps) {
  return (
    <span
      class={cx(styles.skeleton, styles[shape], short && styles.short, className)}
      aria-hidden="true"
    />
  );
}

export interface LoadingLineProps {
  /** "Loading Action…", from the screen's catalogue. */
  readonly text: string;
}

/** The line under a skeleton that is still loading after 500 ms (05 §4.15.1), with a spinner. */
export function LoadingLine({ text }: LoadingLineProps) {
  return (
    <p class={styles.loadingLine} role="status">
      <Spinner size="inline" delayed={false} />
      <span class={styles.loadingText}>{text}</span>
    </p>
  );
}
