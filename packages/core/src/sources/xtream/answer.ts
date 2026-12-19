// What an Xtream answer means before its content is read (CORE-04b; 03 §3.4.2, §6.1; US-04
// AC2–AC5): the HTTP status, a body that isn't Xtream JSON, a failure of the transport. Every
// failure is an AppFailure for the call's op; `details` holds only the fixed words below, never
// text from the provider or the URL.
import {
  AppFailure,
  fail,
  toAppError,
  type AppErrorExtra,
  type OperationId,
} from '../../domain/index.ts';

/**
 * Why an answer is not Xtream JSON, under "Details" (03 §6.1 `NOT_XTREAM`): an HTTP status other
 * than 2xx, 401, 403, 429 and 5xx; an empty body; an HTML page; other text; `null`; JSON of
 * another shape.
 */
type NotXtreamDetail = 'status' | 'empty-body' | 'html' | 'not-json' | 'null-body' | 'shape';

const BOM = 0xfeff;

export function notXtream(
  op: OperationId,
  detail: NotXtreamDetail,
  httpStatus?: number,
): AppFailure {
  return fail('NOT_XTREAM', op, {
    details: detail,
    ...(httpStatus === undefined ? {} : { httpStatus }),
  });
}

/**
 * The failure an HTTP status means, or undefined for 2xx (03 §6.1, US-04): 401 and 403 refuse the
 * account (never retried); 429 and 5xx (Cloudflare's 52x included) are the provider being down,
 * after the scheduler's retries; anything else is not an Xtream panel answering.
 */
export function statusFailure(
  status: number,
  op: OperationId,
  retryAfterMs?: number,
): AppFailure | undefined {
  if (status >= 200 && status < 300) return undefined;
  if (status === 401 || status === 403) return fail('AUTH_REFUSED', op, { httpStatus: status });
  if (status === 429 || (status >= 500 && status < 600)) {
    const extra: AppErrorExtra =
      retryAfterMs === undefined ? { httpStatus: status } : { httpStatus: status, retryAfterMs };
    return fail('PROVIDER_DOWN', op, extra);
  }
  return notXtream(op, 'status', status);
}

/** The parsed JSON of a 2xx body; NOT_XTREAM for an empty, HTML, non-JSON or `null` body. */
export function parseBody(text: string, op: OperationId): unknown {
  const body = (text.charCodeAt(0) === BOM ? text.slice(1) : text).trim();
  if (body === '') throw notXtream(op, 'empty-body');
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    throw notXtream(op, body.startsWith('<') ? 'html' : 'not-json');
  }
  if (value === null) throw notXtream(op, 'null-body');
  return value;
}

/**
 * Any rejection of the transport as an AppFailure for `op`. The transport's own failures
 * (PROVIDER_UNREACHABLE, DEVICE_OFFLINE, CATEGORY_TOO_LARGE, the abort's UNKNOWN) pass on with
 * their fields; `details` is dropped when it holds a credential. A foreign error keeps nothing.
 */
export function transportFailure(
  caught: unknown,
  op: OperationId,
  holdsSecret: (text: string) => boolean,
): AppFailure {
  const error = toAppError(caught, op);
  const leaks = error.details !== undefined && holdsSecret(error.details);
  return new AppFailure(leaks ? toAppError({ ...error, details: undefined }, op) : error);
}
