import { describe, expect, expectTypeOf, it } from 'vitest';
import { parseSourceKey, type SourceSecrets } from '../../domain/index.ts';
import type { SourceFactory } from '../../ports/index.ts';
import {
  MAX_CREDENTIAL_LENGTH,
  parseXtreamConfig,
  splitXtreamAccount,
  xtreamSourceKey,
  type XtreamConfig,
  type XtreamSecrets,
} from './config.ts';
import { xtreamDataFactory, xtreamFactory } from './factory.ts';
import { parseXtreamPaste } from './paste.ts';
import { createXtreamProvider } from './provider.ts';
import { MAX_SERVER_INPUT_LENGTH } from './server-url.ts';

// Placeholders only (AGENTS.md rule 2).
const RLM = String.fromCharCode(0x200f);
const ZWSP = String.fromCharCode(0x200b);
const GET_PHP = 'http://provider.example:8080/get.php?username=USER&password=PASS&type=m3u_plus';
const FORM = { baseUrl: ' provider.example:8080/ ', username: 'USER', password: 'PASS' };

describe('parseXtreamConfig (SourceFactory.parseConfig)', () => {
  it.each([
    [{ baseUrl: ' provider.example:8080/ ' }, 'http://provider.example:8080'],
    [{ baseUrl: 'http://provider.example:8080' }, 'http://provider.example:8080'],
    [{ baseUrl: 'https://provider.example' }, 'https://provider.example'],
    [{ baseUrl: GET_PHP }, 'http://provider.example:8080'],
    [
      { baseUrl: 'http://USER:PASS@provider.example:8080/live/USER/PASS/1.ts' },
      'http://provider.example:8080',
    ],
  ])('%j → { baseUrl: %s }', (input, baseUrl) => {
    expect(parseXtreamConfig(input)).toStrictEqual({ ok: true, value: { baseUrl } });
  });

  it('keeps only the address: credentials and other fields never reach the config', () => {
    const result = parseXtreamConfig({
      baseUrl: GET_PHP,
      username: 'USER',
      password: 'PASS',
      mac: '00:1A:79:00:00:00',
      nickname: 'Example',
    });
    expect(result).toStrictEqual({ ok: true, value: { baseUrl: 'http://provider.example:8080' } });
    expect(JSON.stringify(result)).not.toMatch(/USER|PASS|00:1A/);
  });

  it.each([
    [{}, 'required'],
    [{ baseUrl: '' }, 'required'],
    [{ baseUrl: '  ' }, 'required'],
    [{ baseUrl: null }, 'required'],
    [null, 'required'],
    [undefined, 'required'],
    ['http://provider.example:8080', 'required'],
    [['http://provider.example:8080'], 'required'],
    [{ baseUrl: 8080 }, 'invalid'],
    [{ baseUrl: { href: 'http://provider.example' } }, 'invalid'],
    [{ baseUrl: 'ftp://provider.example' }, 'invalid'],
    [{ baseUrl: 'p'.repeat(MAX_SERVER_INPUT_LENGTH + 1) }, 'too-long'],
  ])('%j → baseUrl %s', (input, code) => {
    expect(parseXtreamConfig(input)).toStrictEqual({
      ok: false,
      error: [{ field: 'baseUrl', code }],
    });
  });
});

describe('splitXtreamAccount: the record’s config and the SecretStore’s secrets', () => {
  it('splits a filled-in form', () => {
    expect(splitXtreamAccount(FORM)).toStrictEqual({
      ok: true,
      value: {
        config: { baseUrl: 'http://provider.example:8080' },
        secrets: { username: 'USER', password: 'PASS' },
      },
    });
  });

  it('puts nothing secret in the config, and only the two credentials in the secrets', () => {
    const result = splitXtreamAccount({
      baseUrl: GET_PHP,
      username: 'USER',
      password: 'PASS',
      mac: '00:1A:79:00:00:00',
      token: 'TOKEN',
    });
    if (!result.ok) throw new Error('refused');
    expect(JSON.stringify(result.value.config)).not.toMatch(/USER|PASS/);
    expect(result.value.secrets).toStrictEqual({ username: 'USER', password: 'PASS' });
    expectTypeOf<XtreamSecrets>().toExtend<SourceSecrets>();
  });

  it('trims spaces and invisible marks at the ends of the credentials, nothing inside', () => {
    const result = splitXtreamAccount({
      ...FORM,
      username: `${RLM} USER\t`,
      password: ` PA SS${ZWSP}\n`,
    });
    expect(result.ok && result.value.secrets).toStrictEqual({
      username: 'USER',
      password: 'PA SS',
    });
  });

  it('names every refused field, in form order (US-02 AC4)', () => {
    expect(splitXtreamAccount({})).toStrictEqual({
      ok: false,
      error: [
        { field: 'baseUrl', code: 'required' },
        { field: 'username', code: 'required' },
        { field: 'password', code: 'required' },
      ],
    });
    expect(splitXtreamAccount(null)).toStrictEqual(splitXtreamAccount({}));
  });

  it.each([
    [{ username: '' }, 'username', 'required'],
    [{ username: `${RLM}  ` }, 'username', 'required'],
    [{ username: 42 }, 'username', 'invalid'],
    [{ username: 'US\nER' }, 'username', 'invalid'],
    [{ username: 'U'.repeat(MAX_CREDENTIAL_LENGTH + 1) }, 'username', 'too-long'],
    [{ password: undefined }, 'password', 'required'],
    [{ password: 'PA\u0000SS' }, 'password', 'invalid'],
    [{ password: 'P'.repeat(MAX_CREDENTIAL_LENGTH + 1) }, 'password', 'too-long'],
    [{ baseUrl: 'provider example' }, 'baseUrl', 'invalid'],
  ])('%j → %s %s', (change, field, code) => {
    expect(splitXtreamAccount({ ...FORM, ...change })).toStrictEqual({
      ok: false,
      error: [{ field, code }],
    });
  });

  it('accepts credentials of exactly the maximum length', () => {
    const long = 'P'.repeat(MAX_CREDENTIAL_LENGTH);
    expect(splitXtreamAccount({ ...FORM, password: long }).ok).toBe(true);
  });
});

