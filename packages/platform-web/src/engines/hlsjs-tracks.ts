// The hlsjs engine's tracks (US-44 AC1–AC3; ADR-0005 §7, ADR-0019 §6; 04 §4.1): hls.js's audio
// renditions (`audioTracks`, the ones of the playing variant's group) and subtitle tracks
// (`subtitleTracks`), with the language and name the playlist gives them. A switch is hls.js's own
// (`audioTrack`, `subtitleTrack`): the same stream and token, never a reload (the contract test
// counts the 302s). `isDefault` is the track playing or showing now, as for the html5 engine
// (GA-10). Ids are the track's place in its list (`audio-0`, `text-1`), as hls.js numbers them.
import type { EngineTracks, Track } from '@salon/core/ports';

/** An hls.js `MediaPlaylist`: the fields read here. */
interface HlsTrackLike {
  readonly name: string;
  readonly lang?: string | undefined;
}

/** The track state of an `Hls` instance (or a stand-in in tests). */
export interface HlsTrackState {
  readonly audioTracks: readonly HlsTrackLike[];
  audioTrack: number;
  readonly subtitleTracks: readonly HlsTrackLike[];
  /** -1: subtitles off. */
  subtitleTrack: number;
  subtitleDisplay: boolean;
}

function trackOf(kind: 'audio' | 'text', index: number, t: HlsTrackLike, on: boolean): Track {
  return {
    id: `${kind}-${String(index)}`,
    kind,
    ...(t.lang === undefined || t.lang === '' ? {} : { lang: t.lang }),
    ...(t.name === '' ? {} : { label: t.name }),
    isDefault: on,
  };
}

const ID_PATTERN = { audio: /^audio-(\d+)$/, text: /^text-(\d+)$/ } as const;

/** The index an id made by `trackOf` names in a list of `count`, or -1. */
function indexOf(kind: 'audio' | 'text', id: string, count: number): number {
  const match = ID_PATTERN[kind].exec(id);
  const index = match === null ? -1 : Number(match[1]);
  return index < count ? index : -1;
}

export function readHlsTracks(hls: HlsTrackState): EngineTracks {
  return {
    audio: hls.audioTracks.map((t, i) => trackOf('audio', i, t, i === hls.audioTrack)),
    text: hls.subtitleTracks.map((t, i) =>
      trackOf('text', i, t, hls.subtitleDisplay && i === hls.subtitleTrack),
    ),
  };
}

/** Plays the audio rendition `id`; an unknown id changes nothing. */
export function selectHlsAudio(hls: HlsTrackState, id: string): void {
  const index = indexOf('audio', id, hls.audioTracks.length);
  if (index !== -1 && index !== hls.audioTrack) hls.audioTrack = index;
}

/** Shows the subtitle track `id`; null turns subtitles off; an unknown id changes nothing. */
export function selectHlsText(hls: HlsTrackState, id: string | null): void {
  if (id === null) {
    if (hls.subtitleTrack !== -1) hls.subtitleTrack = -1;
    return;
  }
  const index = indexOf('text', id, hls.subtitleTracks.length);
  if (index === -1) return;
  hls.subtitleDisplay = true;
  if (index !== hls.subtitleTrack) hls.subtitleTrack = index;
}
