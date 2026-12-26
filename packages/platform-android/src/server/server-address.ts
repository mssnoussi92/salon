// Where the home server is (AND-03; ADR-0021 §3.4): the person types it, the first time a feature needs
// it. Salon has none of its own to propose (AGENTS.md rules 1 and 2), and works without.
// - What is typed is an origin: `http` or `https`, a host, a port. Nothing else goes through: no login,
//   no path, no question. Without a scheme it is `http`, as the household's server is (ADR-0013).
// - It is kept only once it has answered `/api/v1/capabilities` as a Salon server does.
// - The page's parts read it as they are made, so a new address counts from the next start: who keeps
//   one loads the page again.
// An address is never logged (rule 2: it says where the household lives).
import { toAppError } from '@salon/core/domain';
import type { HttpTransport } from '@salon/core/ports';
import { ServerCapabilitiesSchema, parseWith } from '@salon/core/schemas';

const API = '/api/v1';
/** Twice the 2 s of the companion's own ask (03 §6.2): a person waits for this one. */
const CHECK_TIMEOUT_MS = 4_000;
const CHECK_MAX_BYTES = 16_000;
const SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;

/** The origin (`http://host:port`), or null: not an address, or more than one. */
export function parseServerAddress(typed: string): string | null {
  const text = typed.trim();
  if (text === '' || /[\s\\]/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(SCHEME.test(text) ? text : `http://${text}`);
  } catch {
    return null;
  }
  const { protocol, host, username, password, pathname, search, hash } = url;
  if (protocol !== 'http:' && protocol !== 'https:') return null;
  if (host === '' || username !== '' || password !== '') return null;
  if (pathname !== '/' || search !== '' || hash !== '') return null;
  return `${protocol}//${host}`;
}

/** Why an address that was asked isn't kept. */
type Wrong =
  /** Something answers there, and it isn't a Salon server that this app can use. */
  'not-salon' | 'offline' | 'unreachable';

export type ServerCheck =
  | Wrong
  /** It counts from the next start. */
  | 'kept'
  | 'not-an-address'
  /** It answered, and this device didn't keep it. */
  | 'not-kept';

export interface ServerAddressDeps {
  readonly http: HttpTransport;
  /** Where this device keeps it. `write` says whether it did; undefined forgets. */
  readonly kept: {
    read(): unknown;
    write(origin: string | undefined): boolean;
  };
}

export interface ServerAddress {
  /** For the person's own eyes, or null. */
  origin(): string | null;
  /** `Platform.companionBaseUrl()`: null without a server, and then nothing is asked. */
  companionBaseUrl(): string | null;
  /** Checks what was typed, and keeps it when a Salon server answers. Never rejects. */
  use(typed: string, signal?: AbortSignal): Promise<ServerCheck>;
  forget(): boolean;
}

export function createServerAddress(deps: ServerAddressDeps): ServerAddress {
  const { http, kept } = deps;

  function origin(): string | null {
    const value = kept.read();
    // Read as if it were typed: another build may have written it.
    return typeof value === 'string' ? parseServerAddress(value) : null;
  }

  async function check(server: string, signal: AbortSignal | undefined): Promise<Wrong | null> {
    let text: string;
    try {
      const response = await http.send({
        url: `${server}${API}/capabilities`,
        timeoutMs: CHECK_TIMEOUT_MS,
        maxBytes: CHECK_MAX_BYTES,
        ...(signal === undefined ? {} : { signal }),
        priority: 'user',
        retry: 'never',
        endpoint: 'capabilities',
        op: 'probe-companion',
      });
      text = await response.text();
      // A redirect to another place: that one would be the address to type.
      if (response.status !== 200 || !response.finalUrl.startsWith(`${server}/`)) {
        return 'not-salon';
      }
    } catch (caught) {
      const { code } = toAppError(caught, 'probe-companion');
      if (code === 'DEVICE_OFFLINE') return 'offline';
      return code === 'CATEGORY_TOO_LARGE' ? 'not-salon' : 'unreachable';
    }
    try {
      return parseWith(ServerCapabilitiesSchema, JSON.parse(text)).ok ? null : 'not-salon';
    } catch {
      return 'not-salon';
    }
  }

  return {
    origin,
    companionBaseUrl() {
      const server = origin();
      return server === null ? null : `${server}${API}`;
    },
    async use(typed, signal) {
      const server = parseServerAddress(typed);
      if (server === null) return 'not-an-address';
      const wrong = await check(server, signal);
      if (wrong !== null) return wrong;
      // Given up while the answer came: nothing changes behind the person's back.
      if (signal?.aborted === true) return 'unreachable';
      return kept.write(server) ? 'kept' : 'not-kept';
    },
    forget: () => kept.write(undefined),
  };
}
