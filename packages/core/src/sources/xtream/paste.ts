// Smart paste for Xtream (CORE-04a; ONB-03, US-03; 05 §4.2). Pure: no I/O, no clipboard read
// (US-03 AC3: the form passes what the person pasted). It recognises
//   - a provider link: `get.php?username=…&password=…`, `player_api.php?…`, or a stream URL
//     `/live|movie|series/USER/PASS/1234.ts` (US-03 AC1);
//   - a message with labelled lines, in English, French or Arabic wording (US-03 AC2), the value
//     after `:` `=` or a full-width colon, or alone on the next line;
//   - several labelled fields on one line, `👩 User: USER 🔑 Pass: PASS 📡 Host: …` (US-03b): the
//     line is cut where each label starts (`splitFields`), then each part is read as a line;
//   - a bare `username=…&password=…` query, or a server address pasted on its own.
// A label for the guide (`EPG URL`), or for a port or an address of another protocol than plain
// HTTP (`HTTPS port`, `rtmp_port`, `SSL URL`: US-03c), is read and ignored.
// It never guesses: a field that two parts of the text give different values is left out, and so
// is any value that isn't one token, and a credential that the punctuation ending a sentence would
// change. Two servers named at the same level: no server. A field whose value may or may not be
// an unsure part's (one line, `splitFields`) keeps only what both give. Nothing recognised: null
// (US-03 AC4).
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
/**
 * A port or address label with one of these words names another protocol's (`HTTPS port`, `Port
 * (SSL)`, `rtmp_port`, `SSL URL`), never the plain-HTTP address Salon uses (ADR-0013): ignored, as
 * an EPG line is, even when it names the only server (US-03c). `HTTP port` is the plain one.
 */
const OTHER_PROTOCOL_WORDS = ['https', 'ssl', 'tls', 'rtmp'];
const PROTOCOL_FIELDS: readonly Field[] = ['server', 'link', 'port'];
/** A label is at most this many words; a longer one is a sentence. */
const MAX_LABEL_WORDS = 4;

