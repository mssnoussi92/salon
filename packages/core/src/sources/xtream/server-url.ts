// Server address clean-up for the Xtream login form and smart paste (CORE-04a; ONB-02, US-02;
// 03 §7.5). Pure: no I/O. What people type or paste as the server becomes `scheme://host[:port]`;
// a path, a query, a fragment and embedded credentials are removed, and the credentials found on
// the way are handed back for the form fields, never kept in the address.
import {
  sourceKeyOf,
  type FieldErrorCode,
  type Result,
  type SourceOrigin,
} from '../../domain/index.ts';

/** Longer server input is refused with `too-long` (a get.php link is a few hundred characters). */
export const MAX_SERVER_INPUT_LENGTH = 2048;

/**
 * What the clean-up changed, in this order: the hint under the field words it (05 §4.2). Spelling
 * a browser fixes the same way is not listed: mistyped slashes after `http:`, a leading zero in
 * the port, an international host name written out as `xn--`, a compressed IPv6 address.
 */
export const SERVER_URL_CHANGES = [
  'trimmed',
  'scheme-added',
  'lowercased',
  'credentials-removed',
  'path-removed',
  'trailing-slash-removed',
  'default-port-removed',
] as const;
export type ServerUrlChange = (typeof SERVER_URL_CHANGES)[number];

/** Credentials found in an address: for the form fields only (03 §7.5). */
export interface FoundCredentials {
  readonly username?: string;
  readonly password?: string;
}

export interface CleanServerUrl {
  /** `scheme://host[:port]`: no path, query, credentials or trailing slash; no default port. */
  readonly baseUrl: string;
  /** Lowercase host and an explicit port, as `sourceKeyOf` takes it. */
  readonly origin: SourceOrigin;
  readonly changes: readonly ServerUrlChange[];
  /** From the user info, the `username=` and `password=` parameters, or a stream path. */
  readonly credentials: FoundCredentials;
  /**
   * The address is `https:`. Kept as typed (US-02 AC3), but providers answer over plain HTTP
   * (ADR-0013), so the form may warn. UNVERIFIED that any provider answers on HTTPS.
   */
  readonly https: boolean;
  /** A port was typed (even the default one). Smart paste applies a `Port:` line only without one. */
  readonly explicitPort: boolean;
}

/**
 * Invisible characters that pasted text carries, as code point ranges: the soft hyphen, the Arabic
 * letter mark, zero-width characters, and the bidi marks, embeddings and isolates around Latin
 * runs in Arabic messages. Code points, not a regex literal, so the source holds no invisible text.
 */
const INVISIBLE_RANGES: readonly (readonly [number, number])[] = [
  [0x00ad, 0x00ad],
  [0x061c, 0x061c],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
];

function isInvisible(char: string): boolean {
  const code = char.charCodeAt(0);
  return INVISIBLE_RANGES.some(([from, to]) => code >= from && code <= to);
}

/** Removes the invisible characters everywhere (an address never holds one). */
export function stripInvisible(text: string): string {
  let out = '';
  for (const char of text) if (!isInvisible(char)) out += char;
  return out;
}

/** Removes spaces and invisible characters at both ends only (a password may hold a space). */
export function trimInvisible(text: string): string {
  const blank = (char: string): boolean => isInvisible(char) || char.trim() === '';
  let start = 0;
  let end = text.length;
  while (start < end && blank(text.charAt(start))) start += 1;
  while (end > start && blank(text.charAt(end - 1))) end -= 1;
  return text.slice(start, end);
}

const SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i;
/**
 * `http://host`, and the slashes mistyped as a browser forgives them: `http:/host`, `http:host`,
 * `http:\\host`, `http:///host`. Tried before SCHEME, so every slash goes.
 */
const LOOSE_HTTP_SCHEME = /^(https?):[/\\]*/i;
/** A control character: never part of an address, a user name or a password. */
export const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
const DEFAULT_PORT = { http: 80, https: 443 } as const;
/** The stream paths of US-03 AC1 (c): `/live/USER/PASS/1234.ts`, `/movie/…`, `/series/…`. */
const STREAM_KINDS = ['live', 'movie', 'series'];
const STREAM_FILE = /^\d+(?:\.[a-z0-9]{1,5})?$/i;
const IPV4 = /^\d+\.\d+\.\d+\.\d+$/;
const ASCII = /^[\x20-\x7e]*$/;

const fail = (error: FieldErrorCode): Result<CleanServerUrl, FieldErrorCode> => ({
  ok: false,
  error,
});

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text; // a stray '%': keep the text as typed
  }
}

/**
 * Credentials the address carries, and whether it carried any (`carried`, even when a field was
 * dropped). A field found twice with two values is dropped: the form shows it empty rather than
 * guess (US-03 AC2). That includes a parameter given twice (`username=USER&username=OTHER`), and a
 * Markdown link `[URL](URL)` read as one address, whose second `password=` disagrees with its
 * first.
 */
