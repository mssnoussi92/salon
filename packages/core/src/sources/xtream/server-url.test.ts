import { describe, expect, it } from 'vitest';
import {
  MAX_SERVER_INPUT_LENGTH,
  normaliseServerUrl,
  stripInvisible,
  trimInvisible,
  type CleanServerUrl,
  type FoundCredentials,
  type ServerUrlChange,
} from './server-url.ts';

// Placeholders only (AGENTS.md rule 2): provider.example, USER, PASS, documentation addresses.
const RLM = String.fromCharCode(0x200f);
const LRM = String.fromCharCode(0x200e);
const ZWSP = String.fromCharCode(0x200b);
const BOM = String.fromCharCode(0xfeff);
const NBSP = String.fromCharCode(0x00a0);
const BOTH = { username: 'USER', password: 'PASS' } as const;

function clean(input: string): CleanServerUrl {
  const result = normaliseServerUrl(input);
  if (!result.ok) throw new Error(`refused ${JSON.stringify(input)}: ${result.error}`);
  return result.value;
}

describe('normaliseServerUrl: accepted addresses', () => {
  const cases: readonly (readonly [
    input: string,
    baseUrl: string,
    changes: readonly ServerUrlChange[],
    credentials?: FoundCredentials,
  ])[] = [
    // US-02 AC1, word for word.
    [
      ' provider.example:8080/ ',
      'http://provider.example:8080',
      ['trimmed', 'scheme-added', 'trailing-slash-removed'],
    ],
    ['http://provider.example:8080', 'http://provider.example:8080', []],
    ['provider.example', 'http://provider.example', ['scheme-added']],
    ['HTTP://Provider.Example:8080', 'http://provider.example:8080', ['lowercased']],
    ['Http://provider.example:8080', 'http://provider.example:8080', ['lowercased']],
    [
      'provider.example:8080///',
      'http://provider.example:8080',
      ['scheme-added', 'trailing-slash-removed'],
    ],
    [
      'provider.example:8080\\',
      'http://provider.example:8080',
      ['scheme-added', 'trailing-slash-removed'],
    ],
    ['//provider.example:8080', 'http://provider.example:8080', ['scheme-added']],
    ['http:/provider.example:8080', 'http://provider.example:8080', []],
    ['http:provider.example:8080', 'http://provider.example:8080', []],
    ['http:///provider.example:8080', 'http://provider.example:8080', []],
    ['http:\\\\provider.example:8080', 'http://provider.example:8080', []],
    ['provider.example:08080', 'http://provider.example:8080', ['scheme-added']],
    [
      'http://provider.example:80/',
      'http://provider.example',
      ['trailing-slash-removed', 'default-port-removed'],
    ],
    ['provider.example:', 'http://provider.example', ['scheme-added', 'default-port-removed']],
    // US-02 AC3: https is kept as typed.
    ['https://provider.example', 'https://provider.example', []],
    ['https://provider.example:8443/', 'https://provider.example:8443', ['trailing-slash-removed']],
    ['https://provider.example:443', 'https://provider.example', ['default-port-removed']],
    // Paths, queries and fragments go (03 §7.5), Stalker's `/c/` included.
    ['http://provider.example:8080/c/', 'http://provider.example:8080', ['path-removed']],
    [
      'http://provider.example:8080/panel/index.html',
      'http://provider.example:8080',
      ['path-removed'],
    ],
    ['http://provider.example:8080?', 'http://provider.example:8080', ['path-removed']],
    ['http://provider.example:8080#top', 'http://provider.example:8080', ['path-removed']],
    [
      'http://provider.example:8080/xmltv.php?username=USER',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      { username: 'USER' },
    ],
    // US-02 AC2 and US-03 AC1 (a)–(c): the credentials come out for the form fields.
    [
      'http://provider.example:8080/get.php?username=USER&password=PASS&type=m3u_plus&output=ts',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      BOTH,
    ],
    [
      'http://provider.example:8080/player_api.php?username=USER&password=PASS',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      BOTH,
    ],
    [
      'http://provider.example:8080/get.php?username=USER&amp;password=PASS',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      BOTH,
    ],
    [
      'http://provider.example:8080/get.php?username=US%40ER&password=P%26SS',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      { username: 'US@ER', password: 'P&SS' },
    ],
    [
      'http://provider.example:8080/live/USER/PASS/1234.ts',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      BOTH,
    ],
    [
      'http://provider.example:8080/live/USER/PASS/1234.m3u8',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      BOTH,
    ],
    [
      'http://provider.example:8080/live/USER/PASS/1234',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      BOTH,
    ],
    [
      'http://provider.example:8080/LIVE/USER/PASS/1234.TS',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      BOTH,
    ],
    [
      'http://provider.example:8080/movie/USER/PASS/92001.mkv',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      BOTH,
    ],
    [
      'http://provider.example:8080/series/USER/PASS/93001.mp4',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      BOTH,
    ],
    [
      'http://provider.example:8080/movie/US%2FER/PASS/92001.mkv',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      { username: 'US/ER', password: 'PASS' },
    ],
    [
      'http://USER:PASS@provider.example:8080',
      'http://provider.example:8080',
      ['credentials-removed'],
      BOTH,
    ],
    [
      'USER:P%40SS@provider.example:8080/',
      'http://provider.example:8080',
      ['scheme-added', 'credentials-removed', 'trailing-slash-removed'],
      { username: 'USER', password: 'P@SS' },
    ],
    [
      'http://USER@provider.example:8080',
      'http://provider.example:8080',
      ['credentials-removed'],
      { username: 'USER' },
    ],
    [
      'http://:PASS@provider.example:8080',
      'http://provider.example:8080',
      ['credentials-removed'],
      { password: 'PASS' },
    ],
    ['http://@provider.example:8080', 'http://provider.example:8080', ['credentials-removed']],
    [
      'http://US%ER@provider.example:8080',
      'http://provider.example:8080',
      ['credentials-removed'],
      { username: 'US%ER' },
    ],
    // Two different user names in one address: the field is left out, never guessed.
    [
      'http://USER:PASS@provider.example:8080/get.php?username=OTHER&password=PASS',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      { password: 'PASS' },
    ],
    // A parameter given twice: every value counts, so two different ones leave the field out.
    [
      'http://provider.example:8080/get.php?username=USER&username=OTHER',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
    ],
    [
      'http://provider.example:8080/get.php?username=USER&password=PASS&password=OTHER',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      { username: 'USER' },
    ],
    [
      'http://provider.example:8080/get.php?username=USER&password=PASS&username=USER',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      BOTH,
    ],
    // A Markdown link `[URL](URL)` read as one address: its two `password=` values disagree.
    [
      'http://provider.example:8080/get.php?username=USER&password=PASS](http://provider.example:8080/get.php?username=USER&password=PASS)',
      'http://provider.example:8080',
      ['credentials-removed', 'path-removed'],
      { username: 'USER' },
    ],
    // Not a stream path: no credentials are read from it.
    [
      'http://provider.example:8080/live/USER/PASS/index.html',
      'http://provider.example:8080',
      ['path-removed'],
    ],
    [
      'http://provider.example:8080/USER/PASS/1234',
      'http://provider.example:8080',
      ['path-removed'],
    ],
    [
      'http://provider.example:8080/vod/USER/PASS/1234.ts',
      'http://provider.example:8080',
      ['path-removed'],
    ],
    // Pasted text brings spaces and bidi marks.
    [
      `${RLM}provider.example:8080${LRM}`,
      'http://provider.example:8080',
      ['trimmed', 'scheme-added'],
    ],
    [
      `${BOM}${ZWSP}http://provider.example:8080${NBSP}\n`,
      'http://provider.example:8080',
      ['trimmed'],
    ],
    [`http://provider${ZWSP}.example:8080`, 'http://provider.example:8080', ['trimmed']],
    // Addresses (documentation ranges) and an international name.
    ['192.0.2.10:8080', 'http://192.0.2.10:8080', ['scheme-added']],
    ['http://[2001:db8::1]:8080/', 'http://[2001:db8::1]:8080', ['trailing-slash-removed']],
    ['http://[2001:DB8:0:0::1]', 'http://[2001:db8::1]', ['lowercased']],
    ['http://exämple.example:8080', 'http://xn--exmple-cua.example:8080', []],
    ['localhost:8080', 'http://localhost:8080', ['scheme-added']],
  ];

  // Rows of four, so every row has the same shape for it.each.
  const rows = cases.map(
    ([input, baseUrl, changes, credentials = {}]) =>
      [input, baseUrl, changes, credentials] as const,
  );

  it.each(rows)('%j → %s', (input, baseUrl, changes, credentials) => {
    const result = clean(input);
    expect(result.baseUrl).toBe(baseUrl);
    expect(result.changes).toStrictEqual(changes);
    expect(result.credentials).toStrictEqual(credentials);
  });

  it.each(cases.map(([input]) => input))('%j: idempotent and credential-free', (input) => {
    const once = clean(input);
    const twice = clean(once.baseUrl);
    expect(twice.baseUrl).toBe(once.baseUrl);
    expect(twice.changes).toStrictEqual([]);
    expect(twice.credentials).toStrictEqual({});
    expect(once.baseUrl).not.toMatch(/USER|PASS|OTHER|@/);
    expect(JSON.stringify(once.origin)).not.toMatch(/USER|PASS|OTHER/);
  });

  it('gives the origin with a lowercase host and an explicit port', () => {
    expect(clean('Provider.Example').origin).toStrictEqual({
      scheme: 'http',
      host: 'provider.example',
      port: 80,
    });
    expect(clean('https://provider.example').origin).toStrictEqual({
      scheme: 'https',
      host: 'provider.example',
      port: 443,
    });
    expect(clean('[2001:db8::1]:8080').origin).toStrictEqual({
      scheme: 'http',
      host: '[2001:db8::1]',
      port: 8080,
    });
  });

  it('flags https and says whether a port was typed', () => {
    expect(clean('https://provider.example').https).toBe(true);
    expect(clean('provider.example:8080').https).toBe(false);
    expect(clean('provider.example:8080').explicitPort).toBe(true);
    expect(clean('http://provider.example:80').explicitPort).toBe(true);
    expect(clean('provider.example').explicitPort).toBe(false);
    expect(clean('provider.example:').explicitPort).toBe(false);
    expect(clean('[2001:db8::1]').explicitPort).toBe(false);
  });
});

