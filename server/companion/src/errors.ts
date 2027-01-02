// The companion's errors (CMP-01; 03 §6.6–§6.7, §7.5). Every refusal and failure answers with one
// small JSON body, `{ "error": "<code>" }`, and never with a message: Fastify's own messages can
// quote the URL, and a foreign error's can quote the input, which may hold credentials (AGENTS.md
// rule 12). The device maps the HTTP status to its AppError (03 §6.1); the code is for people.
import type { FastifyError } from 'fastify';

export type ApiErrorCode =
  | 'address-not-allowed'
  | 'unknown-host'
  | 'origin-not-allowed'
  | 'json-required'
  | 'invalid-body'
  | 'bad-request'
  | 'not-found'
  | 'body-too-large'
  | 'rate-limited'
  | 'unknown-code'
  | 'code-used'
  | 'too-many-codes'
  | 'build-running'
  | 'server-day-used'
  /** The film database is silent, or wants a pause: nothing that this server lacks. */
  | 'film-database'
  | 'internal';

export interface ErrorBody {
  readonly error: ApiErrorCode;
  /** The dotted paths of the fields that failed a schema; never their values. */
  readonly fields?: readonly string[];
}

/** An error whose answer is decided: what the guards and the modules throw. */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly body: ErrorBody;

  constructor(statusCode: number, error: ApiErrorCode, fields?: readonly string[]) {
    super(error);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.body = fields === undefined ? { error } : { error, fields };
  }
}

/** Fastify's own refusals (a body too large, not JSON, empty), by status; anything else is ours. */
const FASTIFY_REFUSALS: Readonly<Record<number, ApiErrorCode>> = {
  400: 'bad-request',
  413: 'body-too-large',
  415: 'json-required',
};

/** The answer to any error a request ends with. An unknown one is a 500 that says nothing more. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof Error) {
    const { code, statusCode } = error as Partial<FastifyError>;
    const refusal = FASTIFY_REFUSALS[statusCode ?? 0];
    if (statusCode !== undefined && refusal !== undefined && code?.startsWith('FST_') === true) {
      return new ApiError(statusCode, refusal);
    }
  }
  return new ApiError(500, 'internal');
}