function findCredentials(
  userinfo: string | undefined,
  tail: string,
): { readonly credentials: FoundCredentials; readonly carried: boolean } {
  const usernames = new Set<string>();
  const passwords = new Set<string>();
  let carried = userinfo !== undefined;
  const add = (set: Set<string>, value: string): void => {
    if (value === '') return;
    set.add(value);
    carried = true;
  };
  if (userinfo !== undefined) {
    const colon = userinfo.indexOf(':');
    add(usernames, decode(colon === -1 ? userinfo : userinfo.slice(0, colon)));
    if (colon !== -1) add(passwords, decode(userinfo.slice(colon + 1)));
  }
  const hash = tail.indexOf('#');
  const beforeHash = hash === -1 ? tail : tail.slice(0, hash);
  const question = beforeHash.indexOf('?');
  const path = question === -1 ? beforeHash : beforeHash.slice(0, question);
  if (question !== -1) {
    // A link copied out of an e-mail can keep its HTML escape: `?username=USER&amp;password=PASS`.
    const query = new URLSearchParams(beforeHash.slice(question + 1).replace(/&amp;/g, '&'));
    for (const value of query.getAll('username')) add(usernames, value);
    for (const value of query.getAll('password')) add(passwords, value);
  }
  const segments = path.split(/[/\\]+/).filter((segment) => segment !== '');
  const [kind, user, pass, file] = segments;
  if (
    segments.length === 4 &&
    kind !== undefined &&
    STREAM_KINDS.includes(kind.toLowerCase()) &&
    user !== undefined &&
    pass !== undefined &&
    file !== undefined &&
    STREAM_FILE.test(file)
  ) {
    add(usernames, decode(user));
    add(passwords, decode(pass));
  }
  const [username] = usernames.size === 1 ? [...usernames] : [];
  const [password] = passwords.size === 1 ? [...passwords] : [];
  return {
    credentials: {
      ...(username === undefined ? {} : { username }),
      ...(password === undefined ? {} : { password }),
    },
    carried,
  };
}

/** The host as typed and the port text after it (`undefined`: no colon), IPv6 brackets kept. */
function splitHostPort(hostPort: string): { host: string; port: string | undefined } {
  const close = hostPort.startsWith('[') ? hostPort.indexOf(']') : -1;
  const colon = hostPort.indexOf(':', close === -1 ? 0 : close);
  return colon === -1
    ? { host: hostPort, port: undefined }
    : { host: hostPort.slice(0, colon), port: hostPort.slice(colon + 1) };
}

/**
 * The 03 §7.5 clean-up. `required` for nothing but spaces, `too-long` past
 * MAX_SERVER_INPUT_LENGTH, `invalid` for another scheme or an address that isn't a plain host
 * with an optional port. The result always makes a valid `sourceKey`.
 */
export function normaliseServerUrl(input: string): Result<CleanServerUrl, FieldErrorCode> {
  if (input.length > MAX_SERVER_INPUT_LENGTH) return fail('too-long');
  const changes = new Set<ServerUrlChange>();
  const text = stripInvisible(input).trim();
  if (text === '') return fail('required');
  if (text !== input) changes.add('trimmed');

  const scheme = LOOSE_HTTP_SCHEME.exec(text) ?? SCHEME.exec(text);
  const typedScheme = scheme?.[1] ?? 'http';
  if (scheme === null) changes.add('scheme-added');
  const protocol = typedScheme.toLowerCase();
  if (protocol !== 'http' && protocol !== 'https') return fail('invalid');
  if (typedScheme !== protocol) changes.add('lowercased');

  // The authority ends where a browser ends it for http(s): at the first / \ ? or #.
  const rest = scheme === null ? text.replace(/^\/\//, '') : text.slice(scheme[0].length);
  const end = rest.search(/[/\\?#]/);
  const authority = end === -1 ? rest : rest.slice(0, end);
  const tail = end === -1 ? '' : rest.slice(end);
  const at = authority.lastIndexOf('@');
  const userinfo = at === -1 ? undefined : authority.slice(0, at);
  const hostPort = authority.slice(at + 1);
  // The URL parser drops tabs and line breaks inside a host: refuse them instead of joining.
  if (/\s/.test(hostPort) || CONTROL_CHARACTER.test(hostPort)) return fail('invalid');
  const typed = splitHostPort(hostPort);

  let url: URL;
  try {
    url = new URL(`${protocol}://${hostPort}`);
  } catch {
    return fail('invalid');
  }
  const host = url.hostname;
  const typedHost = typed.host.toLowerCase();
  // The URL parser reads `8080` or `0x7f.1` as an IPv4 address and decodes `%2e`: refuse a host
  // it rewrote, except the IDN and IPv6 forms it only spells out.
  if (host !== typedHost && ASCII.test(typedHost) && !typedHost.startsWith('[')) {
    return fail('invalid');
  }
  if (IPV4.test(host) && host !== typedHost) return fail('invalid');
  if (typed.host !== typedHost) changes.add('lowercased');

  // `credentials-removed` also when a disagreement dropped them: they left the address all the same.
  const { credentials, carried } = findCredentials(userinfo, tail);
  if (carried) changes.add('credentials-removed');
  if (/^[/\\]+$/.test(tail)) changes.add('trailing-slash-removed');
  else if (tail !== '') changes.add('path-removed');
  if (typed.port !== undefined && url.port === '') changes.add('default-port-removed');

  const origin: SourceOrigin = {
    scheme: protocol,
    host,
    port: url.port === '' ? DEFAULT_PORT[protocol] : Number(url.port),
  };
  try {
    sourceKeyOf('xtream', origin); // the one place that says what a valid origin is
  } catch {
    return fail('invalid'); // port 0, an underscore or a trailing dot in the host, …
  }
  return {
    ok: true,
    value: {
      baseUrl: `${protocol}://${url.host}`,
      origin,
      changes: SERVER_URL_CHANGES.filter((change) => changes.has(change)),
      credentials,
      https: protocol === 'https',
      explicitPort: typed.port !== undefined && typed.port !== '',
    },
  };
}
