// Ornament (UI-13a; 05 §2.2, §2.11): what stands where a film, a series or an episode has no picture.
// Three shapes, a standing arch, a lying bowl and a dot, in one of four colour ways × 16 arrangements,
// drawn by CSS gradients alone: no request, and one element for the drawing. Both come from a hash of
// the clean title, so a title keeps its ornament everywhere. With `plate`, the title stands on linen at
// its foot, and what the caller puts inside (a card's thread) just above it.
import type { ComponentChildren } from 'preact';
import styles from './ornament.module.css';

/** The rows a drawing is made of, u, D, d and U of UX §2.11, in the order "next" follows. */
const ROWS = ['arch', 'down', 'bowl', 'up'] as const;

export interface OrnamentDrawing {
  /** The colour way, 1 to 4 (`--color-orn-1-*` to `-4-*`). */
  readonly way: number;
  /** 0 to 15, as docs/design/ornament.webp lists them. */
  readonly arrangement: number;
}

/**
 * The drawing of a title: FNV-1a over its UTF-16 code units, two bits for the way and four for the
 * arrangement. `next`: the arrangement after it, in the same colours.
 */
export function ornamentOf(title: string, next = false): OrnamentDrawing {
  let hash = 0x811c9dc5;
  for (let i = 0; i < title.length; i += 1) {
    hash ^= title.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return { way: (hash & 3) + 1, arrangement: ((hash >>> 2) + (next ? 1 : 0)) & 15 };
}

export interface OrnamentProps {
  /** Provider text: the clean title. */
  readonly title: string;
  /** `plate` (default): the title on a linen plate at the foot. `none` where it stands beside it. */
  readonly label?: 'plate' | 'none';
  /** Before the title on the plate, its place in an ordered list: "12." (05 §4.7.1). */
  readonly rank?: string | null | undefined;
  /** After the title on the plate, in soft ink, on touch and desktop. */
  readonly year?: string | undefined;
  /**
   * The arrangement after its own: a row or a grid sets it when the neighbour before draws the same
   * (compare their `ornamentOf`), so that two neighbours never have the same drawing.
   */
  readonly next?: boolean | undefined;
  /** Just above the plate: a card's thread. */
  readonly children?: ComponentChildren;
}

/** It fills its box, which is `position: relative`, clips it, and is no taller than 2:3. */
export function Ornament(props: OrnamentProps) {
  const { title, label = 'plate', rank, year, next, children } = props;
  const { way, arrangement } = ornamentOf(title, next);
  const outer = ROWS[arrangement >> 2] ?? 'arch';
  const inner = ROWS[arrangement & 3] ?? 'arch';
  return (
    <>
      <span
        class={[
          styles.ornament,
          styles[`way${way}`],
          styles[`${inner}Inner`],
          styles[`${outer}Outer`],
        ].join(' ')}
        aria-hidden="true"
      />
      {label === 'plate' && (
        <span class={styles.foot} aria-hidden="true">
          {children}
          <span class={styles.plate}>
            <bdi class={styles.title} dir="auto">
              {rank != null && <span class={styles.year}>{`${rank} `}</span>}
              {title}
              {year !== undefined && <span class={styles.year}>{` ${year}`}</span>}
            </bdi>
          </span>
        </span>
      )}
    </>
  );
}
