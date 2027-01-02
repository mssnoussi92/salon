// Branded identifiers and their factories (03 §3.4.1, §5.1; ADR-0007 §2).
// Contract file (CORE-01), owned by the TL (07 §7.1): changed only through a contract PR.
// A branded ID is never built from a raw string outside this file (04 §7.3): values read back
// from storage or from the worker go through the `parse…` functions, which return null when the
// text doesn't have the exact shape; `split…` returns the parts of a key.
// Pure: no I/O and no randomness. The caller passes random bytes, because only the platform has
// `crypto.getRandomValues` (ADR-0013).
import { ITEM_KINDS, SOURCE_TYPES, type ItemKind, type SourceType } from '../catalogue.ts';

declare const brand: unique symbol;
/** A string that only its factory can make. The brand exists at type level only. */
export type Brand<B extends string> = string & { readonly [brand]: B };

/** 16 random bytes in lowercase hex. Survives "replace in place" (03 §5.1). */
export type AccountId = Brand<'AccountId'>;
/** Credential-free source namespace: `type:` + scheme + lowercase host + explicit port, e.g. `xtream:http://provider.example:8080`. */
export type SourceKey = Brand<'SourceKey'>;
/** Library namespace of an account: its SourceKey at creation (03 §5.1, LIB-05). */
export type LibraryKey = Brand<'LibraryKey'>;
/** `${libraryKey}|${kind}|${providerId}`. Stable across account replacements on the same host. */
export type ItemKey = Brand<'ItemKey'>;
/** Server-side HMAC of the search index identity, 32 hex characters (v0.2, ADR-0011 §1). */
export type IndexId = Brand<'IndexId'>;
/**
 * An actor, as the home server names them (ADR-0024 §9.2): the film database's number enciphered with the
 * home server's own key, 32 hex characters. The same person always has the same one, it opens their page
 * after a restart, and it means nothing anywhere else. The number itself never reaches a device.
 */
export type PersonId = Brand<'PersonId'>;
/** 16 random bytes in lowercase hex, created on first run (Later sync, perf log). */
export type DeviceId = Brand<'DeviceId'>;

/** The parts of a SourceKey or LibraryKey. */
export interface SourceOrigin {
  readonly scheme: 'http' | 'https';
  /** Lowercase DNS name, IPv4 literal or bracketed IPv6 literal. Never user info or a path. */
  readonly host: string;
  /** Always explicit: 80 for `http:` and 443 for `https:` when the address has none. */
  readonly port: number;
}

export interface SourceKeyParts extends SourceOrigin {
  readonly type: SourceType;
}

export interface ItemKeyParts {
  readonly libraryKey: LibraryKey;
  readonly kind: ItemKind;
  readonly providerId: string;
}

const HEX_32 = /^[0-9a-f]{32}$/;
const HOST =
  /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*|\[[0-9a-f:.]+\])$/;
const SOURCE_KEY = /^([a-z0-9]+):(https?):\/\/([^/|@\s]+):(\d{1,5})$/;

const isOneOf = <T extends string>(list: readonly T[], value: string): value is T =>
  (list as readonly string[]).includes(value);

function hexOf(bytes: ArrayLike<number>, what: string): string {
  if (bytes.length !== 16) throw new RangeError(`${what}: expected 16 random bytes`);
  let hex = '';
  for (let i = 0; i < 16; i += 1) {
    const byte = bytes[i] ?? -1;
    if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
      throw new RangeError(`${what}: byte ${i} is not 0–255`);
    }
    hex += (byte < 16 ? '0' : '') + byte.toString(16);
  }
  return hex;
}

/** The caller passes `crypto.getRandomValues(new Uint8Array(16))`. Throws RangeError otherwise (a bug). */
export function accountIdFromBytes(bytes: ArrayLike<number>): AccountId {
  return hexOf(bytes, 'accountIdFromBytes') as AccountId; // shape checked by hexOf
}

export function parseAccountId(raw: string): AccountId | null {
  return HEX_32.test(raw) ? (raw as AccountId) : null; // validated just above
}

/** The caller passes `crypto.getRandomValues(new Uint8Array(16))`. Throws RangeError otherwise (a bug). */
export function deviceIdFromBytes(bytes: ArrayLike<number>): DeviceId {
  return hexOf(bytes, 'deviceIdFromBytes') as DeviceId; // shape checked by hexOf
}

