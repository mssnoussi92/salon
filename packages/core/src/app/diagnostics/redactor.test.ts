// The redactor's rules (03 §6.6; SEC-02, US-58 AC2), then property-style tests: random placeholder
// secrets, seeded so every run is the same, in every form the redactor claims to cover.
// Placeholders only (AGENTS.md rule 2): provider.example, USER, PASS, and generated strings.
import { describe, expect, it } from 'vitest';
import { MASK, createRedactor } from './redactor.ts';

const HOST = 'http://provider.example:8080';

function redactWith(secrets: readonly string[], text: string): string {
  const redactor = createRedactor();
  redactor.setSecrets(secrets);
  return redactor.redact(text);
}
const redact = (text: string): string => redactWith([], text);

describe('rule 2: stream paths (03 §6.6)', () => {
  it('masks the user and the password of each kind, as US-58 AC2 shows them', () => {
    expect(redact(`${HOST}/live/USER/PASS/123.m3u8`)).toBe(`${HOST}/live/U•••/•••/123.m3u8`);
    expect(redact(`${HOST}/movie/USER/PASS/7.mkv`)).toBe(`${HOST}/movie/U•••/•••/7.mkv`);
    expect(redact(`${HOST}/series/USER/PASS/9.mp4`)).toBe(`${HOST}/series/U•••/•••/9.mp4`);
    expect(redact(`${HOST}/timeshift/USER/PASS/60/2026-12-08:20-00/42.ts`)).toBe(
      `${HOST}/timeshift/U•••/•••/60/2026-12-08:20-00/42.ts`,
    );
    expect(redact(`GET ${HOST}/LIVE/USER/PASS/1.ts failed`)).toBe(
      `GET ${HOST}/LIVE/U•••/•••/1.ts failed`,
    );
  });

  it('masks the partial forms: no trailing slash, the user alone', () => {
    expect(redact(`${HOST}/live/USER/PASS`)).toBe(`${HOST}/live/U•••/•••`);
    expect(redact(`${HOST}/live/USER/PASS?x=1`)).toBe(`${HOST}/live/U•••/•••?x=1`);
    expect(redact(`${HOST}/movie/USER/`)).toBe(`${HOST}/movie/U•••/`);
    expect(redact(`${HOST}/series/USER`)).toBe(`${HOST}/series/U•••`);
    expect(redact(`base ${HOST}/live/USER and more`)).toBe(`base ${HOST}/live/U••• and more`);
  });

  it('masks a JSON-escaped path and a path nested in another URL', () => {
    expect(redact(String.raw`"http:\/\/provider.example:8080\/live\/USER\/PASS\/1.ts"`)).toBe(
      String.raw`"http:\/\/provider.example:8080\/live\/U•••\/•••\/1.ts"`,
    );
    expect(redact(String.raw`http:\\/\\/h\\/movie\\/USER\\/PASS\\/2.mkv`)).toBe(
      String.raw`http:\\/\\/h\\/movie\\/U•••\\/•••\\/2.mkv`,
    );
    const nested = `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(`${HOST}/live/USER/PASS/1.ts`)}`;
    expect(redact(nested)).toContain('%2Flive%2FU•••%2F•••%2F1.ts');
    expect(redact('%252Flive%252FUSER%252FPASS%252F1.ts')).toBe(
      '%252Flive%252FU•••%252F•••%252F1.ts',
    );
  });

  it('treats an encoded slash inside a segment as data, not as a separator', () => {
    expect(redact(`${HOST}/live/US%2FER/PA%2fSS/1.ts`)).toBe(`${HOST}/live/U•••/•••/1.ts`);
  });

  it('leaves other paths alone, and masks an app route that looks like a stream path', () => {
    expect(redact(`${HOST}/livestream/USER/PASS`)).toBe(`${HOST}/livestream/USER/PASS`);
    expect(redact('#/movies/c/12 and #/show/7')).toBe('#/movies/c/12 and #/show/7');
    // Log a route as its pattern and IDs in fields, not as the hash: this one reads as a stream path.
    expect(redact('#/live/c/12')).toBe('#/live/U•••/•••');
  });
});

