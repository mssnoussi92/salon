// The redacting logger (CMP-01; 03 §6.7; ADR-0010 §4, ADR-0016 §1; US-05 AC6; AGENTS.md rule 12):
// one JSON object per line on stdout, which systemd hands to journald (7 days). A request is one
// line: module, method, route **template**, status, duration, and the refusal's code. Never the
// path as it was asked (a handoff code is in it), a query, a header, a body or an address.
// Three layers, so that a slip in a later module stays out of the journal:
// 1. what we log: closed fields, and an error as its type, code and stack frames, not its message;
// 2. pino's `redact`: whole values under names that hold what the household sends;
// 3. the core's redactor (the app's own, CORE-03) over every finished line: `password` and
//    `username` values, stream paths and URL user-info, wherever they are.
import { MASK, createRedactor } from '@salon/core/app';
import { LogController, type FastifyReply, type FastifyRequest } from 'fastify';

export interface LogSink {
  write(line: string): unknown;
}

/** Names whose values never belong in a log, at the top of a line's object and one level down. */
const NEVER_LOGGED = [
  'account',
  'accounts',
  'body',
  'config',
  'envelope',
  'headers',
  'pollToken',
  'secrets',
] as const;

/** An error for the log: its message can quote the input it failed on, so it stays out. */
export function describeError(error: unknown) {
  if (!(error instanceof Error)) return { type: typeof error, message: MASK, stack: '' };
  const { code } = error as { code?: unknown };
  const stack = (error.stack ?? '')
    .split('\n')
    .filter((line) => /^ {4}at .*:\d+:\d+\)?$/.test(line))
    .slice(0, 8)
    .map((line) => line.trim())
    .join('\n');
  return { type: error.name, message: MASK, stack, ...(typeof code === 'string' ? { code } : {}) };
}

/** The route as registered (`/api/v1/handoff/sessions/:code`), or null when none matched. */
const templateOf = (request: FastifyRequest): string | null => request.routeOptions.url ?? null;

/** `/api/v1/<module>/…` → the module, as 03 §6.7 names it. */
const moduleOf = (route: string | null): string | null =>
  /^\/api\/v1\/([^/]+)/.exec(route ?? '')?.[1] ?? null;

/** Pino's options for Fastify's `logger`. */
export function loggerOptions(instance: string, sink: LogSink) {
  const redactor = createRedactor();
  return {
    level: 'info',
    base: { instance },
    formatters: { level: (label: string) => ({ level: label }) },
    redact: {
      paths: NEVER_LOGGED.flatMap((name) => [name, `*.${name}`]),
      censor: MASK,
    },
    serializers: {
      // Fastify's own ones hold the raw URL, the Host and the client's address.
      req: (request: FastifyRequest) => ({ method: request.method, route: templateOf(request) }),
      res: (reply: { statusCode: number }) => ({ statusCode: reply.statusCode }),
      err: describeError,
    },
    hooks: {
      // `log.error(error)` and `log.error({ err })` would take the error's message as the line's.
      logMethod(this: unknown, args: unknown[], method: (...args: unknown[]) => void): void {
        const [first, message] = args;
        if (first instanceof Error) method.call(this, { err: first }, 'error');
        else if (message === undefined && typeof first === 'object') method.call(this, first, '');
        else method.apply(this, args);
      },
    },
    stream: { write: (line: string) => void sink.write(redactor.redact(line)) },
  };
}

/** Fastify's request log: one line when the answer is out, and no message of an error anywhere. */
export class RequestLog extends LogController {
  override incomingRequest(): void {
    // The line at the end says everything.
  }

  override requestCompleted(
    error: Error | null | undefined,
    request: FastifyRequest,
    reply: FastifyReply,
  ): void {
    const route = templateOf(request);
    const line = {
      module: moduleOf(route),
      method: request.method,
      route,
      status: reply.statusCode,
      ms: Math.round(reply.elapsedTime),
      ...(reply.refusal === null ? {} : { error: reply.refusal }),
    };
    if (error == null) request.log.info(line, 'request');
    else request.log.warn({ ...line, err: error }, 'request cut short');
  }

  override defaultErrorLog(error: Error, request: FastifyRequest): void {
    request.log.error({ err: error }, 'the error handler failed');
  }

  override routeNotFound(): void {
    // Its message holds the raw URL; the request's own line says the route was null.
  }

  override writeHeadError(error: Error, request: FastifyRequest): void {
    request.log.warn({ err: error }, 'the answer could not be started');
  }

  override serializerError(error: Error, request: FastifyRequest): void {
    request.log.error({ err: error }, 'the answer could not be written');
  }
}
