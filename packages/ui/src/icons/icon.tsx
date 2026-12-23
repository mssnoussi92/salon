// An icon from the sprite, and the mark (UI-02a, redrawn in UI-13a; UX §2.10, §8.2 Icon). The sprite
// is one same-origin file that the browser fetches once and caches; each icon is a <use> of one of
// its symbols, so the page holds two elements per icon and no SVG drawing at all (TV mode: ≤ 1,500
// elements, US-15 AC3).
import styles from './icon.module.css';
import { ALWAYS_LIT_ICONS, MIRRORED_ICONS, type IconName } from './names.ts';
import spriteUrl from './sprite.svg';

export type IconSize = 'inline' | 'control' | 'feature';

export interface IconProps {
  readonly name: IconName;
  /** `control` (default): rows, buttons, tabs · `feature`: player, Home tiles · `inline`: the text's size. */
  readonly size?: IconSize;
  /**
   * The lamp is on: the part that holds the light takes its two colours (UX §2.10). For what is on (the
   * open section, a kept download), never to decorate and never the only sign. `star-filled` and
   * `tick-box-on` are always lit.
   */
  readonly lit?: boolean;
  /**
   * The accessible name of an icon that stands alone (player and phone-header buttons, a status
   * shape read on its own). Leave it out when a visible label already names the control: the icon
   * is then hidden from screen readers (UX §2.10, §7.3).
   */
  readonly label?: string;
}

export function Icon({ name, size = 'control', lit = false, label }: IconProps) {
  const classes = [
    styles.icon,
    styles[size],
    lit || ALWAYS_LIT_ICONS.has(name) ? styles.lit : '',
    MIRRORED_ICONS.has(name) ? styles.mirrored : '',
  ]
    .filter(Boolean)
    .join(' ');
  const use = <use href={`${spriteUrl}#${name}`} />;
  return label === undefined ? (
    <svg class={classes} viewBox="0 0 24 24" aria-hidden="true">
      {use}
    </svg>
  ) : (
    <svg class={classes} viewBox="0 0 24 24" role="img" aria-label={label}>
      {use}
    </svg>
  );
}

/**
 * Salon's mark: an arch, the window, over its dot, the lamp in it (UX §2.10). As tall as its text. The
 * symbol's own viewBox, which doesn't start at 0, fits it to the box: a second one here would shift it.
 */
export function Mark() {
  return (
    <svg class={[styles.icon, styles.mark].join(' ')} aria-hidden="true">
      <use href={`${spriteUrl}#mark`} />
    </svg>
  );
}
