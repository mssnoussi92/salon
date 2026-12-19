import { describe, expect, it } from 'vitest';
import {
  fieldsOf,
  firstOf,
  holdsSecret,
  isProviderId,
  readCount,
  readEpochMs,
  readFlag,
  readId,
  readImageUrl,
  readInt,
  readNumber,
  readText,
  readYear,
} from './values.ts';

// Placeholders only (AGENTS.md rule 2).
const SECRETS = ['USER', 'PASS'];
const S = 1000;

describe('fieldsOf', () => {
  it.each([
    [{ a: 1 }, { a: 1 }],
    [[], {}],
    [[1], undefined],
    [null, undefined],
    ['text', undefined],
    [42, undefined],
    [undefined, undefined],
  ])('%j → %j ([] stands for {}, research §2.7)', (value, expected) => {
    expect(fieldsOf(value)).toStrictEqual(expected);
  });
});

describe('readText', () => {
  it.each([
    ['  Example  ', 'Example'],
    ['', undefined],
    ['   ', undefined],
    [null, undefined],
    [undefined, undefined],
    [42, '42'],
    [Number.NaN, undefined],
    [Number.POSITIVE_INFINITY, undefined],
    [true, undefined],
    [{}, undefined],
    // NFD "é" (e + combining acute) becomes NFC.
    ['Café', 'Café'],
  ])('%j → %j', (value, expected) => {
    expect(readText(value)).toBe(expected);
  });
});

describe('readId: every ID is a string (research §2.7)', () => {
  it.each([
    [91001, '91001'],
    ['91001', '91001'],
    [' 91001 ', '91001'],
    ['abc_DEF-9', 'abc_DEF-9'],
    [0, '0'],
    ['', undefined],
    [null, undefined],
    [undefined, undefined],
    [-1, undefined],
    [1.5, undefined],
    [Number.MAX_SAFE_INTEGER + 2, undefined],
    ['../x', undefined],
    ['91 001', undefined],
    ['x'.repeat(65), undefined],
    [[91001], undefined],
  ])('%j → %j', (value, expected) => {
    expect(readId(value)).toBe(expected);
  });

  it('isProviderId refuses what could widen a request (US-55 AC1)', () => {
    expect(isProviderId('9101')).toBe(true);
    expect(isProviderId('')).toBe(false);
    expect(isProviderId('9101&action=x')).toBe(false);
  });
});

describe('numbers sent as strings (research §2.7)', () => {
  it.each([
    [3, 3],
    ['3', 3],
    [' 3 ', 3],
    ['-2', -2],
    ['+7', 7],
    [1.5, undefined],
    ['1.5', undefined],
    ['', undefined],
    [null, undefined],
    ['three', undefined],
    [Number.NaN, undefined],
  ])('readInt(%j) → %j', (value, expected) => {
    expect(readInt(value)).toBe(expected);
  });

  it.each([
    ['5', 5],
    [0, 0],
    ['-1', undefined],
    ['', undefined],
  ])('readCount(%j) → %j', (value, expected) => {
    expect(readCount(value)).toBe(expected);
  });

  it.each([
    [7.2, 7.2],
    ['7.2', 7.2],
    ['8', 8],
    ['.5', 0.5],
    ['5.', 5],
    ['', undefined],
    ['7,2', undefined],
    ['1e3', undefined],
    [Number.POSITIVE_INFINITY, undefined],
    [null, undefined],
  ])('readNumber(%j) → %j', (value, expected) => {
    expect(readNumber(value)).toBe(expected);
  });

  it.each([
    [1, true],
    ['1', true],
    [true, true],
    ['true', true],
    [0, false],
    ['0', false],
    [false, false],
    ['false', false],
    ['', undefined],
    [null, undefined],
    [2, undefined],
    ['yes', undefined],
  ])('readFlag(%j) → %j', (value, expected) => {
    expect(readFlag(value)).toBe(expected);
  });
});

