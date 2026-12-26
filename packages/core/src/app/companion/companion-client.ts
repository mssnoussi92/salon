// The CompanionClient, lite (CORE-12; ADR-0003 (b), ADR-0010 §1–2; 03 §3.4.8, §4.1, §6.2).
// v0.1 has no companion: Caddy answers 404 for every `/api/*` path. This client asks
// `GET <base>/capabilities` and keeps the answer in a read-only store, which the features that need
// the companion read through `requires.server` (03 §3.4.9, from v0.2):
// - a 2xx whose body is JSON and validates (`ServerCapabilitiesSchema`): the capabilities, unknown
//   keys dropped, another `apiVersion` refused (03 §5.7);
// - a 404 (v0.1), another status, a network error, a timeout (2 s, which the transport enforces
//   over the whole exchange, body included), a body too large, not JSON or not valid: null, "no
//   companion", and every feature that requires it stays hidden.
// It never asks by itself (ADR-0003: no re-probe in the background). The composition root asks once,
// after the first paint, never awaited, so it can't delay the first screen; while the answer is
// null, Search asks again as long as it is open (CORE-16, `AccountIndexes`; 03 §6.2), because the
// companion may just have been starting again. Never two at a time, and never once it has said what
// it can do. The request is a bare same-origin GET (no header, no body, no query),
// and the fetch transport sends no cookie and no Referer: no credential and no account data ever
// goes to the companion from here. Logs carry the outcome, the HTTP status, the error code and the
// failing schema paths, never the body.
// The schema check (Valibot) is imported only when a body arrives: on the web a lazy chunk, which
// v0.1's 404 never downloads.
// The port's other two parts aren't made here, and this client's type says so (CORE-01c, CORE-01e):
// both bring Valibot, so each is in the lazy chunk of what uses it. `handoff` is
// `createHandoffCalls` (../handoff, CORE-17); `index` is `createIndexCalls` (./index-calls.ts).
import { toAppError } from '../../domain/index.ts';
import { writable } from '../../ports/store.ts';
import type {
  CompanionClient,
  HttpRequest,
  HttpTransport,
  LogFields,
  Logger,
  ReadableStore,
  ServerCapabilities,
} from '../../ports/index.ts';
import type { parseCapabilities } from './capabilities-body.ts';

/** 03 §6.2: the companion's `/capabilities`, 2 s for the whole exchange. */
export const CAPABILITIES_TIMEOUT_MS = 2_000;
/** The answer is about 300 B; anything this large isn't one (ADR-0004 §7's guard, reused). */
export const CAPABILITIES_MAX_BYTES = 16_000;

export interface CompanionClientDeps {
  /** The platform's transport (the web: browser fetch on the main thread), not the worker's scheduler. */
  readonly http: HttpTransport;
  /** `Platform.companionBaseUrl()`: same-origin `/api/v1` on the web; null: none, nothing asked. */
  readonly baseUrl: string | null;
  readonly log: Logger;
}

/** The port's capabilities, without its calls, plus what the composition root drives. */
export interface CompanionClientLite extends Pick<CompanionClient, 'capabilities'> {
  /**
   * The last ask got no answer, or an error: a home server is expected here and doesn't answer
   * (Welcome's Try again, 05 §4.1). A 404 is an answer: this home has no companion. False until an
   * ask has ended.
   */
  readonly silent: ReadableStore<boolean>;
  /**
   * Asks `/capabilities`, unless they are known; a call while one is asked shares it. It resolves
   * once the answer is in `capabilities` (null for "no companion") and never rejects. The root calls
   * it once and doesn't await it; then it is Search's (`AccountIndexesDeps.askCapabilities`).
   */
  start(): Promise<void>;
  /** Aborts an ask still running; its answer is dropped. */
  dispose(): void;
}

/** The features a companion turned on, for the log: `handoff searchIndex`. */
function featuresOn(capabilities: ServerCapabilities): string {
  const { features } = capabilities;
  return (Object.keys(features) as (keyof typeof features)[])
    .filter((name) => features[name])
    .join(' ');
}

export function createCompanionClient(deps: CompanionClientDeps): CompanionClientLite {
  const { http, baseUrl, log } = deps;
  const capabilities = writable<ServerCapabilities | null>(null);
  const silent = writable(false);
  /** The ask that runs, or ran last, got a 404. */
  let none = false;
  const controller = new AbortController();
  let asking: Promise<void> | null = null;
  let lastLine = '';

  /** Not the same line again: Search asks every 30 s, and the log keeps its last lines only. */
  function note(level: 'info' | 'warn', message: string, fields?: LogFields): void {
    const line = JSON.stringify([message, fields]);
    if (line === lastLine) return;
    lastLine = line;
    log[level](message, fields);
  }

  /** The body's text, or null (logged) when the answer isn't one: no companion. */
  async function fetchBody(base: string): Promise<string | null> {
    none = false;
    const request: HttpRequest = {
      url: `${base.replace(/\/+$/, '')}/capabilities`,
      method: 'GET',
      timeoutMs: CAPABILITIES_TIMEOUT_MS,
      maxBytes: CAPABILITIES_MAX_BYTES,
      signal: controller.signal,
      priority: 'background',
      retry: 'never',
      endpoint: 'capabilities',
      op: 'probe-companion',
    };
    try {
      const response = await http.send(request);
      const { status } = response;
      if (status === 404) {
        none = true;
        note('info', 'companion: none', { status });
        return null;
      }
      if (status < 200 || status > 299) {
        note('warn', 'companion: unavailable', { status });
        return null;
      }
      return await response.text();
    } catch (caught) {
      if (!controller.signal.aborted) {
        const { code, details } = toAppError(caught, 'probe-companion');
        note('warn', 'companion: unreachable', { code, details });
      }
      return null;
    }
  }

  /** What the companion says it can do, or null (logged) for "no companion". */
  async function ask(base: string): Promise<ServerCapabilities | null> {
    const text = await fetchBody(base);
    if (text === null) return null;
    let body: unknown;
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      note('warn', 'companion: the capabilities are not JSON');
      return null;
    }
    let check: typeof parseCapabilities;
    try {
      check = (await import('./capabilities-body.ts')).parseCapabilities;
    } catch {
      note('warn', 'companion: the capabilities check did not load');
      return null;
    }
    const parsed = check(body);
    if (!parsed.ok) {
      // The schema's paths only (`features.handoff`), never a value from the body.
      note('warn', 'companion: the capabilities are not valid', {
        paths: parsed.error.slice(0, 4).join(' '),
      });
      return null;
    }
    note('info', 'companion: present', {
      buildId: parsed.value.buildId,
      features: featuresOn(parsed.value),
    });
    return parsed.value;
  }

  return {
    // Read-only: only the answer sets it.
    capabilities: {
      get: () => capabilities.get(),
      subscribe: (listener) => capabilities.subscribe(listener),
    },
    silent: { get: () => silent.get(), subscribe: (listener) => silent.subscribe(listener) },
    start() {
      if (asking !== null) return asking;
      if (baseUrl === null || controller.signal.aborted || capabilities.get() !== null) {
        return Promise.resolve();
      }
      asking = ask(baseUrl).then((answer) => {
        asking = null;
        if (controller.signal.aborted) return;
        capabilities.set(answer);
        silent.set(answer === null && !none);
      });
      return asking;
    },
    dispose() {
      controller.abort();
    },
  };
}
