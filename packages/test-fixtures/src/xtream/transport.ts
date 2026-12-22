// FixtureTransport: the HttpTransport port (CORE-01, 03 §3.4.2) over the hand-written Xtream
// fixtures and QA-04's generated catalogue (QA-01b; 04 §6.3). Source, scheduler and repository
// tests use it instead of intercepting the network.
//
//   const http = createFixtureTransport({ clock });          // Node: files + generator (node-store.ts)
//   http.use('rate-limited', { route: 'get_vod_streams', times: 2, retryAfterMs: 2_000 });
//   const response = await http.send(fixtureRequest({ action: 'get_vod_streams', category_id: '9201' }));
//
// It behaves like the raw browser transport the contract describes: any HTTP status resolves;
// failures reject with an AppFailure for `request.op` (PROVIDER_UNREACHABLE for an unknown host, a
// refused connection or the timeout, DEVICE_OFFLINE, CATEGORY_TOO_LARGE past `maxBytes`); stream
// URLs are followed through a 302 to a fresh token. An abort rejects with AppFailure(UNKNOWN, op),
// as the Data API does (there is no ABORTED code); the caller checks `signal.aborted`.
// No Node built-ins in this file (the store is injected), and only ES2020 built-ins.
import { fail, type AppFailure, type OperationId } from '@salon/core/domain';
import type {
  Clock,
  HttpRequest,
  HttpResponse,
  HttpTransport,
  RequestPriority,
} from '@salon/core/ports';
import { FIXTURE_ORIGIN, FIXTURE_STREAM_ORIGIN, type FixtureParams } from './constants.ts';
import {
  FixtureRules,
  HTML_TYPE,
  JSON_TYPE,
  STREAM_TYPES,
  apiAnswer,
  classifyPanelPath,
  contentTypeOf,
  utf8Length,
  type FixtureCall,
  type FixtureReply,
  type FixtureScenario,
  type FixtureStore,
  type FixtureTarget,
  type RuleReply,
  type UseOptions,
} from './responder.ts';

export {
  FIXTURE_SCENARIOS,
  type FixtureCall,
  type FixtureReply,
  type FixtureRoute,
  type FixtureScenario,
  type FixtureStore,
  type UseOptions,
} from './responder.ts';

export interface FixtureTransportOptions {
  /** Timers for latency and timeouts; a fake clock in tests. Default: `setTimeout`. */
  readonly clock?: Pick<Clock, 'after'>;
  readonly kind?: HttpTransport['kind'];
  readonly canSetRestrictedHeaders?: boolean;
  /**
   * How `maxBytes` is enforced (ADR-0004 §7): `stream` (default) counts while `text()` reads, the
   * normal path on the web; `content-length` refuses in `send()` from the full size, as when the
   * header is readable.
   */
  readonly byteGuard?: 'stream' | 'content-length';
}

export type FixtureOutcome =
  'pending' | 'read' | 'aborted' | 'timeout' | 'unreachable' | 'offline' | 'too-large' | 'reset';

/** One request as the transport saw it. Never the URL: it holds the credentials. */
export interface FixtureRequestRecord {
  readonly seq: number;
  readonly call: FixtureCall;
  /** The query without `username` and `password`; for a stream: `kind`, `id`, `ext`. */
  readonly params: FixtureParams;
  readonly method: NonNullable<HttpRequest['method']>;
  readonly op: OperationId;
  readonly endpoint: string;
  readonly priority: RequestPriority | undefined;
  readonly retry: 'default' | 'never' | undefined;
  readonly timeoutMs: number;
  readonly maxBytes: number | undefined;
  /** Set when the headers arrived. */
  readonly status: number | undefined;
  /** `pending` until the body was read (`read`) or the exchange failed. */
  readonly outcome: FixtureOutcome;
}

export interface FixtureStats {
  readonly sent: number;
  /** From `send()` until the body is read or the exchange fails. */
  readonly inFlight: number;
  readonly maxInFlight: number;
  readonly aborted: number;
  readonly timedOut: number;
  /** Stream URLs answered through the 302 (each with a fresh token). */
  readonly streamRedirects: number;
  /** Item lists asked without `category_id`: never from a device (US-55 AC1, ADR-0004 §5). */
  readonly unfilteredLists: number;
}

