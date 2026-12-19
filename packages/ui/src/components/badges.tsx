// Chips, badges and the progress bar (UI-02b; 05 §2.3 status recipes, §4.18, §8.2). Never colour
// alone: every status is a shape (icon) and a word (A11Y-05, US-60 AC3). None of them is focusable:
// a card or a row is one control, named from its content (05 §7.3).
import type { LanguageChip as ChipCode } from '@salon/core/domain';
import { useTranslator } from '../i18n/use-translator.ts';
import type { MessageKey } from '../i18n/types.ts';
import { Icon, type IconName } from '../icons/index.ts';
import { UTILITY_CLASSES } from '../styles/index.ts';
import styles from './badges.module.css';
import { cx } from './control.ts';

/**
 * neutral: surface-3 (a countdown over 6 h, an unknown status) · success: surface-3 with the
 * success icon (Active) · warning, danger: filled, inverse words (under 6 h, under 1 h, expired).
 */
export type StatusKind = 'neutral' | 'success' | 'warning' | 'danger';

export interface StatusBadgeProps {
  readonly kind: StatusKind;
  /** The shape: check (Active), clock (countdown), warning, alert, question (05 §2.3). */
  readonly icon: IconName;
  /** "Active", "3 d 4 h", "Expired", or the raw status text. */
  readonly text: string;
}

/** A status or expiry chip (05 §2.3, §8.2 `ExpiryChip` / `StatusBadge`). Countdowns aren't live regions. */
export function StatusBadge({ kind, icon, text }: StatusBadgeProps) {
  return (
    <span class={cx(styles.status, styles[kind])}>
      <Icon name={icon} size="inline" />
      <span class={cx(styles.badgeText, UTILITY_CLASSES.tabularNums)}>{text}</span>
    </span>
  );
}

const CHIP_KEYS: Readonly<
  Record<ChipCode, { readonly shown: MessageKey; readonly spoken: MessageKey }>
> = {
  FR: { shown: 'components.chip.fr', spoken: 'components.chip.fr.name' },
  AR: { shown: 'components.chip.ar', spoken: 'components.chip.ar.name' },
  EN: { shown: 'components.chip.en', spoken: 'components.chip.en.name' },
  SUB: { shown: 'components.chip.sub', spoken: 'components.chip.sub.name' },
  DUB_AR: { shown: 'components.chip.dubar', spoken: 'components.chip.dubar.name' },
};

/** At most two chips on a card; the second becomes a count past that (05 §4.18: FR `+2`). */
export const CARD_CHIPS = 2;

/**
 * The chips as they are drawn: "Dub AR replaces AR when both are present, because it says more"
 * (05 §4.18). The same array when there is nothing to drop.
 */
export function shownChips(chips: readonly ChipCode[]): readonly ChipCode[] {
  return chips.includes('DUB_AR') && chips.includes('AR')
    ? chips.filter((chip) => chip !== 'AR')
    : chips;
}

export interface LanguageChipsProps {
  /** In `languageChips()` order (FR, AR, EN, Sub, Dub AR), the category-wide ones already left off. */
  readonly chips: readonly ChipCode[];
  /** Cards show two at most (05 §4.18); the focus info line and detail pages show all. */
  readonly max?: number;
  /**
   * Whether the chips say their spoken names where they are drawn (the default). A card says them
   * after its title and year instead (`LanguageChipNames`, 05 §4.18's order).
   */
  readonly spoken?: boolean;
  /**
   * Whether a second chip may go under the first when the space is narrower than both: a card's
   * corner on a phone's three columns (`Sub` `Dub AR` in French is `VOST` `Doublé AR`).
   */
  readonly wrap?: boolean;
}

/**
 * Language chips: short words on a dark fill, every language alike (05 §4.18). Screen readers
 * hear their spoken names ("French, subtitled") as part of the card's name, not the short words.
 */
export function LanguageChips({
  chips: given,
  max = Infinity,
  spoken = true,
  wrap = false,
}: LanguageChipsProps) {
  const { t } = useTranslator();
  const chips = shownChips(given);
  if (chips.length === 0) return null;
  const shown = chips.length > max ? chips.slice(0, Math.max(0, max - 1)) : chips;
  const more = chips.length - shown.length;
  return (
    <span class={styles.chips}>
      <span class={cx(styles.chipRow, wrap && styles.chipRowWrap)} aria-hidden="true">
        {shown.map((chip) => (
          <span key={chip} class={styles.chip}>
            {t(CHIP_KEYS[chip].shown)}
          </span>
        ))}
        {more > 0 && <span class={styles.chip}>+{more}</span>}
      </span>
      {spoken && <LanguageChipNames chips={chips} />}
    </span>
  );
}

