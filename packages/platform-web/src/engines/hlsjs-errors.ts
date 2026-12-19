// What an hls.js error means for the PlaybackController (EngineError; 03 §6.3, DESIGN.md §6.3 of
// core/app/playback). Pure, so the mapping is tested on its own; the hlsjs engine feeds it. Only
// the error's type, details, `fatal` flag and HTTP status are read: never its URL, context or
// message, which hold the stream URL and so the account (AGENTS.md rule 12).
//
// - Not fatal: hls.js retries or recovers by itself (its load policies retry a timeout or a 5xx,
//   never a 4xx or an unreadable answer), so nothing is reported.
// - Network: the HTTP status, which only hls.js can see (03 §6.3): `http` with `httpStatus` for a
//   4xx or 5xx, so a 404 at the 302 classifies as TITLE_REMOVED and a 5xx as PROVIDER_DOWN.
//   A timeout is `timeout`. A manifest answer hls.js can't read at all (status 0) while online is
//   `cors`: the stream chain sent no CORS header (G0-4), or dropped the connection, which hls.js
//   can't tell apart; the controller then tries the next in-app route without remembering a format
//   failure, and PLY-01b's account check tells an unreachable provider apart. Anything else (a
//   playlist that doesn't parse, a segment lost mid-stream, offline) is `network`, as a body that
//   isn't media is for the html5 engine.
// - Media: a codec the browser can't play is `format`. Any other fatal media error gets hls.js's
//   documented recovery, `recoverMediaError()`, once per stream; the next one is `decode`.
import type { EngineError } from '@salon/core/ports';
import type { ErrorDetails, ErrorTypes } from 'hls.js';

/** hls.js's error type and detail names, as strings (its enums are string enums). */
type HlsErrorType = `${ErrorTypes}`;
type HlsErrorDetail = `${ErrorDetails}`;

/** The fields of hls.js's `ErrorData` this mapping reads. */
export interface HlsErrorLike {
  readonly type: string;
  readonly details: string;
  readonly fatal: boolean;
  /** The failed request's answer, for a load error: its HTTP status (0 when unreadable). */
  readonly response?: { readonly code?: number | undefined } | undefined;
}

/** What the engine does about an hls.js error: report it, recover once, or nothing (null). */
export type HlsOutcome = EngineError | 'recover' | null;

const NETWORK_ERROR: HlsErrorType = 'networkError';
const MEDIA_ERROR: HlsErrorType = 'mediaError';
const KEY_SYSTEM_ERROR: HlsErrorType = 'keySystemError';
const MUX_ERROR: HlsErrorType = 'muxError';
const MANIFEST_LOAD_ERROR: HlsErrorDetail = 'manifestLoadError';

const TIMEOUTS: ReadonlySet<string> = new Set<HlsErrorDetail>([
  'manifestLoadTimeOut',
  'levelLoadTimeOut',
  'audioTrackLoadTimeOut',
  'subtitleTrackLoadTimeOut',
  'fragLoadTimeOut',
  'keyLoadTimeOut',
]);

/** No rendition has a codec this browser plays: recovering can't help. */
const CODECS: ReadonlySet<string> = new Set<HlsErrorDetail>([
  'manifestIncompatibleCodecsError',
  'bufferAddCodecError',
  'bufferIncompatibleCodecsError',
]);

function networkFailure(error: HlsErrorLike, online: boolean): EngineError {
  if (TIMEOUTS.has(error.details)) return { kind: 'timeout' };
  const status = error.response?.code ?? 0;
  if (status >= 400) return { kind: 'http', httpStatus: status };
  if (online && status === 0 && error.details === MANIFEST_LOAD_ERROR) return { kind: 'cors' };
  return { kind: 'network' };
}

/**
 * The outcome of an hls.js error. `online`: what the browser says (`navigator.onLine`);
 * `recovered`: this stream already used its one `recoverMediaError()`.
 */
export function hlsFailure(
  error: HlsErrorLike,
  state: { readonly online: boolean; readonly recovered: boolean },
): HlsOutcome {
  if (!error.fatal) return null;
  switch (error.type) {
    case NETWORK_ERROR:
      return networkFailure(error, state.online);
    case MEDIA_ERROR:
      if (CODECS.has(error.details)) return { kind: 'format' };
      return state.recovered ? { kind: 'decode' } : 'recover';
    // DRM this browser can't play.
    case KEY_SYSTEM_ERROR:
      return { kind: 'format' };
    case MUX_ERROR:
      return { kind: 'decode' };
    default:
      return { kind: 'network' };
  }
}
