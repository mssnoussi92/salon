// The passive line after an automatic choice (US-44a; PLY-06; 05 §4.11.1, §4.18, §8.2 StatusChip):
// when the track preferences turned subtitles on, or picked a sound other than the one the engine
// started with, the player says so for 4 s ("Subtitles: العربية · automatic"). It never takes the
// focus and never reloads anything. Each choice shows once per playback: a choice applied again
// when the track list changes (live HLS adds tracks late) stays quiet. The engine's own sound is
// the one the store had while it credited the engine: an engine's `isDefault` is the track playing
// now (GA-10), so it turns to the picked track once the switch is done. Framework-free: the player
// model owns it, its view reads `line`.
import {
  writable,
  type Clock,
  type PlaybackTrack,
  type PlaybackTracks,
  type ReadableStore,
  type Unsubscribe,
} from '@salon/core/ports';

/** 05 §4.18: "a passive line shows for 4 s". */
export const AUTO_LINE_MS = 4000;

/** What the line names: the kind, the track, and its menu's list (to name it as the menu does). */
export interface AutoChoice {
  readonly kind: 'audio' | 'text';
  readonly track: PlaybackTrack;
  readonly list: readonly PlaybackTrack[];
}

export interface AutoLine {
  readonly line: ReadableStore<AutoChoice | null>;
  dispose(): void;
}

/**
 * The choice worth a line now, if any: subtitles turned on, else a sound other than `engineAudio`,
 * the one the engine started with (unknown: no line, since nothing says the sound changed).
 */
function automaticOf(
  now: PlaybackTracks,
  engineAudio: string | null | undefined,
): AutoChoice | null {
  if (now.textBy === 'auto' && now.textId !== null) {
    const track = now.text.find((t) => t.id === now.textId);
    if (track !== undefined) return { kind: 'text', track, list: now.text };
  }
  if (now.audioBy === 'auto' && now.audioId !== null && engineAudio !== undefined) {
    const track = now.audio.find((t) => t.id === now.audioId);
    if (track !== undefined && track.id !== engineAudio) {
      return { kind: 'audio', track, list: now.audio };
    }
  }
  return null;
}

const keyOf = (choice: AutoChoice): string => `${choice.kind}:${choice.track.id}`;

export function watchAutoChoice(
  tracks: ReadableStore<PlaybackTracks>,
  clock: Pick<Clock, 'after'>,
): AutoLine {
  const line = writable<AutoChoice | null>(null);
  /** The choices shown during this playback, as `kind:id`. */
  let shown = new Set<string>();
  /** The sound the engine started this playback with; undefined until the engine reports one. */
  let engineAudio: string | null | undefined;
  let timer: Unsubscribe | undefined;
  const hide = (): void => {
    timer?.();
    timer = undefined;
    line.set(null);
  };
  const follow = (now: PlaybackTracks): void => {
    if (now.audio.length === 0 && now.text.length === 0) {
      // Nothing plays, or the next playback begins: its choices are new again.
      shown = new Set();
      engineAudio = undefined;
      hide();
      return;
    }
    if (now.audioBy === 'engine') engineAudio = now.audioId;
    const choice = automaticOf(now, engineAudio);
    const showing = line.get();
    // A pick of the user's (or a track gone) ends the line at once.
    if (showing !== null && (choice === null || keyOf(choice) !== keyOf(showing))) hide();
    if (choice === null) return;
    const key = keyOf(choice);
    if (shown.has(key)) return;
    shown.add(key);
    timer?.();
    line.set(choice);
    timer = clock.after(AUTO_LINE_MS, () => {
      timer = undefined;
      line.set(null);
    });
  };
  follow(tracks.get());
  const stop = tracks.subscribe(follow);
  return {
    line,
    dispose() {
      stop();
      hide();
    },
  };
}
