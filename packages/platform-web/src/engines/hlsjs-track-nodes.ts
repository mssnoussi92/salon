// The hlsjs engine's subtitle `<track>` nodes (BUG-CSP-VTT-1; 03 §7.3; AGENTS.md rule 11). hls.js
// 1.7 shows a subtitle track through a `<track>` of its own on the `<video>`, whose `src` is
// `data:,WEBVTT`: an empty WebVTT file, so Chrome counts the track loaded and Safari keeps the cues
// hls.js adds. The app's `media-src 'self' http: https: blob:` refuses `data:`: the moment a
// subtitle track turns on (hidden or showing), the browser reports a CSP violation.
//
// hls.js makes a node only for a track that has none (`MediaPlaylist.trackNode`, a typed public
// field). So the engine gives each track one first: the same element, with a `blob:` URL of the
// same empty file, which `media-src` keeps (as for subtitles from a file, outside-track.ts). hls.js
// then uses it as its own: it sets its modes, adds the cues, flushes them with the back buffer and
// removes the node when it lets the element go (a release, a media recovery).
//
// When: hls.js makes the nodes of the variant's subtitle group right after SUBTITLE_TRACKS_UPDATED,
// and again on MEDIA_ATTACHED after a media recovery took them away. The engine's listeners run in
// the same turn as hls.js's own, after them: on SUBTITLE_TRACKS_UPDATED and on MEDIA_ATTACHING
// (just before MEDIA_ATTACHED), the engine calls `giveTrackNodes`. hlsjs-engine.test.ts proves it
// under the app's policy, so an hls.js update that changes this order fails there.
//
// ID3, emsg and date-range metadata cues and CEA-608/708 captions would each get a `data:` node too;
// the engine turns them off in hls.js's settings, as Salon reads none of them (hlsjs-engine.ts).
import type { MediaPlaylist } from 'hls.js';

/** The empty WebVTT file hls.js gives its nodes, as a `blob:` URL; made once for the page. */
let emptyVtt: string | null = null;

function emptyVttUrl(): string {
  // A few bytes for the page's life, never revoked: a node still loading would fail with it.
  if (emptyVtt === null) {
    emptyVtt = URL.createObjectURL(new Blob(['WEBVTT\n'], { type: 'text/vtt' }));
  }
  return emptyVtt;
}

/**
 * hls.js's kind for a subtitle track: captions when its CHARACTERISTICS say it transcribes the
 * dialogue and describes the sounds, else subtitles. (hls.js also says `forced` for a forced track
 * on iOS, a Safari-only kind; the iPhone plays live natively, 03 §3.7.)
 */
function kindOf(track: MediaPlaylist): TextTrackKind {
  const traits = track.characteristics ?? '';
  return /transcribes-spoken-dialog/i.test(traits) && /describes-music-and-sound/i.test(traits)
    ? 'captions'
    : 'subtitles';
}

/**
 * Gives each of `tracks` that has no node one on `video`, as hls.js would make it (kind, label,
 * language, off), its `src` the empty WebVTT `blob:` URL. A track that has a node keeps it.
 */
export function giveTrackNodes(video: HTMLMediaElement, tracks: readonly MediaPlaylist[]): void {
  for (const track of tracks) {
    if (track.trackNode !== undefined) continue;
    const node = video.ownerDocument.createElement('track');
    node.kind = kindOf(track);
    node.label = track.name;
    if (track.lang !== undefined && track.lang !== '') node.srclang = track.lang;
    node.src = emptyVttUrl();
    // Off until hls.js turns it on: a node loads its `src` only when hidden or showing.
    node.track.mode = 'disabled';
    video.appendChild(node);
    track.trackNode = node;
  }
}