/** The chips' spoken names, for screen readers only: "French, Subtitled" (05 §4.18). */
export function LanguageChipNames({ chips: given }: { readonly chips: readonly ChipCode[] }) {
  const { t } = useTranslator();
  const chips = shownChips(given);
  if (chips.length === 0) return null;
  return (
    <span class={UTILITY_CLASSES.visuallyHidden}>
      {chips.map((chip) => t(CHIP_KEYS[chip].spoken)).join(', ')}
    </span>
  );
}

export interface TextBadgeProps {
  readonly text: string;
  readonly icon?: IconName;
}

export interface PlayabilityBadgeProps extends TextBadgeProps {
  /** The format the words are about, drawn before them: "MKV" in "MKV · Plays in VLC" (US-28). */
  readonly label?: string;
  /** The badge warns ("May not play on this device"): the icon in the warning colour (05 §2.2). */
  readonly warn?: boolean;
  /**
   * Where a slot is small (a phone's episode row): the icon and the label show, and the words stay
   * for screen readers. Without a label the words show.
   */
  readonly brief?: boolean;
}

/**
 * "MKV · Plays in VLC": a solid dark badge with an icon and words, on art or on a page (05 §2.3
 * Playability, §4.7, §4.8; the chips' recipe, §4.18). Never colour alone: the icon is a shape and
 * the words say it (A11Y-05).
 */
export function PlayabilityBadge(props: PlayabilityBadgeProps) {
  const { text, icon, label } = props;
  const brief = props.brief === true && label !== undefined;
  return (
    <span class={cx(styles.playability, props.warn === true && styles.warn)}>
      {icon !== undefined && <Icon name={icon} size="inline" />}
      <span class={cx(icon !== undefined && styles.badgeText)}>
        {label}
        {label !== undefined && (brief ? ' ' : <span aria-hidden="true">{' · '}</span>)}
        {brief ? <span class={UTILITY_CLASSES.visuallyHidden}>{text}</span> : text}
      </span>
    </span>
  );
}

/** The other tags removed from a title ("MULTI", "4K"): tertiary words with no fill (05 §4.18). */
export function TagChip({ text }: TextBadgeProps) {
  return <span class={styles.tag}>{text}</span>;
}

export interface WatchedBadgeProps {
  /**
   * The word "Watched" beside the tick, where a row has room for it (05 §4.9: "✓ Watched"); the
   * tick is then a shape only. Without it, the tick alone is named "Watched" (a poster, 05 §2.3).
   */
  readonly word?: boolean;
  readonly class?: string | undefined;
}

/** The round success tick on a watched card or row, "Watched" for screen readers (05 §2.3). */
export function WatchedBadge({ word = false, class: className }: WatchedBadgeProps) {
  const { t } = useTranslator();
  if (!word) {
    return (
      <span class={cx(styles.watched, className)}>
        <Icon name="check" size="inline" label={t('components.watched')} />
      </span>
    );
  }
  return (
    <span class={cx(styles.watchedMark, className)}>
      <span class={styles.watched}>
        <Icon name="check" size="inline" />
      </span>
      <span class={styles.watchedWord}>{t('components.watched')}</span>
    </span>
  );
}

export interface ProgressBarProps {
  /** From 0 to 1; outside, it is clamped. */
  readonly value: number;
  readonly class?: string | undefined;
}

/**
 * Watch progress: the accent fill on a surface-3 track (05 §2.3, §8.2). Time runs left to right in
 * both writing directions (05 §7.7), so the bar doesn't mirror. Decorative: the words beside it
 * ("32 min left") carry the value.
 */
export function ProgressBar({ value, class: className }: ProgressBarProps) {
  const part = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <span class={cx(styles.progress, className)} dir="ltr" aria-hidden="true">
      <span class={styles.progressFill} style={{ transform: `scaleX(${part})` }} />
    </span>
  );
}