const FULL_WIDTH_COLON = String.fromCharCode(0xff1a);
const SEPARATORS = [':', '=', FULL_WIDTH_COLON];
const URL_IN_TEXT = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;
/** A letter or digit in any script: a token without one is decoration (emoji, a bullet, `|`). */
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const LETTER = /\p{L}/u;
/** A list number (`2.`, `2)`) or a keycap emoji (a digit, U+FE0F, U+20E3): decoration too. */
const LIST_MARK = /^(?:\d{1,2}[.)]|\d\uFE0F?\u20E3)$/u;
/** A token that starts with an emoji, a bullet or `*`, not a letter, a digit, a quote or a bracket. */
const DECORATION_FIRST = /^[^\p{L}\p{N}'"`‘’“”«»<>()[\]{}]/u;
/** A comma or semicolon that ends a token: it separates two fields (`User: USER, Pass: PASS`). */
const LIST_COMMA = /[,;]$/;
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

/** Where the first separator is in a text, or -1. */
function separatorIndex(text: string): number {
  const at = Math.min(
    ...SEPARATORS.map((separator) => text.indexOf(separator)).filter((index) => index !== -1),
  );
  return Number.isFinite(at) ? at : -1;
}

/**
 * The words of a label, or null when the text is none: a label is a few words, with no dotted
 * name (`user.example`) or `@` in it.
 */
function labelOf(label: string): string[] | null {
  if (label.includes('@') || DOTTED_NAME.test(label)) return null;
  const words = labelWords(label);
  return words.length === 0 || words.length > MAX_LABEL_WORDS ? null : words;
}

/**
 * The field a line's label names, and the text after its separator; null for any other line.
 * `ignored`: a label whose value is never used (the guide, another protocol's port or address).
 * It stays a label, so the line is never the value of a bare label on the line before.
 */
function readLabel(
  line: string,
): { readonly field: Field | 'ignored'; readonly value: string } | null {
  if (isAddressLine(line.trim())) return null;
  const at = separatorIndex(line);
  if (at === -1) return null;
  const words = labelOf(line.slice(0, at));
  if (words === null) return null;
  const value = line.slice(at + 1);
  if (words.some((word) => IGNORED_WORDS.includes(word))) return { field: 'ignored', value };
  const named = new Set(
    FIELDS.filter((field) => words.some((w) => LABEL_WORDS[field].includes(w))),
  );
  if (named.has('server')) named.delete('link');
  const [field] = [...named];
  if (named.size !== 1 || field === undefined) return null;
  const otherProtocol =
    PROTOCOL_FIELDS.includes(field) && words.some((word) => OTHER_PROTOCOL_WORDS.includes(word));
  return { field: otherProtocol ? 'ignored' : field, value };
}

/** A word of a line, and whether a tab or several spaces come before it. */
interface Token {
  readonly text: string;
  readonly wide: boolean;
}

function tokensOf(line: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /\S+/g;
  let end = 0;
  for (let match = pattern.exec(line); match !== null; match = pattern.exec(line)) {
    const space = line.slice(end, match.index);
    tokens.push({ text: match[0], wide: space.includes('\t') || space.length > 1 });
    end = match.index + match[0].length;
  }
  return tokens;
}

/**
 * The index of the token with the last word of a label that ends in token `t`, or -1. The token
 * holds a separator that isn't a scheme's (`http://`) or a query's; before it comes a label word
 * (no `@`, no dotted name), or nothing after a word of its own (`Serveur : …`). `from` is the first
 * token a label may use.
 */
function labelEnd(tokens: readonly Token[], t: number, from: number): number {
  const text = tokens[t]?.text ?? '';
  const at = separatorIndex(text);
  if (at === -1 || text.startsWith('//', at + 1) || QUERY_LINE.test(text)) return -1;
  const before = text.slice(0, at);
  if (LETTER.test(before)) return labelOf(before) === null ? -1 : t;
  if (LETTER_OR_DIGIT.test(before) || t - 1 < from) return -1;
  const word = tokens[t - 1]?.text ?? '';
  return LETTER.test(word) && separatorIndex(word) === -1 ? t - 1 : -1;
}

/** Token `t` is a label with nothing after its separator (`User:`, `User :`). */
function isBareLabel(tokens: readonly Token[], t: number): boolean {
  let end = -1;
  if (labelEnd(tokens, t, t) === t) end = t;
  else if (labelEnd(tokens, t + 1, t) === t) end = t + 1;
  const text = tokens[end]?.text ?? '';
  return end !== -1 && !LETTER_OR_DIGIT.test(text.slice(separatorIndex(text) + 1));
}

/** A word, not decoration: a letter or a digit, and not a list number. */
const isWord = (token: Token): boolean =>
  LETTER_OR_DIGIT.test(token.text) && !LIST_MARK.test(token.text);

/** Decoration, a comma, a tab or several spaces before token `t`: it ends the value before. */
function breakBefore(tokens: readonly Token[], t: number): boolean {
  const token = tokens[t];
  if (token === undefined) return true;
  return (
    token.wide ||
    !isWord(token) ||
    DECORATION_FIRST.test(token.text) ||
    LIST_COMMA.test(tokens[t - 1]?.text ?? '')
  );
}

/** A part of a line, read as a line; `sure` is false when where its value ends is unknown. */
interface Part {
  readonly text: string;
  readonly sure: boolean;
}

/**
 * A line cut where each label starts, so that `User: USER Pass: PASS Host: …` reads as three
 * labelled lines (US-03b). The rule: a value is the one token after its label's separator, even a
 * label word (`Pass: pass:1`) or an address (`http://host.example:8080`), but not a label that ends
 * with its separator (`User:`); the next part starts right after the value, and its label is read
 * as on a line of its own. A value is sure when a break follows it (an emoji, `|`, `-`, `•`, a
 * comma, a tab or several spaces), or when one word comes before the next separator. Otherwise
 * which words are the value's is unknown (in `Pass: PASS Old password: …` the `Old` may be the
 * password's), so the part is unsure: its field holds its first token or no value, and only what
 * both readings give is kept (`parseXtreamPaste`): never guess. A comma that ends a part is the
 * list's.
 */
function splitFields(line: string): Part[] {
  const tokens = tokensOf(line);
  const parts: { readonly start: number; sure: boolean }[] = [];
  let used = -1; // the tokens up to here are a value or hold a separator: no label starts there
  for (let t = 0; t < tokens.length; t += 1) {
    const text = tokens[t]?.text ?? '';
    const last = labelEnd(tokens, t, used + 1);
    if (last === -1) {
      if (separatorIndex(text) !== -1) used = t;
      continue;
    }
    const start = used + 1;
    const previous = parts[parts.length - 1];
    const gap = tokens.slice(start, last + 1).filter(isWord).length;
    if (previous !== undefined && gap > 1 && !breakBefore(tokens, start)) previous.sure = false;
    parts.push({ start, sure: true });
    used = t;
    const at = separatorIndex(text);
    const label = [...tokens.slice(start, t).map((token) => token.text), text.slice(0, at)];
    const words = labelOf(label.join(' '));
    // A sentence, not a label: what follows its separator may start a label.
    if (words === null) continue;
    // The value: the rest of this token, or the next token with a letter or a digit, unless that
    // is a label with nothing after its separator (`Your details: User: USER`), as a label on the
    // next line is never the value either.
    if (LETTER_OR_DIGIT.test(text.slice(at + 1))) continue;
    let value = t + 1;
    while (value < tokens.length && !LETTER_OR_DIGIT.test(tokens[value]?.text ?? '')) value += 1;
    if (isBareLabel(tokens, value)) continue;
    used = value;
    t = value;
  }
  const [first] = parts;
  if (first === undefined || (parts.length === 1 && first.start === 0)) {
    return [{ text: line, sure: true }];
  }
  // The words before the first label are read on their own, as a line would be.
  if (first.start > 0) parts.unshift({ start: 0, sure: true });
  return parts.map(({ start, sure }, k) => {
    const end = parts[k + 1]?.start ?? tokens.length;
    const words = tokens.slice(start, end).map((token) => token.text);
    if (end < tokens.length) words.push((words.pop() ?? '').replace(LIST_COMMA, ''));
    return { text: words.join(' '), sure };
  });
}

/** The one value of a set, or undefined when it has none or several (never guess). */
function single<T>(values: ReadonlySet<T>): T | undefined {
  const [value] = [...values];
  return values.size === 1 ? value : undefined;
}

/** What the `Port:` fields give: no port, one port, or two different ones. */
type Port = number | 'conflict' | undefined;

/** Applies an agreed `Port:` line to a labelled server typed without a port. */
function withPort(server: CleanServerUrl, port: Port) {
  if (port === undefined) return server;
  if (server.explicitPort) return port === server.origin.port ? server : undefined;
  if (port === 'conflict') return undefined;
  const clean = normaliseServerUrl(`${server.baseUrl}:${port}`);
  return clean.ok ? clean.value : undefined;
}

/** What labelled values give, field by field. */
interface Values {
  readonly server: { readonly strong: CleanServerUrl[]; readonly weak: CleanServerUrl[] };
  readonly ports: Set<number>;
  readonly usernames: Set<string>;
  readonly passwords: Set<string>;
}

const noValues = (): Values => ({
  server: { strong: [], weak: [] },
  ports: new Set(),
  usernames: new Set(),
  passwords: new Set(),
});

/**
 * `sure`: what the text gives. `unsure`: what the unsure parts give if their value is their first
 * token (`Pass: PASS Old password: OTHER`: `PASS`, or `PASS Old`, which is no value). An unsure
 * value may be its field's or not, so a field keeps only what every reading gives.
 */
interface Found {
  readonly sure: Values;
  readonly unsure: Values;
}

function readLines(lines: readonly string[]): Found {
  const found: Found = { sure: noValues(), unsure: noValues() };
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
      addAll(found.sure.usernames, query.getAll('username'));
      addAll(found.sure.passwords, query.getAll('password'));
      continue;
    }
    const parts = splitFields(line);
    for (let k = 0; k < parts.length; k += 1) {
      const part = parts[k] ?? { text: '', sure: true };
      const label = readLabel(part.text);
      if (label === null) continue;
      let value = label.value;
      if (value.trim() === '' && k === parts.length - 1) {
        // The value alone on the next non-empty line, if that line isn't a label itself.
        let next = i + 1;
        while (next < lines.length && (lines[next] ?? '').trim() === '') next += 1;
        const candidate = lines[next] ?? '';
        if (readLabel(candidate) !== null || QUERY_LINE.test(candidate.trim())) continue;
        value = candidate;
        i = next;
      }
      if (label.field === 'ignored') continue; // its value, even on the next line, is set aside
      addValue(part.sure ? found.sure : found.unsure, label.field, value);
    }
  }
  return found;
}

