import { describe, expect, it } from 'vitest';
import { AppFailure, type AppError } from '../../domain/index.ts';
import { epgEntries, readEpgText, readProgramme, readProgrammes } from './epg.ts';

// Placeholders only (AGENTS.md rule 2). Literal bodies here; QA-01b's files run through the
// provider in @salon/test-fixtures (src/xtream/details.test.ts).
const S = 1000;
const T0 = 1_796_713_200;

function failureOf(run: () => unknown): AppError {
  try {
    run();
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}

const listing = (
  start: number,
  title = 'RXhhbXBsZSBOZXdz',
  more: Record<string, unknown> = {},
) => ({
  title,
  start_timestamp: String(start),
  stop_timestamp: start + 3_600,
  ...more,
});

describe('readEpgText: base64 → bytes → UTF-8 (US-23 AC2, research §2.7)', () => {
  it.each([
    ['RXhhbXBsZSBOZXdz', 'Example News'],
    ['Sm91cm5hbCBkZSAyMCBo', 'Journal de 20 h'],
    // Two- and three-byte UTF-8: accents and Arabic, which `atob` alone garbles.
    ['w4ltaXNzaW9uIGTigJnDqXTDqQ==', 'Émission d’été'],
    ['2YbYtNix2Kkg2KfZhNij2K7YqNin2LE=', 'نشرة الأخبار'],
    ['QQ==', 'A'],
    ['QUI=', 'AB'],
    ['QUJD', 'ABC'],
    ['TGluZQpvbmU=', 'Line\none'],
    // A byte order mark is not part of the text.
    ['77u/RXhhbXBsZQ==', 'Example'],
    // A stray control character in a longer text is dropped, the text kept.
    ['B0EgbG9uZ2VyIHRleHQgdGhhdCBoYXMgb25lIGJlbGw=', 'A longer text that has one bell'],
  ])('%s → %s', (value, expected) => {
    expect(readEpgText(value)).toBe(expected);
  });

  it.each([
    // Not base64: spaces, punctuation, no padding.
    ['Example Plain Title!'],
    ['RXhhbXBsZQ'],
    ['RXhh=bXBs'],
    // Base64 of bytes that aren't UTF-8.
    ['//4='],
    // Base64 of mostly control characters (QA-01b's `AQIDBA==`), or of a plain word read as base64.
    ['AQIDBA=='],
    ['eAECA3k='],
    ['Film'],
  ])('%s stays as it is', (value) => {
    expect(readEpgText(value)).toBe(value);
  });

  it.each([[''], ['  '], [null], [undefined], [{}], ['ICAg']])('%j → undefined', (value) => {
    expect(readEpgText(value)).toBeUndefined();
  });

  it('trims and NFC-normalises the decoded text', () => {
    // " Émission" with a decomposed É (E + U+0301), base64 of its UTF-8.
    expect(readEpgText('IEXMgW1pc3Npb24g')).toBe('Émission');
  });
});

describe('epgEntries: the answer’s listings (G0-6)', () => {
  it.each([
    [{ epg_listings: [listing(T0)] }, 1],
    [{ epg_listings: { '0': listing(T0), '2': listing(T0 + 3_600) } }, 2],
    [{ epg_listings: [] }, 0],
    [{ epg_listings: {} }, 0],
    [{ epg_listings: null }, 0],
    [[], 0],
    [{}, 0],
  ])('%j has %i listing(s); an empty answer is not an error', (body, count) => {
    expect(epgEntries(body, 'load-epg')).toHaveLength(count);
  });

  it.each([[[listing(T0)]], ['text'], [{ other: [] }], [{ epg_listings: 'x' }]])(
    '%j is NOT_XTREAM',
    (body) => {
      expect(failureOf(() => epgEntries(body, 'load-epg'))).toStrictEqual({
        code: 'NOT_XTREAM',
        op: 'load-epg',
        details: 'shape',
      });
    },
  );

  it('the account block is its failure', () => {
    expect(failureOf(() => epgEntries({ user_info: { auth: 0 } }, 'load-epg'))).toStrictEqual({
      code: 'AUTH_REFUSED',
      op: 'load-epg',
    });
  });
});

describe('readProgramme', () => {
  it('times from *_timestamp only, as UTC ms; the local-time strings are ignored', () => {
    expect(
      readProgramme(
        {
          id: '1',
          title: 'RXhhbXBsZSBOZXdz',
          description: 'Sm91cm5hbCBkZSAyMCBo',
          start: '2026-12-08 08:00:00',
          end: '2026-12-08 09:00:00',
          start_timestamp: String(T0),
          stop_timestamp: T0 + 3_600,
          lang: 'fr',
        },
        '91001',
      ),
    ).toStrictEqual({
      channelId: '91001',
      title: 'Example News',
      description: 'Journal de 20 h',
      start: T0 * S,
      end: (T0 + 3_600) * S,
    });
  });

  it.each([
    [{ ...listing(T0), title: '' }],
    [{ ...listing(T0), start_timestamp: '' }],
    [{ ...listing(T0), stop_timestamp: null }],
    [{ title: 'RXhhbXBsZSBOZXdz', start: '2026-12-08 08:00:00', end: '2026-12-08 09:00:00' }],
    [{ ...listing(T0), stop_timestamp: T0 }],
    [{ ...listing(T0), start_timestamp: '2026-12-08 08:00:00' }],
    [null],
    [[listing(T0)]],
  ])('a broken listing → undefined: %j', (entry) => {
    expect(readProgramme(entry, '91001')).toBeUndefined();
  });
});

describe('readProgrammes: on and to come, by the server’s clock', () => {
  const entries = [
    listing(T0 + 7_200, 'QUJD'),
    listing(T0, 'QQ=='),
    { title: '' },
    listing(T0 + 3_600, 'QUI='),
  ];

  it('sorts by start, keeps what has not ended, counts the broken ones', () => {
    const before = readProgrammes(entries, '91001', T0 * S - 1);
    expect(before.programmes.map((p) => p.title)).toStrictEqual(['A', 'AB', 'ABC']);
    expect([before.entries, before.skipped]).toStrictEqual([4, 1]);

    // On air: the first one is the current programme.
    const during = readProgrammes(entries, '91001', (T0 + 4_000) * S);
    expect(during.programmes.map((p) => p.title)).toStrictEqual(['AB', 'ABC']);
    expect(during.skipped).toBe(1);

    // A programme that ends exactly now has ended.
    expect(readProgrammes(entries, '91001', (T0 + 3_600) * S).programmes[0]?.title).toBe('AB');
    expect(readProgrammes(entries, '91001', (T0 + 10_800) * S).programmes).toStrictEqual([]);
  });

  it('an empty answer has no programme and nothing skipped', () => {
    expect(readProgrammes([], '91001', 0)).toStrictEqual({
      programmes: [],
      entries: 0,
      skipped: 0,
    });
  });
});