describe('readEpochMs: added and dates (research §2.7 "Dates in added")', () => {
  it.each([
    [1764547200, 1764547200 * S],
    ['1764547200', 1764547200 * S],
    [' 1764547200 ', 1764547200 * S],
    ['1764547200.5', 1764547200500],
    // A formatted date is read as UTC (the server's zone is unknown in a list).
    ['2025-12-01 10:00:00', Date.UTC(2025, 11, 1, 10, 0, 0)],
    ['2025-12-01T10:00', Date.UTC(2025, 11, 1, 10, 0, 0)],
    ['2025-12-01', Date.UTC(2025, 11, 1)],
    ['2025-02-31 10:00:00', undefined],
    ['2025-12-01 24:00:00', undefined],
    ['2025-12-01 10:60:00', undefined],
    ['2025-12-01 10:00:60', undefined],
    ['2025-13-01', undefined],
    [0, undefined],
    ['0', undefined],
    [-5, undefined],
    [1e11, undefined],
    ['', undefined],
    [null, undefined],
    ['yesterday', undefined],
    [{}, undefined],
  ])('%j → %j', (value, expected) => {
    expect(readEpochMs(value)).toBe(expected);
  });
});

describe('readYear', () => {
  it.each([
    [2021, 2021],
    ['2021', 2021],
    ['2021-06-01', 2021],
    ['', undefined],
    ['20', undefined],
    [1850, undefined],
    ['2101', undefined],
    ['unknown', undefined],
    [null, undefined],
  ])('%j → %j', (value, expected) => {
    expect(readYear(value)).toBe(expected);
  });
});

describe('holdsSecret (03 §3.4.2: an image URL holding a credential is dropped)', () => {
  it.each([
    ['http://provider.example:8080/images/1.png?username=USER&password=PASS', ['USER'], true],
    ['http://provider.example:8080/live/USER/PASS/1.ts', ['PASS'], true],
    // Short secrets count as a whole word only: a user name like `fr` must not drop every URL.
    ['http://images.example/logo/france.png', ['fr'], false],
    ['http://images.example/fr/logo.png', ['fr'], true],
    // Long secrets count anywhere.
    ['http://images.example/logo/xsecret123x.png', ['secret123'], true],
    // Percent-encoded and `+`-encoded forms.
    ['http://images.example/a.png?p=p%40ss%20word', ['p@ss word'], true],
    ['http://images.example/a.png?p=p%40ss+word', ['p@ss word'], true],
    // A secret with other characters counts anywhere, even when short.
    ['http://images.example/a.png?p=a@b', ['a@b'], true],
    // A bad escape is read as given.
    ['http://images.example/%E0%A4%A.png', ['secret123'], false],
    ['http://images.example/logo.png', ['', 'USER'], false],
    ['http://images.example/logo.png', [], false],
  ])('%s with %j → %s', (text, secrets, expected) => {
    expect(holdsSecret(text, secrets)).toBe(expected);
  });
});

describe('readImageUrl', () => {
  it.each([
    ['http://images.example/logo/1.png', 'http://images.example/logo/1.png'],
    ['https://images.example/poster.jpg', 'https://images.example/poster.jpg'],
    ['  http://images.example/a b.png ', 'http://images.example/a%20b.png'],
    ['HTTP://Images.Example/x.png', 'http://images.example/x.png'],
    ['ftp://images.example/logo.png', undefined],
    ['data:image/png;base64,AAAA', undefined],
    ['javascript:alert(1)', undefined],
    ['//images.example/logo.png', undefined],
    ['/images/logo.png', undefined],
    ['not a url', undefined],
    ['http://someone:secret@images.example/logo.png', undefined],
    ['http://provider.example:8080/images/7.png?username=USER&password=PASS', undefined],
    ['http://provider.example:8080/USER/7.png', undefined],
    [`http://images.example/${'a'.repeat(2048)}.png`, undefined],
    ['', undefined],
    [null, undefined],
    [42, undefined],
  ])('%j → %j', (value, expected) => {
    expect(readImageUrl(value, SECRETS)).toBe(expected);
  });
});

describe('firstOf: duplicate fields in a fixed order', () => {
  it('takes the first value the reader accepts', () => {
    expect(firstOf(readYear, ['', null, '2020-05-01', 2019])).toBe(2020);
    expect(firstOf(readYear, ['', null])).toBeUndefined();
  });
});
