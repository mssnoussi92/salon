// Smart paste for Xtream (CORE-04a; ONB-03, US-03; 05 §4.2). Pure: no I/O, no clipboard read
// (US-03 AC3: the form passes what the person pasted). It recognises
//   - a provider link: `get.php?username=…&password=…`, `player_api.php?…`, or a stream URL
//     `/live|movie|series/USER/PASS/1234.ts` (US-03 AC1);
//   - a message with labelled lines, in English, French or Arabic wording (US-03 AC2), the value
//     after `:` `=` or a full-width colon, or alone on the next line;
//   - a bare `username=…&password=…` query, or a server address pasted on its own.
// It never guesses: a field that two parts of the text give different values is left out, and so
// is any value that isn't one token, and a credential that the punctuation ending a sentence would
// change. Two servers named at the same level: no server. Nothing recognised: null (US-03 AC4).
import type { SourceSecrets } from '../../domain/index.ts';
import type { PasteResult } from '../../ports/index.ts';
import type { XtreamConfig } from './config.ts';
import {
  CONTROL_CHARACTER,
  normaliseServerUrl,
  stripInvisible,
  type CleanServerUrl,
} from './server-url.ts';

/** Longer text is not parsed (a provider message is well under 1 KB). */
export const MAX_PASTE_LENGTH = 16384;

type Field = 'server' | 'link' | 'port' | 'username' | 'password';

/**
 * Label words, matched as whole words without regard to case; Arabic words without the article
 * `ال` or diacritics. US-03 AC2's labels and the additions of the brief (open point 1). `link`
 * words name the server too, but give way to a `server` word elsewhere in the text: `M3U URL`
 * yields to `Host`.
 */
const LABEL_WORDS: Readonly<Record<Field, readonly string[]>> = {
  server: [
    'server',
    'serveur',
    'host',
    'portal',
    'portail',
    'dns',
    'سيرفر',
    'خادم',
    'هوست',
    'بورتال',
  ],
  link: ['url', 'link', 'lien', 'm3u', 'رابط'],
  port: ['port', 'منفذ', 'بورت'],
  username: [
    'username',
    'user',
    'login',
    'utilisateur',
    'identifiant',
    'مستخدم',
    'يوزر',
    'يوزرنيم',
  ],
  password: [
    'password',
    'pass',
    'passe',
    'passwd',
    'pwd',
    'mdp',
    'مرور',
    'سر',
    'سري',
    'باسورد',
    'باسوورد',
  ],
};
const FIELDS = Object.keys(LABEL_WORDS) as Field[];
/** A label with one of these words names another address (the guide), never the server. */
const IGNORED_WORDS = ['epg', 'xmltv'];
/** A label is at most this many words; a longer one is a sentence. */
const MAX_LABEL_WORDS = 4;

const FULL_WIDTH_COLON = String.fromCharCode(0xff1a);
const SEPARATORS = [':', '=', FULL_WIDTH_COLON];
const URL_IN_TEXT = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;
/** A letter or digit in any script: a token without one is decoration (emoji, a bullet, `|`). */
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** `user.example`, `get.php`: a host or file name, never a label (`1. Server` still is one). */
const DOTTED_NAME = /[\p{L}\p{N}]\.[\p{L}\p{N}]/u;
const QUERY_LINE = /^\??[a-z_][\w.]*=[^\s&]*(?:&(?:amp;)?[a-z_][\w.]*=[^\s&]*)+$/i;
/** Wrappers chat apps and e-mails put around a value: `*bold*`, `` `code` ``, quotes, brackets. */
const WRAPPERS: readonly (readonly [string, string])[] = [
  ['*', '*'],
  ['_', '_'],
  ['~', '~'],
  ['`', '`'],
  ['"', '"'],
  ["'", "'"],
  ['“', '”'],
  ['‘', '’'],
  ['«', '»'],
  ['<', '>'],
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
];

const inRange = (code: number, from: number, to: number): boolean => code >= from && code <= to;

/** Arabic diacritics, the superscript alef and the tatweel: dropped inside label words. */
function isArabicMark(code: number): boolean {
  return inRange(code, 0x064b, 0x065f) || code === 0x0670 || code === 0x0640;
}

/** Latin letters (with accents), digits and Arabic letters make up label words. */
function isWordChar(char: string): boolean {
  const code = char.charCodeAt(0);
  return (
    inRange(code, 0x61, 0x7a) ||
    inRange(code, 0x30, 0x39) ||
    (inRange(code, 0xc0, 0x24f) && code !== 0xd7 && code !== 0xf7) ||
    inRange(code, 0x0621, 0x064a) ||
    inRange(code, 0x0671, 0x06d3)
  );
}

/** Arabic-Indic and Eastern Arabic-Indic digits as ASCII digits, for a `Port:` value. */
function asciiDigits(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (inRange(code, 0x0660, 0x0669)) out += String(code - 0x0660);
    else if (inRange(code, 0x06f0, 0x06f9)) out += String(code - 0x06f0);
    else out += char;
  }
  return out;
}

