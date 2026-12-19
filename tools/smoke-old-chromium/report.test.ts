import { describe, expect, it } from 'vitest';
import { formatReport, tildify } from './report.ts';

describe('formatReport', () => {
  it('prints one line per result and passes when every counted result passes', () => {
    const report = formatReport('GT-0', [
      { label: 'a', pass: true, detail: 'fine' },
      { label: 'b', pass: false, detail: 'not checked', info: true },
    ]);
    expect(report).toEqual({
      pass: true,
      text: '  PASS  a: fine\n  INFO  b: not checked\nGT-0 PASS\n',
    });
  });

  it('fails when one counted result fails', () => {
    const report = formatReport('GT-0', [
      { label: 'a', pass: true, detail: 'fine' },
      { label: 'b', pass: false, detail: 'wrong' },
    ]);
    expect(report.pass).toBe(false);
    expect(report.text).toBe('  PASS  a: fine\n  FAIL  b: wrong\nGT-0 FAIL\n');
  });

  it('fails when nothing was counted', () => {
    expect(formatReport('GT-0', []).pass).toBe(false);
    expect(formatReport('GT-0', [{ label: 'i', pass: true, detail: '', info: true }]).pass).toBe(
      false,
    );
  });
});

describe('tildify', () => {
  it('prints paths under the home folder as ~/…', () => {
    expect(tildify('/home/USER/.cache/salon/chromium-79', '/home/USER')).toBe(
      '~/.cache/salon/chromium-79',
    );
    expect(tildify('/home/USER', '/home/USER')).toBe('~');
  });

  it('leaves other paths alone', () => {
    expect(tildify('/home/USER2/x', '/home/USER')).toBe('/home/USER2/x');
    expect(tildify('/tmp/x', '/home/USER')).toBe('/tmp/x');
  });
});
