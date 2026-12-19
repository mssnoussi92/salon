import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILD_ID_PATTERN, formatBuildId, gitShortSha, utcMinute } from './build-id.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

describe('formatBuildId', () => {
  it('is YYYYMMDD-HHMM-<sha> in UTC (CTO C-5)', () => {
    expect(formatBuildId(new Date('2026-12-15T19:30:59.999Z'), '3f2a9c1')).toBe(
      '20261215-1930-3f2a9c1',
    );
    // 00:30 in UTC+1 is still the previous day in UTC
    expect(formatBuildId(new Date('2026-12-16T00:30:00+01:00'), '3f2a9c1a2b')).toBe(
      '20261215-2330-3f2a9c1a2b',
    );
    expect(utcMinute(new Date('2027-01-02T03:04:05Z'))).toBe('20270102-0304');
  });

  it.each(['3F2A9C1', 'abc', '3f2a9c1a2b3c4', 'not-hex'])('refuses the short hash %j', (sha) => {
    expect(() => formatBuildId(new Date(), sha)).toThrow('is not YYYYMMDD-HHMM-');
  });

  it('uses the pattern salon-activate checks', () => {
    const script = readFileSync(`${ROOT}infra/ct/salon/usr/local/bin/salon-activate`, 'utf8');
    const idRe = /^ID_RE='([^']+)'$/m.exec(script)?.[1];
    expect(BUILD_ID_PATTERN.source).toBe(idRe);
  });
});

describe('gitShortSha', () => {
  it("returns this checkout's short hash", () => {
    expect(gitShortSha(ROOT)).toMatch(/^[0-9a-f]{7,12}$/);
  });
});
