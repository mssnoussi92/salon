// The redactor (CORE-03; 03 §6.6, §3.1 rule 6; SEC-02, US-58 AC2; AGENTS.md rule 12). Every log
// message and string field goes through it before the logger keeps it. The rules, in the
// contract's order (ports/logger.ts):
// 1. Exact secrets (`setSecrets`: user name, password, MAC, token of every saved account), in any
//    case and in every form a URL, a form body or JSON gives them: each character may appear as
//    itself, percent-encoded (once or twice, either hex case), as JSON's `\uXXXX`, `\"`, `\\` or
//    PHP's `\/`, and a space also as `+`. Overlapping matches are merged, so no part survives.
// 2. Stream paths `/(live|movie|series|timeshift)/<u>/<p>/` become `/$1/U•••/•••/`, also cut short
//    (`/live/<u>/<p>`, `/live/<u>/`, `/live/<u>`), JSON-escaped (`\/`) or inside a percent-encoded
//    URL (`%2F`, `%252F`).
// 3. The values of the `username`, `password`, `token` and `lvtoken` parameters: `key=value` in a
//    query string, a form body or a nested URL (`%3D`), and `"key":"value"` or `key: value` in
//    JSON (Xtream's `user_info` echoes the credentials) or prose.
// 4. Added here: URL user-info, `//<u>:<p>@`, becomes `//U•••:•••@` (03 §7.5 strips it from a
//    typed address, but a pasted one may reach a log first).
// Rules 2 to 4 protect an account the redactor doesn't know yet (one being validated). They
// can't see a raw `/` inside a user name or password, nor the legacy `/<u>/<p>/<id>` live path
// that has no kind: only rule 1 covers those.
//
// No lookbehind: iOS Safari 16.0 to 16.3 lacks it (04 §1.6). Only the `g` and `i` flags.
import { REDACTED_PATH_KINDS, REDACTED_QUERY_KEYS } from '../../ports/index.ts';
import type { Redactor } from '../../ports/index.ts';

/** What a secret, a path segment or a parameter value becomes. */
export const MASK = '•••';
/** The user-name segment of a stream path or a URL: `/live/U•••/•••/` (US-58 AC2). */
const USER_MASK = `U${MASK}`;

const REGEXP_SPECIAL = /[\\^$.*+?()[\]{}|/-]/g;
const escapeRegExp = (text: string): string => text.replace(REGEXP_SPECIAL, '\\$&');
const hex = (value: number, width: number): string =>
  value.toString(16).toUpperCase().padStart(width, '0');

/** UTF-8 bytes of one code point (the core has no TextEncoder). A lone surrogate counts as 3 bytes. */
function utf8(codePoint: number): number[] {
  if (codePoint < 0x80) return [codePoint];
  if (codePoint < 0x800) return [0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f)];
  if (codePoint < 0x10000) {
    return [0xe0 | (codePoint >> 12), 0x80 | ((codePoint >> 6) & 0x3f), 0x80 | (codePoint & 0x3f)];
  }
  return [
    0xf0 | (codePoint >> 18),
    0x80 | ((codePoint >> 12) & 0x3f),
    0x80 | ((codePoint >> 6) & 0x3f),
    0x80 | (codePoint & 0x3f),
  ];
}

/** A regular expression source matching one character in any form rule 1 names. */
function charPattern(char: string): string {
  const percent = utf8(char.codePointAt(0) ?? 0)
    .map((byte) => `%${hex(byte, 2)}`)
    .join('');
  let unicodeEscape = '';
  for (let i = 0; i < char.length; i += 1) unicodeEscape += `\\\\u${hex(char.charCodeAt(i), 4)}`;
  // Longest first: a secret's last character, a `\` say, would otherwise match as itself and leave
  // the rest of its escaped form (`\\`) behind.
  const forms = [percent.replace(/%/g, '%25'), percent, unicodeEscape];
  // JSON's \" and \\, and PHP's \/ (json_encode escapes slashes).
  if (char === '"' || char === '\\' || char === '/') forms.push(`\\\\${escapeRegExp(char)}`);
  forms.push(escapeRegExp(char));
  if (char === ' ') forms.push('\\+');
  return `(?:${forms.join('|')})`;
}

/** One secret as a global, case-insensitive pattern. Iterates code points, so an emoji stays whole. */
function secretPattern(secret: string): RegExp {
  let source = '';
  for (const char of secret) source += charPattern(char);
  return new RegExp(source, 'gi');
}

