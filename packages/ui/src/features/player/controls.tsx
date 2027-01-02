// The keys that the player's tables share over the picture (US-42; 05 §4.11.1, §4.11.4): the round key,
// −10 s · play · +10 s, Play on a channel the platform paused, and what ⋯ More opens (./options-sheet.tsx). The
// table itself is ./table-controls.tsx, and its own keys ./table-keys.tsx.
import { writable, type PlaybackTracks, type ReadableStore } from '@salon/core/ports';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import { useFocusItem, type FocusItemProps } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import { hasMenu } from '../tracks/track-menu.tsx';
import { useFilmsBeside } from './film-steps.tsx';
import type { MoreMenu, MoreOptions } from './more.ts';
import { isPaused, type PlayerModel, type PlayerView } from './player-model.ts';
import styles from './player.module.css';
import { SKIP_SEC } from './seek.ts';
import type { Sheets } from './sheets.ts';

interface PlayerButtonProps {
  readonly id: string;
  readonly icon: IconName;
  /** Its accessible name: the button shows its icon only (05 §2.10). */
  readonly label: string;
  readonly onPress: () => void;
  /** The centre buttons on touch: 64 pt (05 §4.11.4). */
  readonly big?: boolean;
  readonly focus?: FocusItemProps;
  /** ⋯ More: whether its sheet is open. */
  readonly expanded?: boolean;
}

/** A round icon button over the video, at the player's icon size (05 §2.10: 40 TV px). */
export function PlayerButton(props: PlayerButtonProps) {
  const { id, icon, label, onPress, big = false, focus, expanded } = props;
  const ref = useFocusItem(id, focus);
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        styles.button,
        big && styles.big,
        FOCUS_RING_CLASSES.ring,
        FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      aria-label={label}
      aria-haspopup={expanded === undefined ? undefined : 'dialog'}
      aria-expanded={expanded === undefined ? undefined : expanded ? 'true' : 'false'}
      onClick={onPress}
    >
      <Icon name={icon} size="feature" />
    </button>
  );
}

/** The page in full screen (the player covers it), where the browser offers it (not the iPhone). */
export interface FullscreenControl {
  readonly enabled: boolean;
  readonly on: boolean;
  toggle(): void;
}

/** ⋯ More's side of its sheet: whether it is open, and what opens it. */
export interface MoreMenuControl {
  readonly expanded: boolean;
  open(): void;
}

/**
 * A channel that the platform paused: Play in the middle (no pause on live, 05 §4.11.3). It stays while
 * the channel reconnects, and goes once pressed.
 */
export function Resume({ model }: { readonly model: PlayerModel }) {
  const { t } = useTranslator();
  return (
    <div class={styles.centre}>
      <PlayerButton
        id="resume"
        icon="play"
        label={t('player.play')}
        onPress={() => model.play()}
        big
      />
    </div>
  );
}

/** The panel is longer than its room (a phone held sideways): a chevron says so, until its end. */
export function ScrollHint() {
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const hint = mark.current;
    const box = hint?.parentElement ?? null;
    if (hint === null || box === null) return undefined;
    const look = (): void => {
      const more = box.scrollHeight - box.clientHeight - box.scrollTop > 8;
      hint.toggleAttribute('data-more', more);
    };
    look();
    box.addEventListener('scroll', look, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(look) : null;
    for (const part of [box, ...box.children]) observer?.observe(part);
    return () => {
      box.removeEventListener('scroll', look);
      observer?.disconnect();
    };
  }, []);
  return (
    <span ref={mark} class={styles.scrollHint} aria-hidden="true">
      <Icon name="chevron-down" />
    </span>
  );
}

/**
 * −10 s, play or pause, +10 s (05 §4.11.1). While the film reconnects, play or pause alone, which
 * says how it will open (§5.8): it can't be sought then.
 */
export function Transport({
  model,
  view,
}: {
  readonly model: PlayerModel;
  readonly view: PlayerView;
}) {
  const { t } = useTranslator();
  const alone = view.s === 'recovering';
  const paused = isPaused(view);
  return (
    <>
      {!alone && (
        <PlayerButton
          id="back10"
          icon="skip-back-10"
          label={t('player.back10')}
          onPress={() => model.skip(-SKIP_SEC)}
          big
        />
      )}
      <PlayerButton
        id="toggle"
        icon={paused ? 'play' : 'pause'}
        label={t(paused ? 'player.play' : 'player.pause')}
        onPress={() => model.togglePause()}
        big
      />
      {!alone && (
        <PlayerButton
          id="forward10"
          icon="skip-forward-10"
          label={t('player.forward10')}
          onPress={() => model.skip(SKIP_SEC)}
          big
        />
      )}
    </>
  );
}

/** One saved account, or a screen with no item: no Sources. */
const NOT_SEVERAL: ReadableStore<boolean> = writable(false);

/** A channel has sound or subtitles to choose from (US-44 AC3). */
const hasLiveActions = (tracks: PlaybackTracks): boolean =>
  hasMenu(tracks, 'audio') || hasMenu(tracks, 'text');

/** ⋯ More, or Right on a channel (J6): the options sheet; null when it would hold nothing. */
export function useMore(
  model: PlayerModel,
  sheets: Sheets,
  options: MoreOptions,
): MoreMenuControl | null {
  const app = useApp();
  const kinds = useStore(model.external);
  const several = useStore(model.sources?.several ?? NOT_SEVERAL);
  const tracks = useStore(model.tracks);
  const [expanded, setExpanded] = useState(false);
  const after = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (expanded) return;
    const act = after.current;
    after.current = null;
    act?.();
  }, [expanded]);
  const { library } = app.services;
  // Previous film stands there on the TV (J7).
  const back = useFilmsBeside(model).previous !== null && model.uiMode === 'tv';
  const own =
    back ||
    options.details !== null ||
    (model.live
      ? model.guide?.stars === true || hasLiveActions(tracks)
      : model.playable && library !== undefined);
  if (kinds.length === 0 && !several && !own) return null;
  const menu: MoreMenu = {
    shown: setExpanded,
    chosen(act) {
      after.current = act;
    },
  };
  return {
    expanded,
    open: () => sheets.open((part) => part.openOptions(app, model, menu, options)),
  };
}

/**
 * The round ⋯. Last in its row for keys, as drawn: it is there from the start, but the track menus and
 * Next episode before it register later, once the engine reports tracks or the next episode is known;
 * the engine orders siblings by `order` (omitted: 0), then by registration.
 */
export function MoreKey(props: { readonly more: MoreMenuControl; readonly order: number }) {
  const { more, order } = props;
  const { t } = useTranslator();
  return (
    <PlayerButton
      id="more"
      icon="more"
      label={t('player.more')}
      onPress={() => more.open()}
      expanded={more.expanded}
      focus={{ order }}
    />
  );
}
