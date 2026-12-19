// IndexedDB failures as AppFailures (04 §7.3: "Adapters turn every foreign error into one").
// The contract names one mapping (ports/storage.ts): a write past the quota is STORAGE_FULL, op
// `save-library`. Everything else is UNKNOWN with the op the caller was in; the brief (CORE-07a §3)
// lists the cases. A DOMException message can quote a key or a value, so it is never copied:
// `details` holds only the exception's name.
import { AppFailure, fail, type OperationId } from '@salon/core/domain';

/** Reads report `load-library`, writes `save-library`; callers that know a sharper op re-wrap. */
export type DbOpKind = 'read' | 'write';

export const OP_BY_KIND: Readonly<Record<DbOpKind, OperationId>> = {
  read: 'load-library',
  write: 'save-library',
};

/** The legacy code of `QuotaExceededError` (`DOMException.QUOTA_EXCEEDED_ERR`). */
const QUOTA_EXCEEDED_CODE = 22;

/** A DOMException name is a fixed identifier such as `VersionError`; anything else is dropped. */
const ERROR_NAME = /^[A-Za-z]{1,40}Error$/u;

function errorName(caught: unknown): string | undefined {
  if (typeof caught !== 'object' || caught === null) return undefined;
  const name: unknown = Reflect.get(caught, 'name');
  return typeof name === 'string' && ERROR_NAME.test(name) ? name : undefined;
}

/** True for a write past the origin's quota, whichever IndexedDB step reported it. */
export function isQuotaExceeded(caught: unknown): boolean {
  if (errorName(caught) === 'QuotaExceededError') return true;
  return (
    typeof caught === 'object' &&
    caught !== null &&
    Reflect.get(caught, 'code') === QUOTA_EXCEEDED_CODE
  );
}

/**
 * Any caught value as an AppFailure: an AppFailure as it is, a quota error as STORAGE_FULL
 * (op `save-library`, the contract), anything else as UNKNOWN for `op`.
 */
export function toDbFailure(caught: unknown, op: OperationId): AppFailure {
  if (caught instanceof AppFailure) return caught;
  if (isQuotaExceeded(caught)) return fail('STORAGE_FULL', 'save-library');
  const name = errorName(caught);
  return fail('UNKNOWN', op, name === undefined ? {} : { details: `IndexedDB ${name}` });
}
