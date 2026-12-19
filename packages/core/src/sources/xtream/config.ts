// The Xtream config, its secrets and its source key (CORE-04a; 03 §3.4.2, §5.1, §5.2, §5.6).
// The split: the account record (`salon-library/accounts`) keeps `XtreamConfig`, which is only
// the server address; the user name and password go to the SecretStore, and nowhere else.
import {
  sourceKeyOf,
  type FieldError,
  type FieldErrorCode,
  type Result,
  type SourceKey,
} from '../../domain/index.ts';
import { CONTROL_CHARACTER, normaliseServerUrl, trimInvisible } from './server-url.ts';

/** `Account.config` for `sourceType: 'xtream'` (03 §5.2). Credential-free by construction. */
export interface XtreamConfig {
  /** `scheme://host[:port]`, as `normaliseServerUrl` makes it. */
  readonly baseUrl: string;
}

/** What the SecretStore keeps for an Xtream account (a `SourceSecrets` with both fields). */
export interface XtreamSecrets {
  readonly username: string;
  readonly password: string;
}

/** The two halves of a filled-in login form. */
export interface XtreamAccountParts {
  readonly config: XtreamConfig;
  readonly secrets: XtreamSecrets;
}

/** Longer user names or passwords are refused with `too-long`. */
export const MAX_CREDENTIAL_LENGTH = 256;

/** The fields of a form-like object; anything else has none, so every field is `required`. */
const fieldsOf = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>) // a plain object: its fields are read as unknown
    : {};

function checkBaseUrl(value: unknown): Result<XtreamConfig, FieldErrorCode> {
  if (value === undefined || value === null) return { ok: false, error: 'required' };
  if (typeof value !== 'string') return { ok: false, error: 'invalid' };
  const clean = normaliseServerUrl(value);
  return clean.ok ? { ok: true, value: { baseUrl: clean.value.baseUrl } } : clean;
}

/**
 * A user name or password as the provider gets it: spaces and invisible characters at either
 * end removed (pasted text brings them), nothing else changed.
 */
function checkCredential(value: unknown): Result<string, FieldErrorCode> {
  if (value === undefined || value === null) return { ok: false, error: 'required' };
  if (typeof value !== 'string') return { ok: false, error: 'invalid' };
  const clean = trimInvisible(value);
  if (clean === '') return { ok: false, error: 'required' };
  if (clean.length > MAX_CREDENTIAL_LENGTH) return { ok: false, error: 'too-long' };
  if (CONTROL_CHARACTER.test(clean)) return { ok: false, error: 'invalid' };
  return { ok: true, value: clean };
}

/**
 * `SourceFactory.parseConfig` (ONB-02): the form's server field, an import or a handoff, as
 * `{ baseUrl }`. Anything else in the input, credentials included, is left out of the config.
 */
export function parseXtreamConfig(input: unknown): Result<XtreamConfig, readonly FieldError[]> {
  const baseUrl = checkBaseUrl(fieldsOf(input)['baseUrl']);
  return baseUrl.ok ? baseUrl : { ok: false, error: [{ field: 'baseUrl', code: baseUrl.error }] };
}

/**
 * The login form `{ baseUrl, username, password }` split into the record's config and the
 * SecretStore's secrets. Every refused field is named, in form order (US-02 AC4).
 */
export function splitXtreamAccount(
  input: unknown,
): Result<XtreamAccountParts, readonly FieldError[]> {
  const form = fieldsOf(input);
  const baseUrl = checkBaseUrl(form['baseUrl']);
  const username = checkCredential(form['username']);
  const password = checkCredential(form['password']);
  if (baseUrl.ok && username.ok && password.ok) {
    return {
      ok: true,
      value: {
        config: baseUrl.value,
        secrets: { username: username.value, password: password.value },
      },
    };
  }
  const errors: FieldError[] = [];
  if (!baseUrl.ok) errors.push({ field: 'baseUrl', code: baseUrl.error });
  if (!username.ok) errors.push({ field: 'username', code: username.error });
  if (!password.ok) errors.push({ field: 'password', code: password.error });
  return { ok: false, error: errors };
}

/**
 * `SourceFactory.sourceKey`: `xtream:` + scheme + host + explicit port, e.g.
 * `xtream:http://provider.example:8080` (03 §5.1). Built from scheme, host and port alone (a path
 * or user info in the address is dropped), so it never holds a credential. An address that
 * `parseXtreamConfig` would refuse throws RangeError: the caller skipped parseConfig (a bug).
 */
export function xtreamSourceKey(config: XtreamConfig): SourceKey {
  const clean = normaliseServerUrl(config.baseUrl);
  if (!clean.ok) throw new RangeError('xtreamSourceKey: the config was not parsed');
  return sourceKeyOf('xtream', clean.value.origin);
}
