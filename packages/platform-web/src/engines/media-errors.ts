// What a `<video>` failure means for the PlaybackController (EngineError; 03 §6.3, DESIGN.md §6.3 of
// core/app/playback). Pure, so the mapping is tested on its own; the html5 engine feeds it.
//
// What the contract test showed in Chromium (PLY-01c): a stream that fails before its metadata
// (HTTP 401, 403, 404 or 503 at the 302, a refused second stream, a body that isn't media, a
// connection dropped before Chromium took a byte, a container the element can't play) is always
// MEDIA_ERR_SRC_NOT_SUPPORTED (4); a network failure after the metadata is code 2. Code 4 has an
// empty message for a cross-origin stream, which every provider stream is. The element never shows
// the HTTP status (03 §6.3: visible to hls.js only). So code 4 is `format` only when the element
// itself says it can't play the container (`canPlayType` answers ''); otherwise it is `network`,
// with `mediaErrorCode: 4` for the classifier (PLY-01b). Reporting `format` there would make the
// controller remember a format failure for the container (US-28 AC3) after a busy account. The
// container's MIME type is capability data (`mimeOf`, core/capabilities), which the RouteSelector
// asks the element about too (US-43).
import type { EngineError } from '@salon/core/ports';

/** `MediaError.code` values (HTML §4.8.11.1). */
export const MEDIA_ERR_ABORTED = 1;
export const MEDIA_ERR_NETWORK = 2;
export const MEDIA_ERR_DECODE = 3;
export const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;

/**
 * The EngineError for a `MediaError` code. `playable`: the element said it may play the
 * container (`canPlayType` not ''); only code 4 reads it.
 */
export function mediaFailure(code: number | undefined, playable: boolean): EngineError {
  switch (code) {
    case MEDIA_ERR_ABORTED:
      return { kind: 'aborted', mediaErrorCode: code };
    case MEDIA_ERR_NETWORK:
      return { kind: 'network', mediaErrorCode: code };
    case MEDIA_ERR_DECODE:
      return { kind: 'decode', mediaErrorCode: code };
    case MEDIA_ERR_SRC_NOT_SUPPORTED:
      return { kind: playable ? 'network' : 'format', mediaErrorCode: code };
    default:
      return { kind: 'network' };
  }
}

/** The DOMException name of a rejected `play()`, if it is one. */
function nameOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const name: unknown = Reflect.get(error, 'name');
  return typeof name === 'string' ? name : undefined;
}

/**
 * The EngineError for a rejected `HTMLMediaElement.play()`. `NotAllowedError`: autoplay refused
 * without a user gesture (`blocked`, US-20b). `AbortError`: a load or a pause interrupted it.
 * Anything else (`NotSupportedError` when the source failed): what the element's own error says,
 * `media`, else `network`.
 */
export function playFailure(error: unknown, media: EngineError | null): EngineError {
  const name = nameOf(error);
  if (name === 'NotAllowedError') return { kind: 'blocked' };
  if (name === 'AbortError') return { kind: 'aborted' };
  return media ?? { kind: 'network' };
}
