// The handoff's three calls to the companion (CORE-17; ADR-0012 §1; 03 §3.4.8, §4.7, §6.2), and
// what each refusal means as an error code. The TV opens a code and polls it; the phone sends.
//
// - `open` and `send` have 10 s, a poll 5 s; none is ever retried here (03 §6.2). The TV's screen
//   asks again every 2 s by itself (./receive.ts).
// - 404 `unknown-code` and 410: HANDOFF_CODE_EXPIRED (never given, ended, read or sent to already;
//   the companion doesn't say which). 429 on `send`: HANDOFF_RATE_LIMITED.
// - Any other refusal, a 404 that isn't the companion's (Caddy's, with no companion installed) and
//   no answer at all: COMPANION_UNAVAILABLE. `httpStatus` is there when something answered.
// - The code is in the URL and the token in a header: neither is logged, nor is any body. Nothing
//   here logs.
// Two frozen contracts don't have what this needs yet, so its own shapes stand in for them:
// `CompanionClient.handoff` carries the version 1 envelope (./envelope.ts), and `HttpRequest.method`
// has no `PUT`. The platform's fetch transport passes the method on as it is.
import type { GenericSchema, InferOutput } from 'valibot';
import { fail, toAppError, type AppFailure, type OperationId } from '../../domain/index.ts';
import type { HandoffSession, HttpRequest, HttpResponse } from '../../ports/index.ts';
import { parseWith } from '../../schemas/index.ts';
import {
  HandoffEnvelopeV2Schema,
  HandoffSessionSchema,
  type HandoffEnvelopeV2,
} from './envelope.ts';

const HANDOFF_CALL_TIMEOUT_MS = 10_000;
const HANDOFF_POLL_TIMEOUT_MS = 5_000;
/** Above any answer: the companion takes envelopes of 32 KB at most (ADR-0012 §6). */
const MAX_BYTES = 64_000;

/** `HttpRequest` with the method the phone sends with. */
export interface HandoffRequest extends Omit<HttpRequest, 'method'> {
  readonly method?: 'GET' | 'POST' | 'PUT';
}

/** What the calls go through: the platform's transport on the main thread, as CORE-12's client. */
export interface HandoffHttp {
  send(request: HandoffRequest): Promise<HttpResponse>;
}

export interface HandoffCallsDeps {
  readonly http: HandoffHttp;
  /** `Platform.companionBaseUrl()`: same-origin `/api/v1` on the web. */
  readonly baseUrl: string;
}

/** `CompanionClient.handoff`'s three methods, with the version 2 envelope. */
export interface HandoffCalls {
  /** Rejects COMPANION_UNAVAILABLE (also while 16 codes are open) or DEVICE_OFFLINE. */
  open(): Promise<HandoffSession>;
  /**
   * One GET, answered at once; null: nothing yet. Rejects HANDOFF_CODE_EXPIRED; UNKNOWN when
   * something came that this build can't read (it's gone from the companion then); else as `open`.
   */
  poll(code: string, pollToken: string, signal: AbortSignal): Promise<HandoffEnvelopeV2 | null>;
  /** Rejects HANDOFF_CODE_EXPIRED, HANDOFF_RATE_LIMITED, or as `open`. */
  send(code: string, envelope: HandoffEnvelopeV2): Promise<void>;
}

interface Answer {
  readonly response: HttpResponse;
  readonly text: string;
}

/** The body as JSON; undefined when it isn't. */
function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The companion's own word for a refusal: `{ "error": "unknown-code" }`. */
function refusalOf(text: string): unknown {
  const body = jsonOf(text);
  return typeof body === 'object' && body !== null ? Reflect.get(body, 'error') : undefined;
}

