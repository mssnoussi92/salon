// The keys that the player's tables share (UI-18; 05 §2.16, §4.11.4): a pill of the key's matter with its
// icon and its word, or a round one, for a channel (./live-table.tsx), for a film (./film-table.tsx) and for
// what to do when nothing plays (./halt.tsx).
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { useFocusItem } from '../../shell/focus/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import type { FullscreenControl, MoreMenuControl } from './controls.tsx';
import styles from './table.module.css';

const { truncate } = UTILITY_CLASSES;
const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

export interface KeyProps {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
  /** The word on the key; without it, a round key. */
  readonly word?: string;
  /** What it is set to, after its word: "Audio French". */
  readonly value?: string;
  /** An offer (05 §4.11.7): its word may take two lines, or one with its note under it. */
  readonly offer?: boolean;
  /** Under its word, smaller: why an offer isn't sure. */
  readonly note?: string | undefined;
  /** The icon after the word: what goes on, as Next film. */
  readonly ahead?: boolean;
  /** The thing to do, in the lamp's colours (05 §2.16). */
  readonly main?: boolean;
  readonly order?: number;
  readonly class?: string | undefined;
  /** It opens a sheet; whether that one is open. */
  readonly sheet?: { readonly expanded?: boolean };
  readonly onPress: () => void;
}

/** A key of the table: its icon, and its word where there is room for one. */
export function Key(props: KeyProps) {
  const { icon, label, word, value, note, order, sheet } = props;
  const ref = useFocusItem(props.id, order === undefined ? {} : { order });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        styles.key,
        word === undefined && styles.round,
        props.ahead === true && styles.ahead,
        props.offer === true && styles.offer,
        note !== undefined && styles.hasNote,
        props.main === true && styles.main,
        props.class,
        ...CONTROL,
      )}
      aria-label={label}
      aria-haspopup={sheet === undefined ? undefined : 'dialog'}
      aria-expanded={sheet?.expanded === undefined ? undefined : sheet.expanded ? 'true' : 'false'}
      onClick={props.onPress}
    >
      <Icon name={icon} />
      {word !== undefined && note === undefined && (
        <span class={cx(styles.word, props.offer === true ? styles.wraps : truncate)}>{word}</span>
      )}
      {note !== undefined && (
        <span class={cx(styles.word, styles.noted)}>
          <span class={truncate}>{word}</span>
          <span class={cx(styles.note, truncate)}>{note}</span>
        </span>
      )}
      {value !== undefined && (
        <span class={styles.value}>
          <bdi class={truncate} dir="auto">
            {value}
          </bdi>
        </span>
      )}
    </button>
  );
}

/** Full screen (05 §4.11.4), where the browser has it: not the iPhone. */
export function FullKey(props: {
  readonly fullscreen: FullscreenControl;
  readonly words: boolean;
  readonly order?: number;
}) {
  const { fullscreen, words, order = 4 } = props;
  const { t } = useTranslator();
  return (
    <Key
      id="fullscreen"
      icon={fullscreen.on ? 'fullscreen-exit' : 'fullscreen'}
      label={t(fullscreen.on ? 'player.fullscreen.exit' : 'player.fullscreen')}
      {...(words ? { word: t('player.fullscreen') } : {})}
      order={order}
      onPress={() => fullscreen.toggle()}
    />
  );
}

/** ⋯ More as a key of the table: round on the laptop, with its word on the TV. */
export function MoreKey(props: {
  readonly more: MoreMenuControl;
  readonly order: number;
  readonly words?: boolean;
}) {
  const { t } = useTranslator();
  const { more, order, words = false } = props;
  return (
    <Key
      id="more"
      icon="more"
      label={t('player.more')}
      {...(words ? { word: t('player.table.more') } : {})}
      order={order}
      sheet={{ expanded: more.expanded }}
      onPress={() => more.open()}
    />
  );
}