describe('rule 3: the username, password, token and lvtoken values (03 §6.6)', () => {
  it('masks them in a query string, in any case, and keeps the other parameters', () => {
    expect(
      redact(`${HOST}/player_api.php?username=USER&password=PASS&action=get_live_streams`),
    ).toBe(`${HOST}/player_api.php?username=•••&password=•••&action=get_live_streams`);
    expect(redact('/hls/a.m3u8?token=T0K&lvtoken=LV#t')).toBe(
      '/hls/a.m3u8?token=•••&lvtoken=•••#t',
    );
    expect(redact('?UserName=USER&PASSWORD=PASS')).toBe('?UserName=•••&PASSWORD=•••');
  });

  it('masks them in a form body and in a URL nested in another one', () => {
    expect(redact('username=USER&password=PASS')).toBe('username=•••&password=•••');
    const nested = encodeURIComponent(`${HOST}/get.php?username=USER&password=PASS&type=m3u`);
    const out = redact(`open?url=${nested}`);
    expect(out).not.toMatch(/USER|PASS/);
    expect(out).toContain('username%3D•••');
  });

  it('masks them in JSON (Xtream echoes the credentials in user_info), escaped JSON and prose', () => {
    const body = JSON.stringify({ user_info: { username: 'USER', password: 'PA"SS', auth: 1 } });
    expect(redact(body)).toBe('{"user_info":{"username":"•••","password":"•••","auth":1}}');
    expect(redact(JSON.stringify(body))).toBe(
      JSON.stringify('{"user_info":{"username":"•••","password":"•••","auth":1}}'),
    );
    expect(redact('{"password":12345,"x":1}')).toBe('{"password":•••,"x":1}');
    expect(redact("token: T0K, password 'P'")).toBe("token: •••, password 'P'");
    expect(redact("{'password': 'PASS'}")).toBe("{'password': '•••'}");
  });

  it('keeps an empty value empty and leaves a longer key alone', () => {
    expect(redact('?username=&password=')).toBe('?username=&password=');
    expect(redact('tokens=3 tokenizer=on')).toBe('tokens=3 tokenizer=on');
  });
});

describe('rule 4 (added): URL user-info', () => {
  it('masks //user:password@ and //user@', () => {
    expect(redact('http://USER:PASS@provider.example:8080/')).toBe(
      'http://U•••:•••@provider.example:8080/',
    );
    expect(redact('http://USER@provider.example/')).toBe('http://U•••@provider.example/');
    expect(redact(`${HOST}/a@b`)).toBe(`${HOST}/a@b`);
  });
});

