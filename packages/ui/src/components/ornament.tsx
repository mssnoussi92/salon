// Ornament (UI-13a; 05 §2.2, §2.11): what stands where a film, a series or an episode has no picture.
// Three shapes, a standing arch, a lying bowl and a dot, in one of four colour ways × 16 arrangements,
// drawn by CSS gradients alone: no request, and one element for the drawing. Both come from a hash of
// the clean title, so a title keeps its ornament everywhere. With `plate`, the title stands on linen at
// its foot, and what the caller puts inside (a card's thread) just above it.
import type { ComponentChildren } from 'preact';
import styles from './ornament.module.css';

/** The rows a drawing is made of: one arch, one bowl, or four small shapes with a dot, both ways up. */
const ROWS = ['arch', 'down', 'bowl', 'up'] as const;

export interface OrnamentDrawing {
  /** The colour way, 1 to 4 (`--color-orn-1-*` to `-4-*`). */
  readonly way: number;
  /** 0 to 15, as docs/design/ornament.webp lists them. */
  readonly arrangement: number;
}

/**
 * The drawing of a title: FNV-1a over its UTF-16 code units, two bits for the way and four for the
 * arrangement. `before` is the title beside it in the same row: when both have the same drawing, this
 * one takes the next arrangement.
 */
export function ornamentOf(title: string, before?: string): OrnamentDrawing {
  let hash = 0x811c9dc5;
  for (let i = 0; i < title.length; i += 1) {
    hash ^= title.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const drawing = { way: (hash & 3) + 1, arrangement: (hash >>> 2) & 15 };
  if (before === undefined) return drawing;
  const beside = ornamentOf(before);
  return beside.way === drawing.way && beside.arrangement === drawing.arrangement
    ? { way: drawing.way, arrangement: (drawing.arrangement + 1) & 15 }
    : drawing;
}

export interface OrnamentProps {
  /** Provider text: the clean title. */
  readonly title: string;
  /** `plate` (default): the title on a linen plate at the foot. `none` where it stands beside it. */
  readonly label?: 'plate' | 'none';
  /** After the title on the plate, in soft ink. */
  readonly year?: string | undefined;
  /** The title beside it in the same row, so that two neighbours never have the same drawing. */
  readonly before?: string;
  /** Just above the plate: a card's thread. */
  readonly children?: ComponentChildren;
}

/** It fills its box, which is `position: relative`, clips it, and is no taller than 2:3. */
export function Ornament({ title, label = 'plate', year, before, children }: OrnamentProps) {
  const { way, arrangement } = ornamentOf(title, before);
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
              {title}
              {year !== undefined && <span class={styles.year}>{` ${year}`}</span>}
            </bdi>
          </span>
        </span>
      )}
    </>
  );
}
