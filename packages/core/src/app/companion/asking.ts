// One question to the companion, once, and its answer read (03 §6.2): what the index's calls
// (./index-calls.ts) and the actors' (./people-calls.ts) share. Nothing here retries or logs, and an
// error names fields, never values.
import { fail, type OperationId, type Result } from '../../domain/index.ts';
import type { HttpRequest, HttpResponse, HttpTransport } from '../../ports/index.ts';
import { jsonOf, unanswered } from './answers.ts';

const OP: OperationId = 'search';
/** For an answer that waits for the film database, which has 10 s of the home server's (ADR-0024 §9.2). */
export const FILM_DATABASE_TIMEOUT_MS = 12_000;

export interface AskingDeps {
  /** The platform's transport on the main thread, as CORE-12's client. */
  readonly http: Pick<HttpTransport, 'send'>;
  /** `Platform.companionBaseUrl()`: same-origin `/api/v1` on the web. */
  readonly baseUrl: string;
}

export type Question = Pick<
  HttpRequest,
  'url' | 'method' | 'headers' | 'body' | 'endpoint' | 'signal'
>;
export type Guards = Pick<HttpRequest, 'timeoutMs' | 'maxBytes'>;
export type Parse<T> = (body: unknown) => Result<T, readonly string[]>;

export interface Asking {
  /** The companion takes JSON only (its CSRF guard). */
  readonly post: (path: string, body: unknown, endpoint: string) => Question;
  readonly get: (path: string, endpoint: string) => Question;
  /**
   * A 2xx answer. Every other end rejects with `COMPANION_UNAVAILABLE`, and with `httpStatus` when
   * something answered; a device that knows it is offline says `DEVICE_OFFLINE`.
   */
  readonly ask: (question: Question, guards: Guards) => Promise<HttpResponse>;
  readonly read: <T>(response: HttpResponse, parse: Parse<T>) => Promise<T>;
}

export function createAsking(deps: AskingDeps): Asking {
  const base = deps.baseUrl.replace(/\/+$/, '');
  return {
    post: (path, body, endpoint) => ({
      url: `${base}${path}`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      endpoint,
    }),
    get: (path, endpoint) => ({ url: `${base}${path}`, method: 'GET', endpoint }),
    async ask(question, guards) {
      let response: HttpResponse;
      try {
        response = await deps.http.send({
          ...question,
          ...guards,
          priority: 'user',
          retry: 'never',
          op: OP,
        });
      } catch (caught) {
        throw unanswered(caught, OP);
      }
      const { status: httpStatus, retryAfterMs } = response;
      if (httpStatus >= 200 && httpStatus <= 299) return response;
      throw fail('COMPANION_UNAVAILABLE', OP, {
        httpStatus,
        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
      });
    },
    async read(response, parse) {
      let text: string;
      try {
        text = await response.text();
      } catch (caught) {
        throw unanswered(caught, OP);
      }
      const parsed = parse(jsonOf(text));
      if (parsed.ok) return parsed.value;
      throw fail('COMPANION_UNAVAILABLE', OP, {
        httpStatus: response.status,
        details: parsed.error.slice(0, 4).join(' '),
      });
    },
  };
}