function refused({ response, text }: Answer, op: OperationId): AppFailure {
  const { status: httpStatus, retryAfterMs } = response;
  if (httpStatus === 410 || (httpStatus === 404 && refusalOf(text) === 'unknown-code')) {
    return fail('HANDOFF_CODE_EXPIRED', op, { httpStatus });
  }
  if (httpStatus === 429 && op === 'send-handoff') {
    return fail('HANDOFF_RATE_LIMITED', op, {
      httpStatus,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
  }
  return fail('COMPANION_UNAVAILABLE', op, { httpStatus });
}

/** No answer: the transport's codes name the provider, and this is the companion. */
function unanswered(caught: unknown, op: OperationId): AppFailure {
  const { code, details } = toAppError(caught, op);
  return fail(
    code === 'DEVICE_OFFLINE' ? code : 'COMPANION_UNAVAILABLE',
    op,
    details === undefined ? {} : { details },
  );
}

/** A 2xx body through its schema; UNKNOWN with the failing paths, never a value. */
function read<S extends GenericSchema>(
  schema: S,
  { text }: Answer,
  op: OperationId,
): InferOutput<S> {
  const parsed = parseWith(schema, jsonOf(text));
  if (!parsed.ok) throw fail('UNKNOWN', op, { details: parsed.error.slice(0, 4).join(' ') });
  return parsed.value;
}

export function createHandoffCalls(deps: HandoffCallsDeps): HandoffCalls {
  const sessions = `${deps.baseUrl.replace(/\/+$/, '')}/handoff/sessions`;

  /** The answer with its body when it is a 2xx; every other end rejects with its code. */
  async function ask(
    request: Pick<HandoffRequest, 'url' | 'method' | 'headers' | 'body' | 'signal' | 'op'> & {
      readonly endpoint: string;
      readonly timeoutMs: number;
    },
  ): Promise<Answer> {
    const { op } = request;
    let response: HttpResponse;
    try {
      response = await deps.http.send({
        ...request,
        maxBytes: MAX_BYTES,
        priority: 'user',
        retry: 'never',
      });
    } catch (caught) {
      throw unanswered(caught, op);
    }
    const ok = response.status >= 200 && response.status <= 299;
    let text = '';
    try {
      text = await response.text();
    } catch (caught) {
      // A refusal is one without its body too, and a `PUT` that was taken is taken.
      if (ok && op === 'receive-handoff') throw unanswered(caught, op);
    }
    const answer = { response, text };
    if (!ok) throw refused(answer, op);
    return answer;
  }

  const sessionUrl = (code: string): string => `${sessions}/${encodeURIComponent(code)}`;
  // The companion takes JSON only (its CSRF guard), also for the empty body of `open`.
  const json = { 'Content-Type': 'application/json' };

  return {
    async open() {
      const op: OperationId = 'receive-handoff';
      const answer = await ask({
        url: sessions,
        method: 'POST',
        headers: json,
        body: '{}',
        timeoutMs: HANDOFF_CALL_TIMEOUT_MS,
        endpoint: 'handoff-open',
        op,
      });
      try {
        return read(HandoffSessionSchema, answer, op);
      } catch {
        // Not the companion's answer: something else is there.
        throw fail('COMPANION_UNAVAILABLE', op, { httpStatus: answer.response.status });
      }
    },
    async poll(code, pollToken, signal) {
      const op: OperationId = 'receive-handoff';
      const answer = await ask({
        url: sessionUrl(code),
        method: 'GET',
        headers: { 'X-Poll-Token': pollToken },
        signal,
        timeoutMs: HANDOFF_POLL_TIMEOUT_MS,
        endpoint: 'handoff-poll',
        op,
      });
      if (answer.response.status === 204) return null;
      return read(HandoffEnvelopeV2Schema, answer, op);
    },
    async send(code, envelope) {
      await ask({
        url: sessionUrl(code),
        method: 'PUT',
        headers: json,
        body: JSON.stringify(envelope),
        timeoutMs: HANDOFF_CALL_TIMEOUT_MS,
        endpoint: 'handoff-send',
        op: 'send-handoff',
      });
    },
  };
}