describe('xtreamSourceKey (SourceFactory.sourceKey)', () => {
  it.each([
    ['http://provider.example:8080', 'xtream:http://provider.example:8080'],
    ['http://provider.example', 'xtream:http://provider.example:80'],
    ['https://provider.example', 'xtream:https://provider.example:443'],
    ['https://provider.example:8443', 'xtream:https://provider.example:8443'],
    ['http://192.0.2.10:8080', 'xtream:http://192.0.2.10:8080'],
    ['http://[2001:db8::1]:8080', 'xtream:http://[2001:db8::1]:8080'],
  ])('%s → %s', (baseUrl, key) => {
    expect(xtreamSourceKey({ baseUrl })).toBe(key);
    expect(parseSourceKey(key)).toBe(key);
  });

  it('is the same for every way of typing one host and port (same-host detection, 03 §5.1)', () => {
    const typed = [
      ' provider.example:8080/ ',
      'HTTP://PROVIDER.EXAMPLE:8080',
      GET_PHP,
      'http://USER:PASS@provider.example:8080/live/USER/PASS/1234.ts',
      `${RLM}provider.example:8080/c/`,
    ];
    const keys = typed.map((baseUrl) => {
      const config = parseXtreamConfig({ baseUrl });
      if (!config.ok) throw new Error(`refused ${baseUrl}`);
      return xtreamSourceKey(config.value);
    });
    expect(new Set(keys)).toStrictEqual(new Set(['xtream:http://provider.example:8080']));
    for (const key of keys) expect(key).not.toMatch(/USER|PASS/);
  });

  it('throws RangeError for a config that parseConfig did not make (a bug)', () => {
    expect(() => xtreamSourceKey({ baseUrl: 'ftp://provider.example' })).toThrow(RangeError);
    expect(() => xtreamSourceKey({ baseUrl: '' })).toThrow(RangeError);
  });
});

describe('xtreamFactory', () => {
  it('is the frozen SourceFactory<XtreamConfig>, create() included (CORE-04c)', () => {
    expectTypeOf(xtreamFactory).toEqualTypeOf<SourceFactory<XtreamConfig>>();
    expect(xtreamFactory).toStrictEqual({
      type: 'xtream',
      parseConfig: parseXtreamConfig,
      parsePaste: parseXtreamPaste,
      sourceKey: xtreamSourceKey,
      create: createXtreamProvider,
    });
  });

  it('is the same in the data worker, but for the pasted text it never reads (CORE-16)', () => {
    expectTypeOf(xtreamDataFactory).toEqualTypeOf<SourceFactory<XtreamConfig>>();
    expect(xtreamDataFactory).not.toHaveProperty('parsePaste');
    expect({ ...xtreamDataFactory, parsePaste: parseXtreamPaste }).toStrictEqual(xtreamFactory);
  });

  it('chains: paste → config → key, with the secrets apart', () => {
    const pasted = xtreamFactory.parsePaste?.(GET_PHP);
    const config = xtreamFactory.parseConfig(pasted?.config);
    if (!config.ok) throw new Error('refused');
    expect(xtreamFactory.sourceKey(config.value)).toBe('xtream:http://provider.example:8080');
    expect(pasted?.secrets).toStrictEqual({ username: 'USER', password: 'PASS' });
  });
});
