// Cards and tiles (UI-02b; 05 §2.8, §2.11, §3.3, §4.7, §4.18, §7.3, §8.1): PosterCard,
// ContinueCard, ChannelTile, SectionTile, and the skeletons a VirtualGrid or a rail shows while its
// first page loads. A card is one control named from its visible content in reading order
// (05 §7.3): its words come first in the document and the art is drawn above them. Focused: the
// frame around the picture, scale 1.08 and the lamp's halo behind it (TV); pressed: the pressed scale.
// No picture, or it failed: the ornament with the title on it, or the channel's initials.
import type { LanguageChip as ChipCode } from '@salon/core/domain';
import { ProviderText } from '../i18n/provider-text.tsx';
import { useTranslator } from '../i18n/use-translator.ts';
import { Icon, type IconName } from '../icons/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../styles/index.ts';
import { Slot } from './artwork.tsx';
import {
  LanguageChipNames,
  LanguageChips,
  PlayabilityBadge,
  type PlayabilityBadgeProps,
  WatchedBadge,
  CARD_CHIPS,
} from './badges.tsx';
import styles from './cards.module.css';
import { cx, useControl, type ControlBinding, type FocusableProps } from './control.ts';
import { usePicture } from './picture.tsx';
import { Plate } from './plate.tsx';
import { Skeleton } from './spinner.tsx';
import { Thread } from './thread.tsx';

const TILE = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.scale, INTERACTION_CLASSES.tile];

/**
 * The `<img>` sizes of a card (05 §2.11): a `w185` poster's. The pipeline requests `w185` or `w342`
 * (pixel ratio 2 off TV, 05 §3.4); the box, not the image, sets the size on screen.
 */
const POSTER = { width: 185, height: 278 } as const;

/** The account a card opens or plays from, on a screen of several (US-69; 05 §4.5). */
export interface CardAccountProps {
  /** The end of the card's accessible name, for screen readers only: ", from Backup". */
  readonly from?: string;
  /** Its nickname on the second line, when another account's card has the same title. */
  readonly account?: string;
}

export interface PosterCardProps extends CardAccountProps {
  /** The virtualiser's `control`, or `{ ref: useFocusItem(id) }` outside a virtual list. */
  readonly control: ControlBinding;
  /** The clean title (provider text, `dir="auto"`): one line on TV, two on the phone. */
  readonly title: string;
  /** Kept at the end of the title line: the year (05 §4.7). */
  readonly year?: string;
  /** Under the title: "32 min left", "S01 E04" (Home rails). */
  readonly subLabel?: string;
  /** The poster URL; omitted or failed: the ornament, with the title and the year on its plate. */
  readonly art?: string;
  /** Language chips at the top-start corner, two at most (05 §4.18). */
  readonly chips?: readonly ChipCode[];
  /** The playability badge at the top end: "MKV", "Plays in VLC" (05 §4.7). */
  readonly badge?: string;
  /** The Watched tick at the top end, named "Watched" (05 §2.3, §4.18). */
  readonly watched?: boolean;
  /**
   * Watch progress from 0 to 1, the thread at the picture's foot. It is a shape only: the sub-label
   * ("32 min left") says it, or, without one, "In progress" for screen readers (05 §2.3, §7.2).
   */
  readonly progress?: number;
  /** The ornament's arrangement after its own (`Ornament`): the card before it draws the same. */
  readonly next?: boolean;
  /** No words under the picture: they are for screen readers, and the wall says them (05 §2.16). */
  readonly bare?: boolean;
  /** The screen puts a menu button over the art's top end (05 §4.5): the chips keep clear of it. */
  readonly menuRoom?: boolean;
  readonly onSelect?: () => void;
}

/** The second line's account: screen readers hear it at the name's end instead (`from`). */
const AccountLine = ({ account }: { readonly account: string | undefined }) =>
  account === undefined ? null : (
    <span class={cx(styles.account, UTILITY_CLASSES.truncate)} aria-hidden="true">
      <ProviderText text={account} as="span" />
    </span>
  );

/** Last in the card, after its badges, so the name ends with it. */
const From = ({ from }: { readonly from: string | undefined }) =>
  from === undefined ? null : <span class={UTILITY_CLASSES.visuallyHidden}>{from}</span>;

/** A poster in a grid or a rail (05 §8.1 PosterCard). */
export function PosterCard(props: PosterCardProps) {
  const { t } = useTranslator();
  const { title, chips = [], badge, watched = false, progress } = props;
  const picture = usePicture(props.art, 'poster');
  return (
    <button
      {...props.control}
      type="button"
      class={cx(styles.card, styles.posterCard, ...TILE)}
      onClick={() => props.onSelect?.()}
    >
      <span class={props.bare === true ? UTILITY_CLASSES.visuallyHidden : styles.words}>
        {/* Without a picture the title stands on the ornament's plate: here for screen readers only. */}
        <span class={picture.missing ? UTILITY_CLASSES.visuallyHidden : styles.titleLine}>
          <ProviderText text={title} as="span" class={styles.title} />
          {props.year !== undefined && <span class={styles.year}>{props.year}</span>}
        </span>
        <AccountLine account={props.account} />
        {/* "The Long Film Title, 2019, French, subtitled, 32 minutes left" (05 §4.18). */}
        <LanguageChipNames chips={chips} />
        {props.subLabel !== undefined && <span class={styles.subLabel}>{props.subLabel}</span>}
        {props.subLabel === undefined && progress !== undefined && (
          <span class={UTILITY_CLASSES.visuallyHidden}>{t('components.inprogress')}</span>
        )}
      </span>
      <span class={styles.artBox}>
        <Slot
          name={title}
          shape="poster"
          {...POSTER}
          picture={picture}
          titled
          year={props.year}
          next={props.next}
        >
          {progress !== undefined && (
            <span class={styles.thread}>
              <Thread at={progress} size="card" />
            </span>
          )}
        </Slot>
        <span class={styles.overlay}>
          <span class={cx(styles.overlayTop, props.menuRoom === true && styles.menuRoom)}>
            <LanguageChips chips={chips} max={CARD_CHIPS} spoken={false} wrap />
            <span class={styles.overlayEnd}>
              {badge !== undefined && <PlayabilityBadge text={badge} />}
              {watched && <WatchedBadge />}
            </span>
          </span>
        </span>
        <From from={props.from} />
      </span>
    </button>
  );
}