// ---- internals ----------------------------------------------------------------------------------

interface Answer {
  readonly status: number;
  readonly finalUrl: string;
  readonly pieces: readonly string[];
  readonly contentType: string | undefined;
  readonly retryAfterMs: number | undefined;
  readonly bodyFails: boolean;
}

type MutableRecord = { -readonly [K in keyof FixtureRequestRecord]: FixtureRequestRecord[K] };

/** Node and browsers run a longer timeout at once; nothing here needs more than ~24 days. */
const MAX_TIMER_MS = 2_147_483_647;
/** A two-second live playlist; segments are never fetched through this transport. */
const PLAYLIST =
  '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n' +
  '#EXTINF:2.0,\nsegment-0.ts\n';

const realTimers: Pick<Clock, 'after'> = {
  after(ms, fn) {
    const handle = setTimeout(fn, Math.min(ms, MAX_TIMER_MS));
    return () => {
      clearTimeout(handle);
    };
  },
};

function parseTarget(url: string): FixtureTarget | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.origin === FIXTURE_STREAM_ORIGIN && parsed.pathname.startsWith('/play/')) {
    const query: Record<string, string> = {};
    parsed.searchParams.forEach((value, key) => {
      if (key !== 'username' && key !== 'password') query[key] = value;
    });
    return { call: 'stream', params: query, credentialsOk: true, api: false };
  }
  if (parsed.origin !== FIXTURE_ORIGIN) return undefined;
  return classifyPanelPath(parsed.pathname, parsed.searchParams);
}

/** One request from `send()` to the end of its body: the deadline, the abort and the waits. */
class Exchange {
  readonly record: MutableRecord;
  private readonly clock: Pick<Clock, 'after'>;
  private readonly onEnd: (exchange: Exchange) => void;
  private failure: AppFailure | undefined;
  private ended = false;
  private readonly waiters = new Set<(failure: AppFailure) => void>();
  private readonly cleanups: (() => void)[] = [];

  constructor(
    record: MutableRecord,
    request: HttpRequest,
    clock: Pick<Clock, 'after'>,
    onEnd: (exchange: Exchange) => void,
  ) {
    this.record = record;
    this.clock = clock;
    this.onEnd = onEnd;
    const signal = request.signal;
    if (signal !== undefined) {
      const onAbort = (): void => {
        this.cancel(fail('UNKNOWN', request.op, { details: 'aborted' }), 'aborted');
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.cleanups.push(() => {
        signal.removeEventListener('abort', onAbort);
      });
    }
    // 03 §6.2: the timeout covers the whole exchange, body included.
    if (Number.isFinite(request.timeoutMs)) {
      this.cleanups.push(
        clock.after(Math.max(0, request.timeoutMs), () => {
          this.cancel(fail('PROVIDER_UNREACHABLE', request.op), 'timeout');
        }),
      );
    }
  }

  /** Resolves after `ms` (at once for 0, never for Infinity) unless the exchange fails first. */
  wait(ms: number): Promise<void> {
    if (this.failure !== undefined) return Promise.reject(this.failure);
    if (ms <= 0) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      let stop: (() => void) | undefined;
      const onFail = (failure: AppFailure): void => {
        stop?.();
        reject(failure);
      };
      this.waiters.add(onFail);
      if (ms !== Infinity) {
        stop = this.clock.after(ms, () => {
          this.waiters.delete(onFail);
          resolve();
        });
      }
    });
  }

  cancel(failure: AppFailure, outcome: FixtureOutcome): void {
    if (this.ended) return;
    this.failure = failure;
    const waiters = [...this.waiters];
    this.waiters.clear();
    this.end(outcome);
    for (const waiter of waiters) waiter(failure);
  }

  end(outcome: FixtureOutcome): void {
    if (this.ended) return;
    this.ended = true;
    this.record.outcome = outcome;
    for (const cleanup of this.cleanups) cleanup();
    this.onEnd(this);
  }

  /** `reset()`: stops the timers and listeners without settling anything. */
  dispose(): void {
    if (this.ended) return;
    this.ended = true;
    for (const cleanup of this.cleanups) cleanup();
  }
}

