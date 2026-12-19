// The `<video>` failure mapping on its own (media-errors.ts); html5-engine.test.ts shows the real
// element producing each code against the mock provider.
import { describe, expect, it } from 'vitest';
import {
  MEDIA_ERR_ABORTED,
  MEDIA_ERR_DECODE,
  MEDIA_ERR_NETWORK,
  MEDIA_ERR_SRC_NOT_SUPPORTED,
  mediaFailure,
  playFailure,
} from './media-errors.ts';

describe('mediaFailure', () => {
  it('maps the MediaError codes, keeping the code', () => {
    expect(mediaFailure(MEDIA_ERR_ABORTED, true)).toEqual({ kind: 'aborted', mediaErrorCode: 1 });
    expect(mediaFailure(MEDIA_ERR_NETWORK, true)).toEqual({ kind: 'network', mediaErrorCode: 2 });
    expect(mediaFailure(MEDIA_ERR_DECODE, true)).toEqual({ kind: 'decode', mediaErrorCode: 3 });
  });

  it('code 4 is format only when the element says it can’t play the container', () => {
    expect(mediaFailure(MEDIA_ERR_SRC_NOT_SUPPORTED, false)).toEqual({
      kind: 'format',
      mediaErrorCode: 4,
    });
    expect(mediaFailure(MEDIA_ERR_SRC_NOT_SUPPORTED, true)).toEqual({
      kind: 'network',
      mediaErrorCode: 4,
    });
  });

  it('no code, or one HTML doesn’t define, is network', () => {
    expect(mediaFailure(undefined, false)).toEqual({ kind: 'network' });
    expect(mediaFailure(9, false)).toEqual({ kind: 'network' });
  });
});

describe('playFailure', () => {
  const media = { kind: 'network', mediaErrorCode: 4 } as const;

  it('NotAllowedError is blocked and AbortError aborted, whatever the element says', () => {
    expect(playFailure(new DOMException('no gesture', 'NotAllowedError'), media)).toEqual({
      kind: 'blocked',
    });
    expect(playFailure(new DOMException('interrupted', 'AbortError'), media)).toEqual({
      kind: 'aborted',
    });
  });

  it('anything else is the element’s own error, else network', () => {
    expect(playFailure(new DOMException('no source', 'NotSupportedError'), media)).toBe(media);
    expect(playFailure(new DOMException('no source', 'NotSupportedError'), null)).toEqual({
      kind: 'network',
    });
    expect(playFailure('a string', null)).toEqual({ kind: 'network' });
    expect(playFailure({ name: 42 }, null)).toEqual({ kind: 'network' });
  });
});
