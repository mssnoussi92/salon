// SeekBar (UI-02b; 05 §4.11.1, §7.3, §7.7, §8.1, §8.2 PlayerControls). The look and the slider's
// semantics; seeking itself (Left and Right as physical keys, the debounced commit) is the player's,
// through `focus.onAction` (05 §6.2, §7.7). Time runs left to right in both writing directions, so
// the bar never mirrors. Focused: the thumb grows and the time shows above it.
// US-42 adds the buffered range and the pointer: a finger, the mouse or the LG pointer on the track
// reports the time under it, while it moves and when it lifts.
import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { FOCUS_RING_CLASSES } from '../styles/index.ts';
import { cx, useControl, type FocusableProps } from './control.ts';
import styles from './seek-bar.module.css';
import { Spinner } from './spinner.tsx';

export interface SeekBarProps extends FocusableProps {
  /** The slider's accessible name, from the player's catalogue. */
  readonly label: string;
  /** Seconds from the start, and the length in seconds. */
  readonly position: number;
  readonly duration: number;
  /** "42 minutes 10 seconds of 1 hour 52 minutes" (05 §7.3). */
  readonly valueText: string;
  /** "42:10", shown above the thumb while focused or held; none where the time reached stands beside the bar. */
  readonly timeLabel?: string;
  /** A finger or the mouse holds the thumb: it grows, and the time stands clear of the finger. */
  readonly held?: boolean;
  /** The stream is buffering: the marker by the time (05 §8.1 Loading). */
  readonly buffering?: boolean;
  /** Seconds the player holds from the start: drawn under the played part (US-42). */
  readonly buffered?: number;
  /**
   * The pointer on the track (US-42 AC3: touch drags the bar): `move` while it is down, `end` when it
   * lifts; `sec` is the time under it. `cancel`, whose `sec` says nothing: the pointer was taken away, or
   * there is no time under it any more. Without `onScrub` the bar takes no pointer.
   */
  readonly onScrub?: (sec: number, phase: 'move' | 'end' | 'cancel') => void;
  /** How near the window's left or right side a finger is the system's (Android's Back), not the bar's: px. */
  readonly edge?: number;
}

/** `value / duration`, kept between 0 and 1. */
const partOf = (value: number, duration: number): number =>
  duration > 0 ? Math.min(1, Math.max(0, value / duration)) : 0;

type PointerHandler = JSX.PointerEventHandler<HTMLDivElement>;

/** The pointer handlers that turn a press and a drag on the track into times. */
function useScrub(props: SeekBarProps) {
  const track = useRef<HTMLSpanElement>(null);
  const down = useRef<number | null>(null);
  const { onScrub, duration } = props;
  const latest = useRef(onScrub);
  latest.current = onScrub;
  /** The bar goes with a finger on it (the line broke): that finger is still its own, and holds nothing now. */
  useEffect(
    () => () => {
      if (down.current === null) return;
      down.current = null;
      latest.current?.(0, 'cancel');
    },
    [],
  );
  /** The time under the pointer; null on a track without a width, or for a film without a length. */
  const timeAt = (clientX: number): number | null => {
    const box = track.current?.getBoundingClientRect();
    if (box === undefined || box.width <= 0 || duration <= 0) return null;
    // The track is left to right in both writing directions (see the header).
    return partOf(clientX - box.left, box.width) * duration;
  };
  if (onScrub === undefined) return { track, handlers: {} };
  const start: PointerHandler = (event) => {
    if (event.button !== 0) return;
    if (!event.isPrimary && (down.current !== null || props.held === true)) {
      // A second finger moves nothing (05 §5.8): on the bar it ends the drag there, and a drag beside it goes on.
      if (down.current !== null) onScrub(0, 'cancel');
      down.current = null;
      return;
    }
    const aside = Math.min(event.clientX, window.innerWidth - event.clientX);
    if (event.pointerType === 'touch' && aside < (props.edge ?? 0)) return;
    const sec = timeAt(event.clientX);
    if (sec === null) return;
    down.current = event.pointerId;
    // Later moves come here even off the bar (Chromium 79 and iOS 13 have pointer capture).
    event.currentTarget.setPointerCapture(event.pointerId);
    onScrub(sec, 'move');
  };
  const move: PointerHandler = (event) => {
    if (down.current !== event.pointerId) return;
    const sec = timeAt(event.clientX);
    if (sec !== null) onScrub(sec, 'move');
  };
  const end: PointerHandler = (event) => {
    if (down.current !== event.pointerId) return;
    down.current = null;
    const sec = event.type === 'pointerup' ? timeAt(event.clientX) : null;
    if (sec === null) onScrub(0, 'cancel');
    else onScrub(sec, 'end');
  };
  return {
    track,
    handlers: {
      onPointerDown: start,
      onPointerMove: move,
      onPointerUp: end,
      // Taken away is not lifted: Android takes the finger of its Back gesture so.
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
  };
}

/** The player's seek bar; a live stream has none. */
export function SeekBar(props: SeekBarProps) {
  const { duration, position } = props;
  const ref = useControl(props.id, props.focus);
  const { track, handlers } = useScrub(props);
  const part = partOf(position, duration);
  const buffered = props.buffered === undefined ? 0 : partOf(props.buffered, duration);
  const buffering = props.buffering === true;
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      class={cx(
        styles.seek,
        props.onScrub !== undefined && styles.scrub,
        props.held === true && styles.held,
        FOCUS_RING_CLASSES.ring,
      )}
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={Math.round(Math.max(0, duration))}
      aria-valuenow={Math.round(part * Math.max(0, duration))}
      aria-valuetext={props.valueText}
      aria-busy={buffering ? 'true' : undefined}
      {...handlers}
    >
      <span ref={track} class={styles.track} dir="ltr">
        {buffered > 0 && (
          <span class={styles.buffered} style={{ transform: `scaleX(${buffered})` }} />
        )}
        <span class={styles.fill} style={{ transform: `scaleX(${part})` }} />
        <span class={styles.thumbLane} style={{ transform: `translateX(${part * 100}%)` }}>
          {props.timeLabel !== undefined && (
            <span
              class={styles.time}
              // Held near an end of the track, it stays over the track, whatever the screen's margin.
              style={props.held === true ? { transform: `translateX(${part * -100}%)` } : undefined}
              aria-hidden="true"
            >
              {props.timeLabel}
            </span>
          )}
          <span class={styles.thumb} />
        </span>
      </span>
      {buffering && <Spinner size="inline" delayed={false} class={styles.buffering} />}
    </div>
  );
}