export function parseDeviceId(raw: string): DeviceId | null {
  return HEX_32.test(raw) ? (raw as DeviceId) : null; // validated just above
}

/** Index IDs come from the companion (v0.2); the device only stores and sends them back. */
export function parseIndexId(raw: string): IndexId | null {
  return HEX_32.test(raw) ? (raw as IndexId) : null; // validated just above
}

/** They come from the companion too; only it can tell whether one is somebody's. */
export function parsePersonId(raw: string): PersonId | null {
  return HEX_32.test(raw) ? (raw as PersonId) : null; // validated just above
}

/**
 * `type:scheme://host:port`. The host is lower-cased here; anything else that isn't canonical
 * (user info, a path, a port outside 1–65535) throws RangeError: the caller is the source factory,
 * which has already parsed the address (ONB-02), so a bad origin is a bug, not a user error.
 */
export function sourceKeyOf(type: SourceType, origin: SourceOrigin): SourceKey {
  const host = origin.host.toLowerCase();
  if (!isOneOf(SOURCE_TYPES, type)) throw new RangeError('sourceKeyOf: unknown source type');
  if (origin.scheme !== 'http' && origin.scheme !== 'https') {
    throw new RangeError('sourceKeyOf: the scheme must be http or https');
  }
  if (!HOST.test(host)) throw new RangeError('sourceKeyOf: the host is not a plain host name');
  if (!Number.isInteger(origin.port) || origin.port < 1 || origin.port > 65535) {
    throw new RangeError('sourceKeyOf: the port must be 1–65535');
  }
  return `${type}:${origin.scheme}://${host}:${origin.port}` as SourceKey; // built from checked parts
}

/** The parts of a SourceKey (or a LibraryKey, which has the same shape), or null. */
export function splitSourceKey(raw: string): SourceKeyParts | null {
  const m = SOURCE_KEY.exec(raw);
  if (m === null) return null;
  const [, type = '', scheme = '', host = '', port = ''] = m;
  const portNumber = Number(port);
  if (!isOneOf(SOURCE_TYPES, type) || (scheme !== 'http' && scheme !== 'https')) return null;
  if (!HOST.test(host) || portNumber < 1 || portNumber > 65535 || String(portNumber) !== port) {
    return null;
  }
  return { type, scheme, host, port: portNumber };
}

export function parseSourceKey(raw: string): SourceKey | null {
  return splitSourceKey(raw) === null ? null : (raw as SourceKey); // validated just above
}

/** A new account's LibraryKey is its SourceKey (03 §5.1). "Replace in place" keeps the old one. */
export function libraryKeyOf(sourceKey: SourceKey): LibraryKey {
  return sourceKey as string as LibraryKey; // same text, other namespace
}

export function parseLibraryKey(raw: string): LibraryKey | null {
  return splitSourceKey(raw) === null ? null : (raw as LibraryKey); // validated just above
}

/** `${libraryKey}|${kind}|${providerId}`. The provider ID may hold any text except nothing. */
export function itemKeyOf(libraryKey: LibraryKey, kind: ItemKind, providerId: string): ItemKey {
  if (!isOneOf(ITEM_KINDS, kind)) throw new RangeError('itemKeyOf: unknown item kind');
  if (providerId === '') throw new RangeError('itemKeyOf: empty provider ID');
  return `${libraryKey}|${kind}|${providerId}` as ItemKey; // libraryKey holds no '|'
}

/** Splits on the first two `|`: a LibraryKey never contains one, a provider ID may. */
export function splitItemKey(raw: string): ItemKeyParts | null {
  const first = raw.indexOf('|');
  const second = first === -1 ? -1 : raw.indexOf('|', first + 1);
  if (second === -1) return null;
  const libraryKey = parseLibraryKey(raw.slice(0, first));
  const kind = raw.slice(first + 1, second);
  const providerId = raw.slice(second + 1);
  if (libraryKey === null || !isOneOf(ITEM_KINDS, kind) || providerId === '') return null;
  return { libraryKey, kind, providerId };
}

export function parseItemKey(raw: string): ItemKey | null {
  return splitItemKey(raw) === null ? null : (raw as ItemKey); // validated just above
}
