// The hls.js error mapping on its own (hlsjs-errors.ts); hlsjs-engine.test.ts shows hls.js producing
// the network ones against the mock provider, and a fatal media error recovered once.
import { ErrorDetails, ErrorTypes } from 'hls.js';
import { describe, expect, it } from 'vitest';
import { hlsFailure, type HlsErrorLike } from './hlsjs-errors.ts';

const ONLINE = { online: true, recovered: false };

const fatal = (type: ErrorTypes, details: ErrorDetails, code?: number): HlsErrorLike => ({
  type,
  details,
  fatal: true,
  ...(code === undefined ? {} : { response: { code } }),
});

describe('hlsFailure', () => {
  it('reports nothing for an error hls.js handles itself', () => {
    const error = { ...fatal(ErrorTypes.NETWORK_ERROR, ErrorDetails.FRAG_LOAD_ERROR, 503) };
    expect(hlsFailure({ ...error, fatal: false }, ONLINE)).toBeNull();
    expect(
      hlsFailure(
        { ...fatal(ErrorTypes.MEDIA_ERROR, ErrorDetails.BUFFER_STALLED_ERROR), fatal: false },
        ONLINE,
      ),
    ).toBeNull();
  });

  it('keeps the HTTP status of a 4xx or 5xx: the classifier reads it (03 §6.3)', () => {
    for (const status of [401, 403, 404, 410, 500, 503]) {
      expect(
        hlsFailure(
          fatal(ErrorTypes.NETWORK_ERROR, ErrorDetails.MANIFEST_LOAD_ERROR, status),
          ONLINE,
        ),
      ).toEqual({ kind: 'http', httpStatus: status });
    }
    expect(
      hlsFailure(fatal(ErrorTypes.NETWORK_ERROR, ErrorDetails.FRAG_LOAD_ERROR, 404), ONLINE),
    ).toEqual({ kind: 'http', httpStatus: 404 });
    expect(
      hlsFailure(fatal(ErrorTypes.NETWORK_ERROR, ErrorDetails.LEVEL_LOAD_ERROR, 403), ONLINE),
    ).toEqual({ kind: 'http', httpStatus: 403 });
  });

  it('a timeout is timeout, whatever was loading', () => {
    for (const details of [
      ErrorDetails.MANIFEST_LOAD_TIMEOUT,
      ErrorDetails.LEVEL_LOAD_TIMEOUT,
      ErrorDetails.AUDIO_TRACK_LOAD_TIMEOUT,
      ErrorDetails.SUBTITLE_TRACK_LOAD_TIMEOUT,
      ErrorDetails.FRAG_LOAD_TIMEOUT,
      ErrorDetails.KEY_LOAD_TIMEOUT,
    ]) {
      expect(hlsFailure(fatal(ErrorTypes.NETWORK_ERROR, details), ONLINE)).toEqual({
        kind: 'timeout',
      });
    }
  });

  it('an unreadable manifest answer while online is cors; offline, or past the manifest, network', () => {
    const unreadable = fatal(ErrorTypes.NETWORK_ERROR, ErrorDetails.MANIFEST_LOAD_ERROR, 0);
    expect(hlsFailure(unreadable, ONLINE)).toEqual({ kind: 'cors' });
    expect(
      hlsFailure(fatal(ErrorTypes.NETWORK_ERROR, ErrorDetails.MANIFEST_LOAD_ERROR), ONLINE),
    ).toEqual({ kind: 'cors' });
    expect(hlsFailure(unreadable, { online: false, recovered: false })).toEqual({
      kind: 'network',
    });
    expect(
      hlsFailure(fatal(ErrorTypes.NETWORK_ERROR, ErrorDetails.FRAG_LOAD_ERROR, 0), ONLINE),
    ).toEqual({ kind: 'network' });
  });

  it('a playlist that does not parse is network', () => {
    expect(
      hlsFailure(fatal(ErrorTypes.NETWORK_ERROR, ErrorDetails.MANIFEST_PARSING_ERROR, 200), ONLINE),
    ).toEqual({ kind: 'network' });
  });

  it('a codec the browser can’t play is format: no recovery', () => {
    for (const details of [
      ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR,
      ErrorDetails.BUFFER_ADD_CODEC_ERROR,
      ErrorDetails.BUFFER_INCOMPATIBLE_CODECS_ERROR,
    ]) {
      expect(hlsFailure(fatal(ErrorTypes.MEDIA_ERROR, details), ONLINE)).toEqual({
        kind: 'format',
      });
    }
  });

  it('any other fatal media error recovers once, then is decode', () => {
    const error = fatal(ErrorTypes.MEDIA_ERROR, ErrorDetails.BUFFER_APPEND_ERROR);
    expect(hlsFailure(error, ONLINE)).toBe('recover');
    expect(hlsFailure(error, { online: true, recovered: true })).toEqual({ kind: 'decode' });
  });

  it('DRM is format, a transmux failure decode, anything else network', () => {
    expect(
      hlsFailure(fatal(ErrorTypes.KEY_SYSTEM_ERROR, ErrorDetails.KEY_SYSTEM_NO_KEYS), ONLINE),
    ).toEqual({ kind: 'format' });
    expect(
      hlsFailure(fatal(ErrorTypes.MUX_ERROR, ErrorDetails.FRAG_PARSING_ERROR), ONLINE),
    ).toEqual({ kind: 'decode' });
    expect(
      hlsFailure(fatal(ErrorTypes.OTHER_ERROR, ErrorDetails.INTERNAL_EXCEPTION), ONLINE),
    ).toEqual({ kind: 'network' });
  });
});