function labelWords(label: string): string[] {
  const words: string[] = [];
  const push = (word: string): void => {
    if (word === '' || /^\d+$/.test(word)) return;
    words.push(word.startsWith('ال') && word.length >= 4 ? word.slice(2) : word);
  };
  let word = '';
  for (const char of label.toLowerCase()) {
    if (isArabicMark(char.charCodeAt(0))) continue;
    if (isWordChar(char)) {
      word += char;
    } else {
      push(word);
      word = '';
    }
  }
  push(word);
  return words;
}

function unwrap(token: string): string {
  let value = token;
  for (let changed = true; changed;) {
    changed = false;
    for (const [open, close] of WRAPPERS) {
      if (value.length > 2 && value.startsWith(open) && value.endsWith(close)) {
        value = value.slice(open.length, -close.length);
        changed = true;
      }
    }
  }
  return value;
}

/**
 * The value if it is exactly one token once emoji, bullets and wrappers are set aside. A word in
 * any script counts: `USER فقط` is two tokens, so neither is taken.
 */
function oneToken(raw: string): string | undefined {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map(unwrap)
    .filter((token) => LETTER_OR_DIGIT.test(token));
  const [token] = tokens;
  return tokens.length === 1 && token !== undefined && !CONTROL_CHARACTER.test(token)
    ? token
    : undefined;
}

/** A scheme, a dot, a port or an IPv6 bracket before any path: never a bare word such as `online`. */
function looksLikeServer(token: string): boolean {
  return /^https?:\/\//i.test(token) || /^[^/?#]*[.:[]/.test(token);
}

/**
 * The server address in a token, without the punctuation that ends a sentence after it. A
 * credential that this punctuation would change is left out: in `password=PASS!` the `!` may be
 * the password's or the sentence's, and that is not guessed.
 */
function cleanServer(token: string): CleanServerUrl | undefined {
  const bare = token.replace(TRAILING_PUNCTUATION, '');
  if (!looksLikeServer(bare)) return undefined;
  const clean = normaliseServerUrl(bare);
  if (!clean.ok) return undefined;
  if (bare === token) return clean.value;
  const asTyped = normaliseServerUrl(token);
  const typed = asTyped.ok ? asTyped.value.credentials : {};
  const { username, password } = clean.value.credentials;
  const agrees = (value: string, typedValue: string | undefined): boolean =>
    typedValue === undefined || typedValue === value;
  return {
    ...clean.value,
    credentials: {
      ...(username !== undefined && agrees(username, typed.username) ? { username } : {}),
      ...(password !== undefined && agrees(password, typed.password) ? { password } : {}),
    },
  };
}

/**
 * The http(s) links in free text. A closing wrapper that pairs the character just before a link,
 * as in `(http://…)` or `*http://…*`, is the text's, and so is any punctuation after it.
 */
function linksIn(text: string): string[] {
  const links: string[] = [];
  const pattern = new RegExp(URL_IN_TEXT.source, URL_IN_TEXT.flags);
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    const link = match[0];
    const bare = link.replace(TRAILING_PUNCTUATION, '');
    const before = text.charAt(match.index - 1);
    const pair = WRAPPERS.find(([open, close]) => open === before && bare.endsWith(close));
    links.push(pair === undefined ? link : bare.slice(0, -pair[1].length));
  }
  return links;
}

/**
 * A line that is one server address with a dot in its host, such as `user.example:8080` or
 * `USER:PASS@provider.example:8080`: never a label, whatever words its host holds.
 */