/** A labelled value, if it is one token: a server, a port, a username or a password. */
function addValue(values: Values, field: Field, value: string): void {
  const token = oneToken(value);
  if (token === undefined) return;
  if (field === 'username') values.usernames.add(token);
  else if (field === 'password') values.passwords.add(token);
  else if (field === 'port') {
    const port = asciiDigits(token);
    if (/^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535) {
      values.ports.add(Number(port));
    }
  } else {
    const server = cleanServer(token);
    if (server !== undefined) values.server[field === 'server' ? 'strong' : 'weak'].push(server);
  }
}

/**
 * A field's value when it holds the sure values and may hold each unsure one: the one value every
 * reading gives. With no sure value, one reading gives none.
 */
function agreed<T>(sure: ReadonlySet<T>, unsure: ReadonlySet<T>): T | undefined {
  return sure.size === 0 ? undefined : single(new Set([...sure, ...unsure]));
}

const portOf = (ports: ReadonlySet<number>): Port =>
  ports.size === 0 ? undefined : (single(ports) ?? 'conflict');

/** What the `Port:` fields give with none, one or all of the unsure ports: every outcome. */
function portReadings(found: Found): Port[] {
  const { ports } = found.sure;
  const readings = [portOf(ports), portOf(new Set([...ports, ...found.unsure.ports]))];
  for (const port of found.unsure.ports) readings.push(portOf(new Set([...ports, port])));
  return [...new Set(readings)];
}