export class FixtureTransport implements HttpTransport {
  readonly kind: HttpTransport['kind'];
  readonly canSetRestrictedHeaders: boolean;
  private readonly store: FixtureStore;
  private readonly clock: Pick<Clock, 'after'>;
  private readonly byteGuard: 'stream' | 'content-length';
  private readonly rules: FixtureRules;
  private records: MutableRecord[] = [];
  private readonly open = new Set<Exchange>();
  private counts = {
    sent: 0,
    maxInFlight: 0,
    aborted: 0,
    timedOut: 0,
    streamRedirects: 0,
    unfilteredLists: 0,
  };
  private tokens = 0;

  constructor(store: FixtureStore, options: FixtureTransportOptions = {}) {
    this.store = store;
    this.clock = options.clock ?? realTimers;
    this.kind = options.kind ?? 'fetch';
    this.canSetRestrictedHeaders = options.canSetRestrictedHeaders ?? false;
    this.byteGuard = options.byteGuard ?? 'stream';
    this.rules = new FixtureRules(store);
  }

  /** Adds a scenario or a custom reply; the newest matching one answers first. */
  use(scenario: FixtureScenario | FixtureReply, options: UseOptions = {}): this {
    this.rules.add(scenario, options);
    return this;
  }

  /** Drops every scenario, the request log and the counts; stops the timers of open requests. */
  reset(): void {
    this.rules.clear();
    this.records = [];
    for (const exchange of this.open) exchange.dispose();
    this.open.clear();
    this.counts = {
      sent: 0,
      maxInFlight: 0,
      aborted: 0,
      timedOut: 0,
      streamRedirects: 0,
      unfilteredLists: 0,
    };
  }

  requests(): readonly FixtureRequestRecord[] {
    return this.records.map((record) => ({ ...record }));
  }

  stats(): FixtureStats {
    return { ...this.counts, inFlight: this.open.size };
  }

  async send(request: HttpRequest): Promise<HttpResponse> {
    const target = parseTarget(request.url);
    const record: MutableRecord = {
      seq: this.counts.sent + 1,
      call: target?.call ?? 'other',
      params: target?.params ?? {},
      method: request.method ?? 'GET',
      op: request.op,
      endpoint: request.endpoint,
      priority: request.priority,
      retry: request.retry,
      timeoutMs: request.timeoutMs,
      maxBytes: request.maxBytes,
      status: undefined,
      outcome: 'pending',
    };
    this.records.push(record);
    this.counts.sent += 1;
    const exchange = new Exchange(record, request, this.clock, (ended) => {
      this.open.delete(ended);
      if (ended.record.outcome === 'aborted') this.counts.aborted += 1;
      if (ended.record.outcome === 'timeout') this.counts.timedOut += 1;
    });
    this.open.add(exchange);
    this.counts.maxInFlight = Math.max(this.counts.maxInFlight, this.open.size);
    if (request.signal?.aborted === true) {
      const aborted = fail('UNKNOWN', request.op, { details: 'aborted' });
      exchange.cancel(aborted, 'aborted');
      throw aborted;
    }
    if (target === undefined) {
      exchange.end('unreachable');
      throw fail('PROVIDER_UNREACHABLE', request.op);
    }

    const rule = this.rules.match(target);
    await exchange.wait(rule?.latencyMs ?? 0);
    const reply: RuleReply = rule?.reply ?? { type: 'default' };
    if (reply.type === 'fail') {
      if (reply.failure === 'timeout') {
        await exchange.wait(Infinity);
      } else if (reply.failure === 'unreachable') {
        exchange.end('unreachable');
        throw fail('PROVIDER_UNREACHABLE', request.op);
      } else if (reply.failure === 'offline') {
        exchange.end('offline');
        throw fail('DEVICE_OFFLINE', request.op);
      }
    }
    const answer = this.answer(request, target, reply);
    if (this.byteGuard === 'content-length' && request.maxBytes !== undefined) {
      const size = answer.pieces.reduce((sum, piece) => sum + utf8Length(piece), 0);
      if (size > request.maxBytes) {
        exchange.end('too-large');
        throw fail('CATEGORY_TOO_LARGE', request.op, { approxBytes: size });
      }
    }
    record.status = answer.status;
    return this.response(request, exchange, answer, rule?.bodyLatencyMs ?? 0);
  }