function isAddressLine(line: string): boolean {
  if (/\s/.test(line) || !looksLikeServer(line)) return false;
  const clean = normaliseServerUrl(line);
  return clean.ok && /[.[]/.test(clean.value.origin.host);
}

/**
 * The field a line's label names, and the text after its separator; null for any other line. A
 * label is a few words: no dotted name (`user.example`) or `@` before the separator.
 */
function readLabel(line: string): { readonly field: Field; readonly value: string } | null {
  if (isAddressLine(line.trim())) return null;
  const at = Math.min(
    ...SEPARATORS.map((separator) => line.indexOf(separator)).filter((index) => index !== -1),
  );
  if (!Number.isFinite(at)) return null;
  const label = line.slice(0, at);
  if (label.includes('@') || DOTTED_NAME.test(label)) return null;
  const words = labelWords(label);
  if (words.length === 0 || words.length > MAX_LABEL_WORDS) return null;
  if (words.some((word) => IGNORED_WORDS.includes(word))) return null;
  const named = new Set(
    FIELDS.filter((field) => words.some((w) => LABEL_WORDS[field].includes(w))),
  );
  if (named.has('server')) named.delete('link');
  const [field] = [...named];
  return named.size === 1 && field !== undefined ? { field, value: line.slice(at + 1) } : null;
}

/** The one value of a set, or undefined when it has none or several (never guess). */
function single<T>(values: ReadonlySet<T>): T | undefined {
  const [value] = [...values];
  return values.size === 1 ? value : undefined;
}

/** Applies an agreed `Port:` line to a labelled server typed without a port. */
function withPort(server: CleanServerUrl, port: number | 'conflict' | undefined) {
  if (port === undefined) return server;
  if (server.explicitPort) return port === server.origin.port ? server : undefined;
  if (port === 'conflict') return undefined;
  const clean = normaliseServerUrl(`${server.baseUrl}:${port}`);
  return clean.ok ? clean.value : undefined;
}

interface Found {
  readonly server: { strong: CleanServerUrl[]; weak: CleanServerUrl[] };
  readonly ports: Set<number>;
  readonly usernames: Set<string>;
  readonly passwords: Set<string>;
}

function readLines(lines: readonly string[]): Found {
  const found: Found = {
    server: { strong: [], weak: [] },
    ports: new Set(),
    usernames: new Set(),
    passwords: new Set(),
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = (lines[i] ?? '').trim();
    if (QUERY_LINE.test(line)) {
      // Every value of a parameter given twice: two different ones leave the field out.
      const query = new URLSearchParams(line.replace(/^\?/, '').replace(/&amp;/g, '&'));
      const addAll = (set: Set<string>, values: readonly string[]): void => {
        for (const value of values) {
          const token = oneToken(value);
          if (token !== undefined) set.add(token);
        }
      };
      addAll(found.usernames, query.getAll('username'));
      addAll(found.passwords, query.getAll('password'));
      continue;
    }
    const label = readLabel(line);
    if (label === null) continue;
    let value = label.value;
    if (value.trim() === '') {
      // The value alone on the next non-empty line, if that line isn't a label itself.
      let next = i + 1;
      while (next < lines.length && (lines[next] ?? '').trim() === '') next += 1;
      const candidate = lines[next] ?? '';
      if (readLabel(candidate) !== null || QUERY_LINE.test(candidate.trim())) continue;
      value = candidate;
      i = next;
    }
    const token = oneToken(value);
    if (token === undefined) continue;
    if (label.field === 'username') found.usernames.add(token);
    else if (label.field === 'password') found.passwords.add(token);
    else if (label.field === 'port') {
      const port = asciiDigits(token);
      if (/^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535) {
        found.ports.add(Number(port));
      }
    } else {
      const server = cleanServer(token);
      if (server !== undefined)
        found.server[label.field === 'server' ? 'strong' : 'weak'].push(server);
    }
  }
  return found;
}

/**
 * `SourceFactory.parsePaste` (US-03): what the text gives, for the form to show for
 * confirmation; null when it recognises nothing, so nothing typed is overwritten.
 */
export function parseXtreamPaste(text: string): PasteResult<XtreamConfig> | null {
  if (text.length > MAX_PASTE_LENGTH) return null;
  const clean = stripInvisible(text).trim();
  if (clean === '') return null;
  const found = readLines(clean.split(/\r\n|\r|\n/));

  const port = found.ports.size === 0 ? undefined : (single(found.ports) ?? ('conflict' as const));
  const labelled = (servers: readonly CleanServerUrl[]): CleanServerUrl[] =>
    servers.flatMap((server) => withPort(server, port) ?? []);
  // Links that carry credentials (US-03 AC1), anywhere in the text.
  const links = linksIn(clean).flatMap((url) => {
    const server = cleanServer(url);
    return server !== undefined && Object.keys(server.credentials).length > 0 ? [server] : [];
  });
  // A server address pasted on its own, with or without credentials.
  const alone = /\s/.test(clean) ? undefined : cleanServer(unwrap(clean));
  const tiers = [
    labelled(found.server.strong),
    labelled(found.server.weak),
    links,
    alone === undefined ? [] : [alone],
  ];
  // The first tier that names a server decides; two servers in it: none (never guess).
  const named = tiers.find((tier) => tier.length > 0) ?? [];
  const baseUrl = single(new Set(named.map((server) => server.baseUrl)));

  if (baseUrl !== undefined) {
    for (const server of tiers.flat()) {
      if (server.baseUrl !== baseUrl) continue; // a link to another host is another account
      if (server.credentials.username !== undefined)
        found.usernames.add(server.credentials.username);
      if (server.credentials.password !== undefined)
        found.passwords.add(server.credentials.password);
    }
  }
  const username = single(found.usernames);
  const password = single(found.passwords);
  if (baseUrl === undefined && username === undefined && password === undefined) return null;
  const secrets: SourceSecrets = {
    ...(username === undefined ? {} : { username }),
    ...(password === undefined ? {} : { password }),
  };
  return {
    ...(baseUrl === undefined ? {} : { config: { baseUrl } }),
    ...(username === undefined && password === undefined ? {} : { secrets }),
  };
}