describe('normaliseServerUrl: refused input', () => {
  it.each([
    ['', 'required'],
    ['   ', 'required'],
    [`${RLM}${ZWSP} \t\n`, 'required'],
    ['p'.repeat(MAX_SERVER_INPUT_LENGTH + 1), 'too-long'],
    ['ftp://provider.example', 'invalid'],
    ['rtmp://provider.example:1935', 'invalid'],
    ['file:///etc', 'invalid'],
    ['javascript:alert(1)', 'invalid'],
    ['mailto:someone', 'invalid'],
    ['http://', 'invalid'],
    ['http://:8080', 'invalid'],
    ['http://provider.example:99999', 'invalid'],
    ['http://provider.example:0', 'invalid'],
    ['http://provider.example:80a', 'invalid'],
    ['http://provider.example:8080:8080', 'invalid'],
    ['provider example', 'invalid'],
    // The URL parser would drop a tab or a line break inside the host and join the halves.
    ['http://provider\t.example:8080', 'invalid'],
    ['provider\n.example:8080', 'invalid'],
    [`provider${String.fromCharCode(0xa0)}.example`, 'invalid'],
    ['http://provider_example:8080', 'invalid'],
    ['provider.example.', 'invalid'],
    ['http://8080', 'invalid'],
    ['http://0x7f.1', 'invalid'],
    ['http://192.0.2', 'invalid'],
    ['http://provider%2Eexample', 'invalid'],
    ['http://[2001:db8::1', 'invalid'],
    ['2001:db8::1', 'invalid'],
  ] as const)('%j → %s', (input, code) => {
    expect(normaliseServerUrl(input)).toStrictEqual({ ok: false, error: code });
  });

  it('accepts input of exactly the maximum length', () => {
    const input = `http://provider.example:8080/?${'p'.repeat(MAX_SERVER_INPUT_LENGTH - 30)}`;
    expect(input).toHaveLength(MAX_SERVER_INPUT_LENGTH);
    expect(normaliseServerUrl(input).ok).toBe(true);
  });
});

describe('invisible characters', () => {
  it('stripInvisible removes them everywhere and keeps everything else', () => {
    expect(stripInvisible(`${RLM}a${ZWSP}b c${BOM}`)).toBe('ab c');
  });

  it('trimInvisible removes spaces and marks at both ends only', () => {
    expect(trimInvisible(`${RLM} PA SS${ZWSP}\t${LRM}`)).toBe('PA SS');
    expect(trimInvisible(`P${ZWSP}ASS`)).toBe(`P${ZWSP}ASS`);
    expect(trimInvisible(`${RLM}${NBSP}`)).toBe('');
  });
});