/** Rule 1: every occurrence of every secret, overlaps included, becomes one mask. */
function maskSecrets(text: string, patterns: readonly RegExp[]): string {
  const spans: [number, number][] = [];
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
      spans.push([match.index, match.index + match[0].length]);
      // Look again one character later, so an overlapping occurrence is found too.
      pattern.lastIndex = match.index + 1;
    }
  }
  if (spans.length === 0) return text;
  spans.sort((a, b) => a[0] - b[0]);
  let out = '';
  let cursor = 0;
  let [start, end] = spans[0] ?? [0, 0];
  for (const [nextStart, nextEnd] of spans) {
    if (nextStart <= end) {
      end = Math.max(end, nextEnd);
      continue;
    }
    out += text.slice(cursor, start) + MASK;
    cursor = end;
    start = nextStart;
    end = nextEnd;
  }
  return out + text.slice(cursor, start) + MASK + text.slice(end);
}

// Rule 2. The separator after the kind is reused (\1) for the rest of the path: `/` in a URL,
// `\/` or `\\/` in JSON, `%2F` or `%252F` in a URL nested in another one. So a `%2F` inside a
// segment of a plain URL (an encoded `/` in a password) is data, not a separator.
const SEGMENT = String.raw`((?:(?!\1)[^/?#\s])+)`;
const PATH = new RegExp(
  String.raw`(\\{0,2}/|%2F|%252F)(${REDACTED_PATH_KINDS.join('|')})\1${SEGMENT}(?:(\1)${SEGMENT}?)?`,
  'gi',
);

function maskPaths(text: string): string {
  return text.replace(
    PATH,
    (_match, sep: string, kind: string, _user: string, sep2?: string, pass?: string): string =>
      `${sep}${kind}${sep}${USER_MASK}${sep2 ?? ''}${pass === undefined ? '' : MASK}`,
  );
}

// Rule 3. Longest key first, so `lvtoken` is one match.
const KEYS = [...REDACTED_QUERY_KEYS].sort((a, b) => b.length - a.length).join('|');
/** `key=value`: a query string, a form body, a nested URL (`%3D`, `%253D`). */
const ASSIGNED = new RegExp(String.raw`(${KEYS})(=|%3D|%253D)([^&#\s"<>\\]+)`, 'gi');
/**
 * `"key":"value"` and `key: value`. The value is a JSON string (escapes included), a JSON string
 * inside another JSON string (`\"…\"`, whose own escapes are `\\\"`, `\\\\`, and PHP's `\/` and
 * `\uXXXX`), a single-quoted string, or a bare word or number.
 */
const COLON = new RegExp(
  String.raw`(${KEYS})(\\?["']?\s*:\s*)(` +
    [
      String.raw`\\"(?:[^"\\]|\\\\(?:[^"\\]|\\\\|\\")|\\[^"\\])*(?:\\")?`,
      String.raw`"(?:[^"\\]|\\.)*"?`,
      String.raw`'[^']*'?`,
      String.raw`[^\s,;&}\]"'<>\\]+`,
    ].join('|') +
    ')',
  'gi',
);

/** A masked value keeps its quotes, so JSON stays readable. */
function maskValue(value: string): string {
  for (const quote of ['\\"', '"', "'"]) {
    if (!value.startsWith(quote)) continue;
    const closed = value.length >= 2 * quote.length && value.endsWith(quote);
    return `${quote}${MASK}${closed ? quote : ''}`;
  }
  return MASK;
}

function maskParameters(text: string): string {
  return text
    .replace(ASSIGNED, (_match, key: string, sep: string) => `${key}${sep}${MASK}`)
    .replace(
      COLON,
      (_match, key: string, sep: string, value: string) => `${key}${sep}${maskValue(value)}`,
    );
}

// Rule 4.
const USER_INFO = /\/\/([^/?#\s@:]+)(:[^/?#\s@]*)?@/g;

function maskUserInfo(text: string): string {
  return text.replace(
    USER_INFO,
    (_match, _user: string, pass?: string) =>
      `//${USER_MASK}${pass === undefined ? '' : `:${MASK}`}@`,
  );
}

/**
 * A new redactor with no secrets. The main thread's holds every saved account's secrets; the
 * worker's holds the open session's (CORE-07c). Blank values are ignored: they would mask
 * everything.
 */
export function createRedactor(): Redactor {
  let patterns: readonly RegExp[] = [];
  return {
    setSecrets(values: readonly string[]): void {
      const unique = new Map<string, string>();
      for (const value of values) {
        if (typeof value === 'string' && value.trim() !== '')
          unique.set(value.toLowerCase(), value);
      }
      patterns = [...unique.values()].map(secretPattern);
    },
    redact(text: string): string {
      return maskUserInfo(maskParameters(maskPaths(maskSecrets(text, patterns))));
    },
  };
}
