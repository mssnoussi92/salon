// Details (US-51a; 05 §4.14.1; US-51 AC3, SEC-02): the technical line never holds a credential,
// a host or a URL. Placeholders only.
import { describe, expect, it } from 'vitest';
import { appError } from '../../domain/index.ts';
import { errorDetailsOf, maskDetails } from './details.ts';

describe('errorDetailsOf', () => {
  it('names the code and the operation', () => {
    expect(errorDetailsOf(appError('STREAM_FAILED', 'play'))).toBe('STREAM_FAILED · play');
  });

  it('adds what the error carries, in a fixed order', () => {
    const error = appError('PROVIDER_DOWN', 'check-account', {
      httpStatus: 521,
      retryAfterMs: 4_000,
      details: 'html',
    });
    expect(errorDetailsOf(error)).toBe(
      'PROVIDER_DOWN · check-account · HTTP 521 · retry-after 4 s · html',
    );
    expect(
      errorDetailsOf(appError('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 12_400_000 })),
    ).toBe('CATEGORY_TOO_LARGE · load-category · 12 MB');
    expect(
      errorDetailsOf(appError('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 10 })),
    ).toBe('CATEGORY_TOO_LARGE · load-category · 1 MB');
    expect(errorDetailsOf(appError('DATA_PARTIAL', 'load-category', { skipped: 3 }))).toBe(
      'DATA_PARTIAL · load-category · 3 skipped',
    );
  });

  it('never shows a URL, a user name and password, a host or an address (US-51 AC3)', () => {
    const leaks = [
      'http://USER:PASS@provider.example:8080/live/USER/PASS/1.ts',
      'GET https://provider.example/player_api.php?username=USER&password=PASS failed',
      'USER:PASS@provider.example',
      'at provider.example:8080',
      'host 192.0.2.10:8080/get.php',
      // Xtream's own shapes, with no scheme and no dotted host around them (the review of #97).
      'player_api.php?username=USER&password=PASS',
      'username=USER password=PASS',
      'get.php?username=USER&password=PASS&type=m3u_plus',
      '{"username":"USER","password":"PASS","auth":1}',
      "username: 'USER', password: 'PASS'",
      'token=TOKEN',
      'lvtoken=TOKEN&x=1',
      '/movie/USER/PASS/1.mkv',
      '/live/USER/PASS/1.m3u8',
      '/series/USER/PASS',
      '/timeshift/USER/PASS/60/2026-12-12:20-00/1.ts',
    ];
    for (const leak of leaks) {
      const line = errorDetailsOf(appError('UNKNOWN', 'play', { details: leak }));
      expect(line, leak).not.toMatch(/USER|PASS|TOKEN|provider\.example|192\.0\.2\.10|:\/\//);
    }
  });
});

describe('maskDetails', () => {
  it('keeps the fixed words producers use', () => {
    for (const word of [
      'html',
      'invalid-id',
      'invalid library record',
      'No upgrade step to version 3',
      'IndexedDB QuotaExceededError',
      'timeout',
    ]) {
      expect(maskDetails(word)).toBe(word);
    }
  });

  it('masks each leak in place and keeps the rest', () => {
    expect(maskDetails('failed at http://provider.example:8080/x now')).toBe('failed at ••• now');
    expect(maskDetails('from 192.0.2.10')).toBe('from •••');
  });

  it("masks Xtream's credential parameters and stream paths, through the CORE-03 redactor", () => {
    expect(maskDetails('player_api.php?username=USER&password=PASS')).toBe(
      'player_api.php?username=•••&password=•••',
    );
    expect(maskDetails('username=USER password=PASS')).toBe('username=••• password=•••');
    expect(maskDetails('token=TOKEN')).toBe('token=•••');
    expect(maskDetails('{"username":"USER","password":"PASS"}')).toBe(
      '{"username":"•••","password":"•••"}',
    );
    expect(maskDetails('/movie/USER/PASS/1.mkv')).toBe('/movie/U•••/•••/•••');
    expect(maskDetails('at /live/USER/PASS/7.ts now')).toBe('at /live/U•••/•••/••• now');
  });

  it('cuts what is too long, and tidies spaces', () => {
    expect(maskDetails(`a  b\n${'x'.repeat(200)}`)).toHaveLength(80);
    expect(maskDetails('a  b\n c')).toBe('a b c');
  });
});
