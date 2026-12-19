// The html5 engine's tracks (US-44 AC1–AC3; ADR-0005 §7, ADR-0019 §6; 04 §4.1): what a `<video>`
// exposes of its source's audio and text tracks, and how one is picked. Never a reload: switching
// an audio track or showing subtitles keeps the same stream (the contract test counts requests).
// - Text: `textTracks`, everywhere; only `subtitles` and `captions` are offered.
// - Audio: `audioTracks`, on Safari (and the LG, UNVERIFIED, GA-10). Chrome ships it behind the
//   `AudioVideoTracks` Blink feature, so a default Chrome lists no audio track; the contract tests
//   turn the feature on to read the synthetic media's two renditions.
// What an engine reports as the selected track is GA-10 (UNVERIFIED): here `isDefault` is the track
// the element plays now (the enabled audio track, the showing text track).
import type { EngineTracks, Track } from '@salon/core/ports';

/** An `AudioTrack`; lib.dom leaves it out (Safari only, and Chrome behind a flag). */
export interface AudioTrackLike {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly language: string;
  enabled: boolean;
}

/** An `AudioTrackList`: indexed, with `addtrack`, `removetrack` and `change` events. */
export interface AudioTrackListLike extends EventTarget {
  readonly length: number;
  readonly [index: number]: AudioTrackLike;
}

/** The `TextTrack` fields read and written here. */
export interface TextTrackLike {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly language: string;
  mode: TextTrackMode;
}

interface TextTrackListLike {
  readonly length: number;
  readonly [index: number]: TextTrackLike;
}

/** Where tracks are read from: a `<video>` (through `audioTracksOf`) or a stand-in in tests. */
export interface TrackLists {
  readonly audio: AudioTrackListLike | undefined;
  readonly text: TextTrackListLike;
  /**
   * The outside subtitles' track (PLY-07a; `OutsideTrack`), not the source's: never offered, never
   * counted in the place-based ids, its mode left to the controller. A `<track>` element's text
   * track comes first in `textTracks`, so counting it would move every in-band track's id.
   */
  readonly outside?: TextTrackLike | null;
}

const SUBTITLE_KINDS = new Set(['subtitles', 'captions']);

export const NO_TRACKS: EngineTracks = { audio: [], text: [] };

/** The element's `audioTracks`, where the browser has it. */
export function audioTracksOf(video: HTMLMediaElement): AudioTrackListLike | undefined {
  const list: unknown = Reflect.get(video, 'audioTracks');
  if (typeof list !== 'object' || list === null) return undefined;
  if (typeof Reflect.get(list, 'length') !== 'number') return undefined;
  // Checked just above: an object with a numeric length, as the AudioTrackList interface has.
  return list as AudioTrackListLike;
}

export function listsOf(video: HTMLMediaElement): TrackLists {
  return { audio: audioTracksOf(video), text: video.textTracks };
}

function* items<T>(list: { readonly length: number; readonly [index: number]: T }): Generator<T> {
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (item !== undefined) yield item;
  }
}

/** The source's text tracks: the list without the outside subtitles' track. */
function* sourceText(lists: TrackLists): Generator<TextTrackLike> {
  for (const t of items(lists.text)) if (t !== lists.outside) yield t;
}

/** A stable id: the track's own, else its place in its list (an element may report ''). */
const idOf = (kind: 'audio' | 'text', id: string, index: number): string =>
  id !== '' ? id : `${kind}-${String(index)}`;

function trackOf(
  kind: 'audio' | 'text',
  id: string,
  t: { readonly label: string; readonly language: string },
  isDefault: boolean,
): Track {
  return {
    id,
    kind,
    ...(t.language === '' ? {} : { lang: t.language }),
    ...(t.label === '' ? {} : { label: t.label }),
    isDefault,
  };
}

/** Every text track the element has now: the ones `readTracks` must not offer for a new source. */
export function textTracksNow(lists: TrackLists): ReadonlySet<TextTrackLike> {
  return new Set(items(lists.text));
}

/**
 * The source's tracks. `foreign`: text tracks that were on the element before the source was
 * attached. A text track can't be removed from an element once `addTextTrack` made it (hls.js does,
 * on the same `<video>`, PLY-01d), so they are left out rather than offered for this source.
 */
export function readTracks(
  lists: TrackLists,
  foreign: ReadonlySet<TextTrackLike> = new Set(),
): EngineTracks {
  const audio: Track[] = [];
  let index = 0;
  if (lists.audio !== undefined) {
    for (const t of items(lists.audio)) {
      audio.push(trackOf('audio', idOf('audio', t.id, index), t, t.enabled));
      index += 1;
    }
  }
  const text: Track[] = [];
  index = 0;
  for (const t of sourceText(lists)) {
    if (SUBTITLE_KINDS.has(t.kind) && !foreign.has(t)) {
      text.push(trackOf('text', idOf('text', t.id, index), t, t.mode === 'showing'));
    }
    index += 1;
  }
  return { audio, text };
}

/** Plays the audio track `id` and no other; an unknown id changes nothing. */
export function selectAudioTrack(lists: TrackLists, id: string): void {
  const list = lists.audio;
  if (list === undefined) return;
  const all = [...items(list)];
  const chosen = all.find((t, i) => idOf('audio', t.id, i) === id);
  if (chosen === undefined) return;
  // The new track first, so the element never has no audio track enabled.
  chosen.enabled = true;
  for (const t of all) {
    if (t !== chosen && t.enabled) t.enabled = false;
  }
}

/** Shows the subtitle track `id` and hides the source's others; null hides them all. */
export function selectTextTrack(lists: TrackLists, id: string | null): void {
  const all = [...sourceText(lists)];
  if (
    id !== null &&
    !all.some((t, i) => SUBTITLE_KINDS.has(t.kind) && idOf('text', t.id, i) === id)
  ) {
    return;
  }
  all.forEach((t, i) => {
    if (!SUBTITLE_KINDS.has(t.kind)) return;
    const mode: TextTrackMode = idOf('text', t.id, i) === id ? 'showing' : 'disabled';
    if (t.mode !== mode) t.mode = mode;
  });
}
