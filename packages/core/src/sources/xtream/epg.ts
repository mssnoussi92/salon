// Now/next from `get_short_epg` (CORE-04c; EPG-01, US-23; 03 §3.4.2; research §2.3, §2.7; docs/09
// §2.4, G0-6). Titles and descriptions arrive in base64: decoded to bytes, then to UTF-8 with
// TextDecoder (`atob` alone garbles accents, and the core has no DOM); the raw text stays when it
// isn't base64 or doesn't decode to readable text. Times come only from the `*_timestamp` fields
// (Unix seconds): `start` and `end` are in the server's local time. Pure: the provider sends the
// request, knows the server's time and logs what was skipped.
import type { OperationId, Programme } from '../../domain/index.ts';
import { accountBlockFailure } from './account.ts';
import { notXtream } from './answer.ts';
import { indexedEntries } from './lists.ts';
import { fieldsOf, readText, readUnixMs } from './values.ts';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Standard base64 with its padding, as PHP's `base64_encode` writes it. */
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
/** More control characters than this share of the text: not text (03 §3.4.2 "mostly"). */
const MAX_CONTROL_SHARE = 0.1;

/** The bytes of a base64 text; undefined when it isn't base64. */
function base64Bytes(text: string): Uint8Array | undefined {
  if (text === '' || !BASE64.test(text)) return undefined;
  const digits = text.replace(/=+$/, '');
  const bytes = new Uint8Array(Math.floor((digits.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let at = 0;
  for (let i = 0; i < digits.length; i += 1) {
    buffer = (buffer << 6) | ALPHABET.indexOf(digits.charAt(i));
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[at] = (buffer >> bits) & 0xff;
      at += 1;
      buffer &= (1 << bits) - 1;
    }
  }
  return bytes;
}

/** C0 and C1 controls, except tab and line breaks. */
function isControl(code: number): boolean {
  if (code < 0x20) return code !== 0x09 && code !== 0x0a && code !== 0x0d;
  return code >= 0x7f && code < 0xa0;
}

let utf8: TextDecoder | undefined;

/** UTF-8 text of `bytes`; undefined when they aren't UTF-8. */
function utf8Text(bytes: Uint8Array): string | undefined {
  if (utf8 === undefined) utf8 = new TextDecoder('utf-8', { fatal: true });
  try {
    return utf8.decode(bytes);
  } catch {
    return undefined;
  }
}

/**
 * An EPG title or description: the UTF-8 text its base64 encodes, without control characters.
 * The raw text when it isn't base64, isn't UTF-8 once decoded, or decodes to more than 10 %
 * control characters (a plain word such as `Film` is valid base64 for bytes that aren't text).
 * `""`, `null` and text that decodes to blanks → undefined.
 */
export function readEpgText(value: unknown): string | undefined {
  const raw = readText(value);
  if (raw === undefined) return undefined;
  const bytes = base64Bytes(raw);
  const text = bytes === undefined ? undefined : utf8Text(bytes);
  if (text === undefined) return raw;
  let controls = 0;
  let kept = '';
  for (let i = 0; i < text.length; i += 1) {
    if (isControl(text.charCodeAt(i))) controls += 1;
    else kept += text.charAt(i);
  }
  return controls > text.length * MAX_CONTROL_SHARE ? raw : readText(kept);
}

/**
 * The listings of a `get_short_epg` answer (`{"epg_listings": [...]}`). An empty answer (`[]`,
 * `{}`, no or `null` listings) has none: not an error, the channel just shows no programme (G0-6).
 * The account block is its failure; another shape is NOT_XTREAM.
 */
export function epgEntries(body: unknown, op: OperationId): readonly unknown[] {
  // `[]` reads as `{}`; a non-empty array or a scalar has no fields.
  const fields = fieldsOf(body);
  if (fields === undefined) throw notXtream(op, 'shape');
  if ('user_info' in fields) throw accountBlockFailure(fields, op);
  if (!('epg_listings' in fields)) {
    if (Object.keys(fields).length === 0) return [];
    throw notXtream(op, 'shape');
  }
  const listings = fields['epg_listings'];
  if (listings === null) return [];
  const entries = indexedEntries(listings);
  if (entries === undefined) throw notXtream(op, 'shape');
  return entries;
}

/** One listing, or undefined when it is broken: no title, or no valid start and stop timestamps. */
export function readProgramme(entry: unknown, channelId: string): Programme | undefined {
  const fields = Array.isArray(entry) ? undefined : fieldsOf(entry);
  const title = readEpgText(fields?.['title']);
  const start = readUnixMs(fields?.['start_timestamp']);
  const end = readUnixMs(fields?.['stop_timestamp']);
  if (title === undefined || start === undefined || end === undefined || end <= start) {
    return undefined;
  }
  const description = readEpgText(fields?.['description']);
  return description === undefined
    ? { channelId, title, start, end }
    : { channelId, title, description, start, end };
}

export interface ProgrammesRead {
  /** By start time, without the programmes that ended before `serverNow`. */
  readonly programmes: Programme[];
  readonly entries: number;
  /** Broken listings (`DATA_PARTIAL`); ended ones are not counted. */
  readonly skipped: number;
}

/**
 * The programmes of channel `channelId` (its `ItemSummary.id`) still on or to come at `serverNow`
 * (epoch ms, the server's time as the provider knows it), by start time.
 */
export function readProgrammes(
  entries: readonly unknown[],
  channelId: string,
  serverNow: number,
): ProgrammesRead {
  const valid: Programme[] = [];
  for (const entry of entries) {
    const programme = readProgramme(entry, channelId);
    if (programme !== undefined) valid.push(programme);
  }
  const programmes = valid.filter((p) => p.end > serverNow).sort((a, b) => a.start - b.start);
  return { programmes, entries: entries.length, skipped: entries.length - valid.length };
}
