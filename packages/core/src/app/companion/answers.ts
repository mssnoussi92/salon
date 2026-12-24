// Reading the companion's answers: what the handoff's calls (../handoff/calls.ts) and the index's
// (./index-calls.ts) share. Nothing here logs.
import { fail, toAppError, type AppFailure, type OperationId } from '../../domain/index.ts';

/** The body as JSON; undefined when it isn't. */
export function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** No answer: the transport's codes name the provider, and this is the companion. */
export function unanswered(caught: unknown, op: OperationId): AppFailure {
  const { code, details } = toAppError(caught, op);
  return fail(
    code === 'DEVICE_OFFLINE' ? code : 'COMPANION_UNAVAILABLE',
    op,
    details === undefined ? {} : { details },
  );
}
