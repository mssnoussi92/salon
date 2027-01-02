import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  accountIdFromBytes,
  deviceIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  parseAccountId,
  parseDeviceId,
  parseIndexId,
  parsePersonId,
  parseItemKey,
  parseLibraryKey,
  parseSourceKey,
  sourceKeyOf,
  splitItemKey,
  splitSourceKey,
  type AccountId,
  type ItemKey,
  type LibraryKey,
  type SourceKey,
} from './index.ts';

const BYTES = Array.from({ length: 16 }, (_, i) => i * 17); // 00 11 22 … ff
const HEX = '00112233445566778899aabbccddeeff';
const SOURCE = 'xtream:http://provider.example:8080';

function libraryKey(): LibraryKey {
  return libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
  );
}

describe('branded IDs at type level (04 §7.3)', () => {
  it('are strings that a raw string is not', () => {
    expectTypeOf<AccountId>().toExtend<string>();
    expectTypeOf<string>().not.toExtend<AccountId>();
    expectTypeOf<SourceKey>().not.toExtend<LibraryKey>();
    expectTypeOf<LibraryKey>().not.toExtend<SourceKey>();
    expectTypeOf<ItemKey>().not.toExtend<LibraryKey>();
    expectTypeOf<AccountId>().not.toExtend<ItemKey>();
    // @ts-expect-error: a raw string is not an AccountId; use accountIdFromBytes or parseAccountId
    const id: AccountId = HEX;
    expect(id).toBe(HEX);
  });
});

describe('AccountId and DeviceId: 16 random bytes in lowercase hex (03 §5.1)', () => {
  it('formats the bytes the platform passes', () => {
    expect(accountIdFromBytes(BYTES)).toBe(HEX);
    expect(deviceIdFromBytes(new Uint8Array(BYTES))).toBe(HEX);
  });

  it.each([
    ['15 bytes', BYTES.slice(1)],
    ['17 bytes', [...BYTES, 0]],
    ['a value above 255', [...BYTES.slice(1), 256]],
    ['a negative value', [...BYTES.slice(1), -1]],
    ['a fraction', [...BYTES.slice(1), 1.5]],
  ])('refuses %s as a bug (RangeError)', (_, bytes) => {
    expect(() => accountIdFromBytes(bytes)).toThrow(RangeError);
  });

  it('parses only the exact shape', () => {
    expect(parseAccountId(HEX)).toBe(HEX);
    expect(parseDeviceId(HEX)).toBe(HEX);
    expect(parseIndexId(HEX)).toBe(HEX);
    expect(parsePersonId(HEX)).toBe(HEX);
    for (const bad of ['', HEX.toUpperCase(), HEX.slice(1), `${HEX}0`, `${HEX.slice(1)}g`]) {
      expect(parseAccountId(bad)).toBeNull();
      expect(parseDeviceId(bad)).toBeNull();
      expect(parseIndexId(bad)).toBeNull();
      expect(parsePersonId(bad)).toBeNull();
    }
  });
});

describe('SourceKey and LibraryKey: type + scheme + lowercase host + explicit port', () => {
  it('builds the credential-free key and lower-cases the host', () => {
    expect(sourceKeyOf('xtream', { scheme: 'http', host: 'Provider.EXAMPLE', port: 8080 })).toBe(
      SOURCE,
    );
    expect(sourceKeyOf('xtream', { scheme: 'https', host: 'provider.example', port: 443 })).toBe(
      'xtream:https://provider.example:443',
    );
    expect(sourceKeyOf('m3u', { scheme: 'http', host: '192.0.2.10', port: 80 })).toBe(
      'm3u:http://192.0.2.10:80',
    );
    expect(sourceKeyOf('xtream', { scheme: 'http', host: '[2001:db8::1]', port: 8080 })).toBe(
      'xtream:http://[2001:db8::1]:8080',
    );
  });

  it.each([
    ['user info in the host', { scheme: 'http', host: 'USER:PASS@provider.example', port: 80 }],
    ['a path in the host', { scheme: 'http', host: 'provider.example/get.php', port: 80 }],
    ['a pipe in the host', { scheme: 'http', host: 'provider|example', port: 80 }],
    ['an empty host', { scheme: 'http', host: '', port: 80 }],
    ['port 0', { scheme: 'http', host: 'provider.example', port: 0 }],
    ['port 65536', { scheme: 'http', host: 'provider.example', port: 65536 }],
    ['a fractional port', { scheme: 'http', host: 'provider.example', port: 80.5 }],
    ['another scheme', { scheme: 'ftp', host: 'provider.example', port: 21 }],
  ] as const)('refuses %s (RangeError)', (_, origin) => {
    // The casts feed values the types already forbid, as JavaScript callers could.
    expect(() => sourceKeyOf('xtream', origin as never)).toThrow(RangeError);
  });

  it('refuses an unknown source type', () => {
    const origin = { scheme: 'http', host: 'provider.example', port: 80 } as const;
    expect(() => sourceKeyOf('stalker2' as never, origin)).toThrow(RangeError);
  });

  it('splits and parses what it built, and nothing else', () => {
    expect(splitSourceKey(SOURCE)).toEqual({
      type: 'xtream',
      scheme: 'http',
      host: 'provider.example',
      port: 8080,
    });
    expect(parseSourceKey(SOURCE)).toBe(SOURCE);
    expect(parseLibraryKey(SOURCE)).toBe(SOURCE);
    for (const bad of [
      '',
      'xtream:http://provider.example', // no explicit port
      'xtream:http://Provider.example:8080', // not lower case
      'xtream:http://provider.example:08080',
      'xtream:http://provider.example:0',
      'xtream:http://provider.example:65536',
      'xtream:http://provider.example:8080/', // a path
      'xtream:http://USER@provider.example:8080',
      'xtream:ftp://provider.example:21',
      'unknown:http://provider.example:8080',
    ]) {
      expect(splitSourceKey(bad), bad).toBeNull();
      expect(parseSourceKey(bad), bad).toBeNull();
      expect(parseLibraryKey(bad), bad).toBeNull();
    }
  });

  it('a new library key is the source key at creation (03 §5.1)', () => {
    expect(libraryKey()).toBe(SOURCE);
  });
});

describe('ItemKey: libraryKey|kind|providerId (03 §5.1)', () => {
  it('builds and splits a key', () => {
    const key = itemKeyOf(libraryKey(), 'movie', '12345');
    expect(key).toBe(`${SOURCE}|movie|12345`);
    expect(splitItemKey(key)).toEqual({ libraryKey: SOURCE, kind: 'movie', providerId: '12345' });
    expect(parseItemKey(key)).toBe(key);
  });

  it('keeps a pipe inside the provider ID', () => {
    const key = itemKeyOf(libraryKey(), 'episode', 'a|b');
    expect(splitItemKey(key)).toEqual({ libraryKey: SOURCE, kind: 'episode', providerId: 'a|b' });
  });

  it('refuses an empty provider ID or an unknown kind (RangeError)', () => {
    expect(() => itemKeyOf(libraryKey(), 'movie', '')).toThrow(RangeError);
    expect(() => itemKeyOf(libraryKey(), 'channel' as never, '1')).toThrow(RangeError);
  });

  it.each([
    '',
    'no-pipes',
    `${SOURCE}|movie`,
    `${SOURCE}|movie|`,
    `${SOURCE}|channel|1`,
    'not-a-library-key|movie|1',
  ])('refuses %j', (raw) => {
    expect(splitItemKey(raw)).toBeNull();
    expect(parseItemKey(raw)).toBeNull();
  });
});
