// An episode of the page (UI-16 b; US-33 AC2, US-31 AC2; 05 §4.9): its picture, with the tick of one
// watched or the thread of one begun on it, then its number and title, one line with its length or the hour
// it ends and its badge, and two lines of plot. On the TV an episode is a card (`EpisodeCard`).
import {
  PlayabilityBadge,
  WatchedBadge,
  type PlayabilityBadgeProps,
} from '../../components/badges.tsx';
import { Slot } from '../../components/artwork.tsx';
import { cx, type ControlBinding } from '../../components/control.ts';
import { usePicture } from '../../components/picture.tsx';
import { Skeleton } from '../../components/spinner.tsx';
import { Thread } from '../../components/thread.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import styles from './page-series.module.css';

export interface EpisodeRowProps {
  readonly control: ControlBinding;
  /** "E4". */
  readonly code: string;
  /** The provider's; none: `code` is the episode's whole name, "Episode 4". */
  readonly title?: string | undefined;
  /** "44 min", or "ends at 21:32" for one begun. */
  readonly line?: string | undefined;
  readonly plot?: string | undefined;
  /** The still, else the series' backdrop; none, or it failed: the ornament of `seed`. */
  readonly art?: string | undefined;
  readonly seed: string;
  readonly watched: boolean;
  /** From 0 to 1, for one begun. */
  readonly progress?: number | undefined;
  readonly badge?: PlayabilityBadgeProps | null;
  readonly onSelect: () => void;
}

export function EpisodeRow(props: EpisodeRowProps) {
  const { t } = useTranslator();
  const { title, line, plot, progress, badge } = props;
  const picture = usePicture(props.art, 'still');
  return (
    <button
      {...props.control}
      type="button"
      class={cx(styles.episode, FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control)}
      onClick={() => props.onSelect()}
    >
      <span class={styles.words}>
        <span class={cx(styles.name, UTILITY_CLASSES.truncate)}>
          {props.code}
          {title !== undefined && (
            <>
              {' '}
              <bdi dir="auto">{title}</bdi>
            </>
          )}
        </span>
        {progress !== undefined && (
          <span class={UTILITY_CLASSES.visuallyHidden}>{t('components.inprogress')}</span>
        )}
        {(line !== undefined || badge != null) && (
          <span class={styles.line}>
            {line !== undefined && <span>{line}</span>}
            {badge != null && <PlayabilityBadge {...badge} />}
          </span>
        )}
        {plot !== undefined && <ProviderText text={plot} as="span" class={styles.plot} />}
      </span>
      <span class={styles.still}>
        <Slot name={props.seed} shape="wide" width={300} height={169} picture={picture}>
          {progress !== undefined && (
            <span class={styles.thread}>
              <Thread at={progress} size="small" />
            </span>
          )}
        </Slot>
        {props.watched && <WatchedBadge class={styles.tick} />}
      </span>
    </button>
  );
}

/** Its place while the episodes load. */
export function EpisodeWaits() {
  return (
    <span class={styles.episode} aria-hidden="true">
      <span class={styles.words}>
        <Skeleton shape="text" />
        <Skeleton shape="text" short />
      </span>
      <Skeleton class={styles.still} />
    </span>
  );
}