  // ---- answers ----------------------------------------------------------------------------------

  private response(
    request: HttpRequest,
    exchange: Exchange,
    answer: Answer,
    bodyLatencyMs: number,
  ): HttpResponse {
    let taken = false;
    const text = async (): Promise<string> => {
      if (taken) throw fail('UNKNOWN', request.op, { details: 'body already read' });
      taken = true;
      await exchange.wait(bodyLatencyMs);
      if (answer.bodyFails) {
        exchange.end('reset');
        throw fail('PROVIDER_UNREACHABLE', request.op);
      }
      if (this.byteGuard === 'stream' && request.maxBytes !== undefined) {
        let read = 0;
        for (const piece of answer.pieces) {
          read += utf8Length(piece);
          if (read > request.maxBytes) {
            exchange.end('too-large');
            throw fail('CATEGORY_TOO_LARGE', request.op, { approxBytes: read });
          }
        }
      }
      exchange.end('read');
      return answer.pieces.join('');
    };
    return {
      status: answer.status,
      finalUrl: answer.finalUrl,
      ...(answer.contentType === undefined ? {} : { contentType: answer.contentType }),
      ...(answer.retryAfterMs === undefined ? {} : { retryAfterMs: answer.retryAfterMs }),
      text,
    };
  }

  private answer(request: HttpRequest, target: FixtureTarget, reply: RuleReply): Answer {
    const plain = (
      status: number,
      pieces: readonly string[],
      contentType: string | undefined,
    ): Answer => ({
      status,
      finalUrl: request.url,
      pieces,
      contentType,
      retryAfterMs: undefined,
      bodyFails: false,
    });
    if (reply.type === 'fixed') {
      const pieces = this.rules.pieces(reply.source);
      const contentType =
        reply.contentType ??
        (reply.source.from === 'file' ? contentTypeOf(reply.source.path) : JSON_TYPE);
      return { ...plain(reply.status, pieces, contentType), retryAfterMs: reply.retryAfterMs };
    }
    const api = (): Answer => {
      const { status, pieces, contentType } = apiAnswer(this.store, target, () => {
        this.counts.unfilteredLists += 1;
      });
      return plain(status, pieces, contentType);
    };
    const normal =
      target.call === 'stream'
        ? this.streamAnswer(request, target)
        : target.api
          ? api()
          : plain(404, [''], HTML_TYPE);
    return reply.type === 'fail' ? { ...normal, bodyFails: true } : normal;
  }

  /** research §2.4: the panel answers 302 to another host with a fresh token; fetch follows it. */
  private streamAnswer(request: HttpRequest, target: FixtureTarget): Answer {
    const stream = target.stream;
    const ext = stream?.ext ?? /\.([A-Za-z0-9]+)$/.exec(request.url)?.[1]?.toLowerCase() ?? '';
    const body = ext === 'm3u8' ? PLAYLIST : '';
    const base = {
      pieces: [body],
      contentType: STREAM_TYPES[ext] ?? 'application/octet-stream',
      retryAfterMs: undefined,
      bodyFails: false,
    };
    if (stream === undefined) return { ...base, status: 200, finalUrl: request.url };
    if (!target.credentialsOk) {
      return { ...base, status: 401, finalUrl: request.url, pieces: [''], contentType: HTML_TYPE };
    }
    this.counts.streamRedirects += 1;
    this.tokens += 1;
    const token = `token${this.tokens.toString(36).padStart(6, '0')}`;
    return {
      ...base,
      status: 200,
      finalUrl: `${FIXTURE_STREAM_ORIGIN}/play/${token}/${stream.id}.${stream.ext}`,
    };
  }
}