export interface EpisodeCardProps {
  readonly control: ControlBinding;
  /** What a screen reader hears of it: "Episode 4, The Fourth Episode, 44 min". */
  readonly name: string;
  /** On the picture: "E4". */
  readonly code: string;
  /** The series' title and the code: the ornament's arrangement. */
  readonly seed: string;
  /** The still, else the series' backdrop; none, or it failed: the ornament (05 §4.9). */
  readonly art?: string | undefined;
  readonly watched?: boolean;
  /** Watch progress from 0 to 1: the thread at the picture's foot. */
  readonly progress?: number | undefined;
  /** Its playability badge, at the top end (US-28). */
  readonly badge?: PlayabilityBadgeProps | null;
  readonly onSelect: () => void;
}

/** An episode in the TV's row (05 §4.9): the picture in 16:9 with its number on it, no words under it. */
export function EpisodeCard(props: EpisodeCardProps) {
  const { t } = useTranslator();
  const { progress, badge, watched = false } = props;
  const picture = usePicture(props.art, 'still');
  return (
    <button
      {...props.control}
      type="button"
      class={cx(styles.card, styles.plateCard, ...TILE)}
      onClick={() => props.onSelect()}
    >
      <span class={UTILITY_CLASSES.visuallyHidden}>
        {props.name}
        {progress !== undefined && `, ${t('components.inprogress')}`}
      </span>
      <span class={styles.artBox}>
        <Slot name={props.seed} shape="wide" width={400} height={225} picture={picture}>
          <span class={styles.episode}>
            <span class={styles.episodeCode}>{props.code}</span>
          </span>
          {progress !== undefined && (
            <span class={styles.episodeThread}>
              <Thread at={progress} size="card" />
            </span>
          )}
        </Slot>
        <span class={styles.overlay}>
          <span class={styles.overlayTop}>
            <span class={styles.overlayEnd}>
              {badge != null && <PlayabilityBadge {...badge} brief />}
            </span>
          </span>
          {watched && <WatchedBadge class={styles.episodeWatched} />}
        </span>
      </span>
    </button>
  );
}

export interface ContinueCardProps extends Omit<PosterCardProps, 'progress' | 'subLabel'> {
  readonly progress: number;
  /** "32 min left", "S01 E04 · 12 min left". */
  readonly subLabel: string;
}

/** A Continue watching card: the poster, its thread and a sub-label (05 §8.1 ContinueCard). */
export function ContinueCard(props: ContinueCardProps) {
  return <PosterCard {...props} />;
}

/** A poster card's skeleton: the poster shape and a title bar, never focusable (05 §4.15.1). */
/** `words`: a bar for the title under it; the TV's posters have none (05 §2.16). */
export function PosterCardSkeleton({ words = true }: { readonly words?: boolean }) {
  return (
    <span class={styles.skeleton} aria-hidden="true">
      <Skeleton class={styles.posterSkeleton} />
      {words && <Skeleton shape="text" short class={styles.textSkeleton} />}
    </span>
  );
}

export interface ChannelTileProps extends CardAccountProps {
  readonly control: ControlBinding;
  /** The channel's name (provider text). */
  readonly name: string;
  /** The logo URL; omitted or failed: the channel's initials on the plate. */
  readonly logo?: string;
  readonly onSelect?: () => void;
}

/** A channel on Home and in search: its plate and its name below (05 §2.16, §3.3). No chips. */
export function ChannelTile(props: ChannelTileProps) {
  return (
    <button
      {...props.control}
      type="button"
      class={cx(styles.card, styles.plateCard, ...TILE)}
      onClick={() => props.onSelect?.()}
    >
      <span class={styles.words}>
        <ProviderText
          text={props.name}
          as="span"
          class={cx(styles.title, UTILITY_CLASSES.truncate)}
        />
        <AccountLine account={props.account} />
      </span>
      <span class={styles.artBox}>
        <Plate name={props.name} logo={props.logo} />
        <From from={props.from} />
      </span>
    </button>
  );
}

/** A channel tile's skeleton. */
export function ChannelTileSkeleton() {
  return (
    <span class={styles.skeleton} aria-hidden="true">
      <Skeleton class={styles.wideSkeleton} />
      <Skeleton shape="text" short class={styles.textSkeleton} />
    </span>
  );
}

export interface SectionTileProps extends FocusableProps {
  readonly icon: IconName;
  /** "Live TV", "Movies": interface words, never truncated. */
  readonly label: string;
  readonly onSelect: () => void;
}

/** A Home browse tile: a 40 TV px icon and a label; focused, the linen fill (05 §3.3, §8.1). */
export function SectionTile(props: SectionTileProps) {
  const ref = useControl(props.id, props.focus);
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        styles.section,
        FOCUS_RING_CLASSES.ring,
        FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      onClick={() => props.onSelect()}
    >
      <Icon name={props.icon} size="feature" />
      <span class={styles.sectionLabel}>{props.label}</span>
    </button>
  );
}
