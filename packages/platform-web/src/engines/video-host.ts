// The web VideoHost (core/ports/player.ts; 03 §3.4.5; D8): the one reused `<video>` every engine
// renders into, opaque to the core. The composition root makes it once from its element and gives
// it to the PlaybackController (`deps.host`), which hands it to each engine factory's `create()`.
// No second `<video>` ever exists (AGENTS.md rule 4).
import type { VideoHost } from '@salon/core/ports';

const elementOf = new WeakMap<VideoHost, HTMLVideoElement>();
const hostOf = new WeakMap<HTMLVideoElement, VideoHost>();

/**
 * The VideoHost of `video`; the same one on every call for the same element. The element should
 * carry `playsinline` (the iPhone plays inline, PLT-02) and no `crossorigin` (the provider's stream
 * chain has no CORS, 04 §4.1).
 */
export function createVideoHost(video: HTMLVideoElement): VideoHost {
  const known = hostOf.get(video);
  if (known !== undefined) return known;
  // VideoHost is a type-only brand (CORE-01): the core never looks inside, and the engines find
  // the element through this module's map, so an empty frozen object is the whole host.
  const host = Object.freeze({}) as VideoHost;
  elementOf.set(host, video);
  hostOf.set(video, host);
  return host;
}

/** The element behind a host made by `createVideoHost`; a TypeError for any other value. */
export function videoOf(host: VideoHost): HTMLVideoElement {
  const video = elementOf.get(host);
  if (video === undefined) throw new TypeError('not a web VideoHost');
  return video;
}
