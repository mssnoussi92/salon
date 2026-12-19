// Lenient readers for loosely typed Xtream JSON (CORE-04b; 03 §3.4.2 adapter rules, research §2.7).
// Every reader takes `unknown` and returns a clean value or `undefined`: numbers come as numbers or
// strings, `""` and `null` mean "no value", `[]` stands for an empty object, IDs become strings.
// Pure: no I/O, nothing logged.

/** A JSON object's fields, read as unknown. */
export type Fields = Readonly<Record<string, unknown>>;

/** Provider IDs: Xtream sends database numbers; letters, `_` and `-` are tolerated, nothing else. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const INTEGER = /^[+-]?\d{1,15}$/;
const DECIMAL = /^[+-]?(?:\d{1,15}(?:\.\d*)?|\.\d+)$/;
/** `2025-12-01`, `2025-12-01 10:00:00`, `2025-12-01T10:00`: the formatted dates some panels send. */
const FORMATTED_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/;
/** Unix seconds before this are milliseconds or garbage (year 5138). */
const MAX_EPOCH_SECONDS = 1e11;
const MS = 1000;

/**
 * The fields of a JSON object; `[]` counts as `{}` (PHP's `json_encode` of an empty array).
 * Anything else, a non-empty array included, has none.
 */
export function fieldsOf(value: unknown): Fields | undefined {
  if (Array.isArray(value)) return value.length === 0 ? {} : undefined;
  // JSON.parse output: an object that is not an array is a plain object of JSON values.
  return typeof value === 'object' && value !== null ? (value as Fields) : undefined;
}

/** Trimmed NFC text; a finite number as its digits; `""`, `null` and anything else → undefined. */
export function readText(value: unknown): string | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : undefined;
  if (typeof value !== 'string') return undefined;
  const text = value.trim().normalize('NFC');
  return text === '' ? undefined : text;
}

/** An ID as a string: `91001` and `"91001"` are the same ID; empty, `null` or odd → undefined. */
export function readId(value: unknown): string | undefined {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
  }
  if (typeof value !== 'string') return undefined;
  const id = value.trim();
  return ID.test(id) ? id : undefined;
}

/** True when `id` could be sent as a `category_id` (US-55 AC1: never an empty one). */
export function isProviderId(id: string): boolean {
  return ID.test(id);
}

/** A whole number from `3`, `"3"` or `" 3 "`; a fraction, `""` or text → undefined. */
export function readInt(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return INTEGER.test(text) ? Number(text) : undefined;
}

/** A whole number that is 0 or more. */
export function readCount(value: unknown): number | undefined {
  const count = readInt(value);
  return count !== undefined && count >= 0 ? count : undefined;
}

/** A decimal number from `7.2` or `"7.2"`; `""` or text → undefined. */
export function readNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return DECIMAL.test(text) ? Number(text) : undefined;
}

/** `1`, `"1"`, `true` → true; `0`, `"0"`, `false` → false; anything else → undefined. */
export function readFlag(value: unknown): boolean | undefined {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return undefined;
}

function formattedDateMs(text: string): number | undefined {
  const match = FORMATTED_DATE.exec(text);
  if (match === null) return undefined;
  // Each group is digits, or absent for the time (midnight).
  const part = (group: number): number => Number(match[group] ?? 0);
  const [y, mo, d, h, mi, s] = [part(1), part(2), part(3), part(4), part(5), part(6)];
  const ms = Date.UTC(y, mo - 1, d, h, mi, s);
  // Date.UTC rolls 2025-02-31 over to March: a date that doesn't round-trip is not a date.
  const back = new Date(ms);
  const sameDay = back.getUTCMonth() === mo - 1 && back.getUTCDate() === d;
  return sameDay && h < 24 && mi < 60 && s < 60 ? ms : undefined;
}

/**
 * Epoch ms from Unix seconds only (`1764547200` or `"1764547200"`): the EPG's `*_timestamp`
 * fields (research §2.7: the formatted times beside them are in the server's local time).
 * `0`, `""`, a formatted date and anything else → undefined.
 */
export function readUnixMs(value: unknown): number | undefined {
  const seconds = readNumber(value);
  return seconds !== undefined && seconds > 0 && seconds < MAX_EPOCH_SECONDS
    ? Math.round(seconds * MS)
    : undefined;
}

/**
 * Epoch ms from Unix seconds (`1764547200` or `"1764547200"`), or from a formatted date
 * (`"2025-12-01 10:00:00"`, research §2.7 "Dates in added"). A formatted date is in the server's
 * local time, which a list doesn't say: it is read as UTC, so it can be off by the server's UTC
 * offset (it only sorts "recently added"). `0`, `""` and anything else → undefined.
 */
export function readEpochMs(value: unknown): number | undefined {
  if (readNumber(value) !== undefined) return readUnixMs(value);
  return typeof value === 'string' ? formattedDateMs(value.trim()) : undefined;
}

/** A release year from `2021`, `"2021"` or the start of a date (`"2021-06-01"`). */
export function readYear(value: unknown): number | undefined {
  const year = readInt(value) ?? readInt(readText(value)?.slice(0, 4));
  return year !== undefined && year >= 1900 && year <= 2100 ? year : undefined;
}

/** Percent-decoded text (`+` as a space); as given when it has a bad `%` escape. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

/** A credential made only of these is compared word by word when it is short. */
const WORD = /^[A-Za-z0-9_-]+$/;
const WORD_SEPARATOR = /[^A-Za-z0-9_-]+/;
/** Shorter credentials match only a whole word, so a user name like `fr` doesn't drop every URL. */
const MIN_SUBSTRING_SECRET = 6;

/**
 * True when `text`, as given or percent-decoded, holds one of `secrets` (03 §3.4.2: "an image URL
 * that contains the account's username or password is dropped"). A short secret made of letters
 * and digits counts only as a whole word (a path segment, a query value), so a short user name
 * doesn't drop every poster; any other secret counts anywhere.
 */
export function holdsSecret(text: string, secrets: readonly string[]): boolean {
  const forms = [text, decoded(text)];
  return secrets.some((secret) => {
    if (secret === '') return false;
    if (secret.length < MIN_SUBSTRING_SECRET && WORD.test(secret)) {
      return forms.some((form) => form.split(WORD_SEPARATOR).includes(secret));
    }
    return forms.some((form) => form.includes(secret));
  });
}

/** Longer image addresses are dropped. */
const MAX_IMAGE_URL_LENGTH = 2048;

/**
 * An image address the app may load and store (03 §3.4.2): `http:` or `https:` only, no user info,
 * no credential of the account anywhere in it. Anything else → undefined (the tile shows initials).
 */
export function readImageUrl(value: unknown, secrets: readonly string[]): string | undefined {
  const text = readText(value);
  if (text === undefined || text.length > MAX_IMAGE_URL_LENGTH) return undefined;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  if (url.username !== '' || url.password !== '') return undefined;
  if (holdsSecret(text, secrets) || holdsSecret(url.href, secrets)) return undefined;
  return url.href;
}

/** The first value the reader accepts, in the order given (duplicate fields, research §2.7). */
export function firstOf<T>(
  read: (value: unknown) => T | undefined,
  values: readonly unknown[],
): T | undefined {
  for (const value of values) {
    const result = read(value);
    if (result !== undefined) return result;
  }
  return undefined;
}
