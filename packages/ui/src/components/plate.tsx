// Plate and InitialsTile (UI-13a; 05 §2.11, §2.16): a channel, wherever it is a picture. Its logo lies
// whole on a plate of a middle tone, where a white and a black logo both read; without a logo, or when
// its request failed, two letters of the channel's name in ink.
import styles from './plate.module.css';
import { QueuedImage, usePicture } from './picture.tsx';

/**
 * Two letters from a clean title or a channel name (05 §2.11): the first letters of its first two
 * words, or the first two of a single word. Letters and digits only; Latin letters upper-cased.
 */
export function initialsOf(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
  const [first, second] = words;
  if (first === undefined) return '';
  const letters =
    second === undefined
      ? Array.from(first).slice(0, 2)
      : [Array.from(first)[0] ?? '', Array.from(second)[0] ?? ''];
  return letters.join('').toUpperCase();
}

export interface InitialsTileProps {
  /** Provider text: the channel's name. */
  readonly name: string;
}

/** Two letters in ink on a channel's plate (LIVE-13). Hidden from screen readers. */
export function InitialsTile({ name }: InitialsTileProps) {
  return (
    <span class={styles.initials} aria-hidden="true">
      <bdi dir="auto">{initialsOf(name)}</bdi>
    </span>
  );
}

export interface PlateProps {
  /** The provider's logo URL, as it is. Omitted, empty or failed: the initials. */
  readonly logo?: string | undefined;
  readonly name: string;
  readonly class?: string | undefined;
}

/**
 * A channel's plate, 16:9, as wide as its box (05 §2.16). Decorative: the row or the card it sits in is
 * named by its words. While the logo loads the plate is bare: the initials would show through a logo.
 */
export function Plate({ logo, name, class: className = '' }: PlateProps) {
  const picture = usePicture(logo, 'logo');
  return (
    <span class={`${styles.plate} ${className}`.trim()} aria-hidden="true">
      {picture.missing ? (
        <InitialsTile name={name} />
      ) : (
        <QueuedImage
          key={picture.url}
          picture={picture}
          width={160}
          height={90}
          class={styles.logo}
        />
      )}
    </span>
  );
}
