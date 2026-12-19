// An icon from the sprite (UI-02a; UX §2.10, §8.2 Icon). The sprite is one same-origin file that
// the browser fetches once and caches; each icon is a <use> of one of its symbols, so the page
// holds two elements per icon and no SVG drawing at all (TV mode: ≤ 1,500 elements, US-15 AC3).
import styles from './icon.module.css';
import { MIRRORED_ICONS, type IconName } from './names.ts';
import spriteUrl from './sprite.svg';

export type IconSize = 'inline' | 'control' | 'feature';

export interface IconProps {
  readonly name: IconName;
  /** `control` (default): rows, buttons, tabs · `feature`: player, Home tiles · `inline`: the text's size. */
  readonly size?: IconSize;
  /**
   * The accessible name of an icon that stands alone (player and phone-header buttons, a status
   * shape read on its own). Leave it out when a visible label already names the control: the icon
   * is then hidden from screen readers (UX §2.10, §7.3).
   */
  readonly label?: string;
}

export function Icon({ name, size = 'control', label }: IconProps) {
  const classes = [styles.icon, styles[size], MIRRORED_ICONS.has(name) ? styles.mirrored : '']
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