describe('rule 1: exact secrets', () => {
  it('masks every occurrence of each secret, in any case', () => {
    expect(redactWith(['USER', 'PASS'], 'user USER logged in with PASS, again pass')).toBe(
      `${MASK} ${MASK} logged in with ${MASK}, again ${MASK}`,
    );
  });

  it('masks the forms a URL, a form body or JSON gives a secret', () => {
    const secret = 'p@ss w/rd"é\\';
    const forms = [
      encodeURIComponent(secret),
      encodeURIComponent(encodeURIComponent(secret)),
      encodeURIComponent(secret).toLowerCase(),
      new URLSearchParams({ v: secret }).toString().slice(2),
      JSON.stringify(secret).slice(1, -1),
      String.raw`p@ss w\/rd\"é\\`,
      String.raw`p@ss w\/rd\"é\\`.toUpperCase(),
    ];
    for (const form of forms) expect(redactWith([secret], `[${form}]`), form).toBe(`[${MASK}]`);
  });

  it('merges overlapping and adjacent secrets, so no part of either survives', () => {
    expect(redactWith(['abcdef', 'defghi'], 'x abcdefghi y')).toBe(`x ${MASK} y`);
    expect(redactWith(['aaa'], 'aaaa')).toBe(MASK);
    expect(redactWith(['PASS', 'PASSWORD1'], 'PASSWORD1')).toBe(MASK);
    expect(redactWith(['USER', 'PASS'], 'USERPASS')).toBe(MASK);
  });

  it('runs first, so a stream path keeps the US-58 shape', () => {
    expect(redactWith(['USER', 'PASS'], `${HOST}/live/USER/PASS/1.ts`)).toBe(
      `${HOST}/live/U•••/•••/1.ts`,
    );
  });

  it('keeps whole characters: emoji, Arabic script', () => {
    expect(redactWith(['😀سلام'], 'a😀سلامb')).toBe(`a${MASK}b`);
    expect(redactWith(['😀سلام'], encodeURIComponent('a😀سلامb'))).toBe(`a${MASK}b`);
  });

  it('ignores blank secrets, and setSecrets replaces the list', () => {
    const redactor = createRedactor();
    redactor.setSecrets(['', '   ']);
    expect(redactor.redact('nothing to hide')).toBe('nothing to hide');
    redactor.setSecrets(['A1B2']);
    expect(redactor.redact('A1B2 C3D4')).toBe(`${MASK} C3D4`);
    redactor.setSecrets(['C3D4']);
    expect(redactor.redact('A1B2 C3D4')).toBe(`A1B2 ${MASK}`);
  });

  it('is idempotent: the main thread may redact a worker entry again', () => {
    const redactor = createRedactor();
    redactor.setSecrets(['USER', 'PASS']);
    for (const text of [
      `${HOST}/live/USER/PASS/1.ts`,
      '?username=USER&password=PASS',
      '{"username":"USER","password":"PASS"}',
      'http://USER:PASS@provider.example/',
    ]) {
      const once = redactor.redact(text);
      expect(redactor.redact(once)).toBe(once);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Property-style tests. Every generated secret alternates a marker letter (z, q or j, either case)
// with a random character, and no fixed text below holds a marker. So any marker left in the
// output, as is or once decoded, is part of a secret, and any two characters of a secret that
// survive together include a marker.

/** mulberry32: a small seeded generator, so a failure always reproduces. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MARKERS = ['z', 'q', 'j', 'Z', 'Q', 'J'];
const FILLER = [
  ...'abcdefghiklmnoprstuvwxyABCDEFGHIKLMNOPRSTUVWXY0123456789',
  ...' !"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~',
  ...'éüøñسلام中',
  '😀',
];

function generator(seed: number) {
  const random = seeded(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const secret = (): string => {
    let out = pick(MARKERS);
    const pairs = 2 + Math.floor(random() * 6);
    for (let i = 0; i < pairs; i += 1) out += pick(FILLER) + pick(MARKERS);
    return out;
  };
  return { random, pick, secret };
}

const MARKER_IN_TEXT = /[zqj]/i;

/** Decodes every %XX run it can; a run that isn't UTF-8 still gives its ASCII bytes. */
function decodeLoose(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run.replace(/%([0-7][0-9a-f])/gi, (_m, h: string) =>
        String.fromCharCode(parseInt(h, 16)),
      );
    }
  });
}

function unescapeJson(text: string): string {
  return text
    .replace(/\\u([0-9a-f]{4})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(["\\/])/g, '$1');
}

/** The output as is and as a reader could decode it. */
function views(text: string): string[] {
  const out = [text, unescapeJson(text), unescapeJson(unescapeJson(text))];
  let decoded = text;
  for (let i = 0; i < 3; i += 1) {
    decoded = unescapeJson(decodeLoose(decoded.replace(/\+/g, ' ')));
    out.push(decoded, decodeLoose(out[i] ?? ''));
  }
  return out;
}

function expectNoMarker(output: string, input: string): void {
  for (const view of views(output)) {
    expect(
      MARKER_IN_TEXT.test(view),
      `leak in ${JSON.stringify(view)} from ${JSON.stringify(input)}`,
    ).toBe(false);
  }
}

/** PHP's json_encode: escapes `"`, `\`, `/` and every non-ASCII character (as UTF-16 units). */
function phpEscape(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i);
    const code = text.charCodeAt(i);
    if (char === '"' || char === '\\' || char === '/') out += `\\${char}`;
    else if (code > 0x7e) out += `\\u${code.toString(16).padStart(4, '0')}`;
    else out += char;
  }
  return out;
}

describe('property: a registered secret survives in no form (rule 1)', () => {
  const FORMS: readonly ((s: string) => string)[] = [
    (s) => s,
    (s) => encodeURIComponent(s),
    (s) => encodeURIComponent(encodeURIComponent(s)),
    (s) => new URLSearchParams({ v: s }).toString().slice(2),
    (s) => JSON.stringify(s).slice(1, -1),
    (s) => phpEscape(s),
  ];
  const CASES: readonly ((s: string) => string)[] = [
    (s) => s,
    (s) => s.toUpperCase(),
    (s) => s.toLowerCase(),
  ];
  const GLUE = [
    '',
    ' ',
    '/',
    ':',
    '@',
    '&',
    '?username=',
    '&password=',
    '"',
    '","password":"',
    `Stream failed: ${HOST}/live/`,
    '/1.ts',
    '%2F',
    ' then ',
  ];

  // Every run registers new secrets, so V8 compiles about 1,600 new patterns in all (on first use,
  // then again to machine code): most of the test's time, 1.3 s on an idle laptop and 4 s at a load
  // average of 7, past Vitest's 5 s default during `pnpm verify` (CHORE-FLAKE-7); 34 s on the build
  // container at 23 (CHORE-FLAKE-21). Same texts, more time allowed.
  it('in 400 random texts holding two or three accounts’ secrets in random forms', () => {
    const { random, pick, secret } = generator(20261208);
    for (let run = 0; run < 400; run += 1) {
      const secrets = Array.from({ length: 2 + Math.floor(random() * 5) }, secret);
      let text = pick(GLUE);
      const uses = 1 + Math.floor(random() * 6);
      for (let i = 0; i < uses; i += 1) {
        text += pick(CASES)(pick(FORMS)(pick(secrets))) + pick(GLUE);
      }
      expectNoMarker(redactWith(secrets, text), text);
    }
  }, 120_000);
});

describe('property: an unregistered secret survives in no form rules 2 to 4 cover', () => {
  type Creds = { readonly u: string; readonly p: string; readonly t: string };
  const enc = encodeURIComponent;
  const nest = (url: string): string =>
    `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(url)}`;
  const asJson = (text: string): string => JSON.stringify(text);
  const asPhp = (text: string): string => `"${phpEscape(text)}"`;
  const same = (text: string): string => text;

  /** A text with the credentials, and the wrappings it may get. */
  const TEMPLATES: readonly [(c: Creds) => string, readonly ((text: string) => string)[]][] = [
    [(c) => `${HOST}/live/${enc(c.u)}/${enc(c.p)}/1.ts`, [same, asJson, asPhp, nest]],
    [(c) => `${HOST}/movie/${enc(c.u)}/${enc(c.p)}/2.mkv`, [same, asJson, asPhp, nest]],
    [(c) => `${HOST}/series/${enc(c.u)}/${enc(c.p)}/3.mp4`, [same, asJson, asPhp, nest]],
    [
      (c) => `${HOST}/timeshift/${enc(c.u)}/${enc(c.p)}/60/2026-12-08:20-00/4.ts`,
      [same, asJson, asPhp, nest],
    ],
    [(c) => `${HOST}/live/${enc(c.u)}/${enc(c.p)}`, [same, asJson, asPhp, nest]],
    [(c) => `${HOST}/movie/${enc(c.u)}/`, [same, asJson, asPhp, nest]],
    [(c) => `${HOST}/series/${enc(c.u)}`, [same, asJson, asPhp, nest]],
    [
      (c) =>
        `${HOST}/player_api.php?${new URLSearchParams({ username: c.u, password: c.p, action: 'get_series' }).toString()}`,
      [same, asJson, asPhp, nest],
    ],
    [
      (c) => `${HOST}/get.php?password=${enc(c.p)}&username=${enc(c.u)}&type=m3u_plus`,
      [same, asJson, asPhp, nest],
    ],
    [
      (c) => `${HOST}/hls/a.m3u8?token=${enc(c.t)}&lvtoken=${enc(c.t)}`,
      [same, asJson, asPhp, nest],
    ],
    [(c) => `username=${enc(c.u)}&password=${enc(c.p)}`, [same, asJson, asPhp]],
    [
      (c) => JSON.stringify({ user_info: { username: c.u, password: c.p, auth: 1 } }),
      [same, asJson, asPhp],
    ],
    [(c) => `{"username":"${phpEscape(c.u)}","password":"${phpEscape(c.p)}"}`, [same]],
    [(c) => `http://${enc(c.u)}:${enc(c.p)}@provider.example:8080/`, [same, asJson]],
  ];

  it('in 600 random texts with no secret registered', () => {
    const { pick, secret } = generator(8080);
    const redactor = createRedactor();
    for (let run = 0; run < 600; run += 1) {
      const creds = { u: secret(), p: secret(), t: secret() };
      const [template, wrappings] = pick(TEMPLATES);
      const text = `Stream failed: ${pick(wrappings)(template(creds))} (code 7)`;
      expectNoMarker(redactor.redact(text), text);
    }
  });
});
