// The container → MIME type data (US-43): what the RouteSelector and the html5 engine's error
// mapping ask `canPlayType` about.
import { describe, expect, it } from 'vitest';
import { mimeOf } from './index.ts';

describe('mimeOf', () => {
  it('names the type canPlayType is asked about, in any case; unknown containers have none', () => {
    expect(mimeOf('mp4')).toBe('video/mp4');
    expect(mimeOf('m4v')).toBe('video/mp4');
    expect(mimeOf('MKV')).toBe('video/x-matroska');
    expect(mimeOf('m3u8')).toBe('application/vnd.apple.mpegurl');
    expect(mimeOf('ts')).toBe('video/mp2t');
    expect(mimeOf('avi')).toBe('video/x-msvideo');
    expect(mimeOf('flv')).toBeUndefined();
    expect(mimeOf('')).toBeUndefined();
  });

  it('never answers from the object prototype', () => {
    expect(mimeOf('constructor')).toBeUndefined();
    expect(mimeOf('toString')).toBeUndefined();
  });
});