/** Servers named at one level: labelled `server`, labelled `link`, links in text, an address. */
interface Tier {
  readonly sure: readonly CleanServerUrl[];
  readonly unsure: readonly CleanServerUrl[];
}

/**
 * The first tier that names a server decides; two servers in it: none (never guess). The server
 * is the one every reading gives: without its unsure servers a tier may name none, and then a
 * lower tier decides, which must agree.
 */
function serverOf(tiers: readonly Tier[]): string | undefined {
  const [tier, ...lower] = tiers;
  if (tier === undefined) return undefined;
  const servers = [...tier.sure, ...tier.unsure];
  if (servers.length === 0) return serverOf(lower);
  const baseUrl = single(new Set(servers.map((server) => server.baseUrl)));
  return tier.sure.length > 0 || serverOf(lower) === baseUrl ? baseUrl : undefined;
}

/** What labels give, and the credentials of the servers at `baseUrl`. */
function credentialsOf(
  values: Values,
  servers: readonly CleanServerUrl[],
  baseUrl: string | undefined,
) {
  const usernames = new Set(values.usernames);
  const passwords = new Set(values.passwords);
  for (const server of servers) {
    if (server.baseUrl !== baseUrl) continue; // a link to another host is another account
    if (server.credentials.username !== undefined) usernames.add(server.credentials.username);
    if (server.credentials.password !== undefined) passwords.add(server.credentials.password);
  }
  return { usernames, passwords };
}

interface Reading {
  readonly baseUrl: string | undefined;
  readonly username: string | undefined;
  readonly password: string | undefined;
}

/** What the text gives with one outcome of its `Port:` fields; `unlabelled`: the lower tiers. */
function readWith(found: Found, port: Port, unlabelled: readonly CleanServerUrl[][]): Reading {
  const labelled = (servers: readonly CleanServerUrl[]): CleanServerUrl[] =>
    servers.flatMap((server) => withPort(server, port) ?? []);
  const tiers: Tier[] = [
    { sure: labelled(found.sure.server.strong), unsure: labelled(found.unsure.server.strong) },
    { sure: labelled(found.sure.server.weak), unsure: labelled(found.unsure.server.weak) },
    ...unlabelled.map((servers) => ({ sure: servers, unsure: [] })),
  ];
  const baseUrl = serverOf(tiers);
  const sure = credentialsOf(
    found.sure,
    tiers.flatMap((tier) => tier.sure),
    baseUrl,
  );
  const unsure = credentialsOf(
    found.unsure,
    tiers.flatMap((tier) => tier.unsure),
    baseUrl,
  );
  return {
    baseUrl,
    username: agreed(sure.usernames, unsure.usernames),
    password: agreed(sure.passwords, unsure.passwords),
  };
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

  // Links that carry credentials (US-03 AC1), anywhere in the text.
  const links = linksIn(clean).flatMap((url) => {
    const server = cleanServer(url);
    return server !== undefined && Object.keys(server.credentials).length > 0 ? [server] : [];
  });
  // A server address pasted on its own, with or without credentials.
  const alone = /\s/.test(clean) ? undefined : cleanServer(unwrap(clean));
  const readings = portReadings(found).map((port) =>
    readWith(found, port, [links, alone === undefined ? [] : [alone]]),
  );
  // A field keeps only what every reading gives (never guess).
  const all = (key: keyof Reading) => single(new Set(readings.map((reading) => reading[key])));
  const baseUrl = all('baseUrl');
  const username = all('username');
  const password = all('password');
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
