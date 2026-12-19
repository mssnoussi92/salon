// The core's plain-data keys and ranges (ports/storage.ts) as IndexedDB's own (03 §3.4.7).
import type { DbKey, DbRange } from '@salon/core/ports';

/**
 * A DbKey is already an IndexedDB key: a string, a number or an array of them. Only the type
 * differs (the core's arrays are readonly), so this is a cast, not a conversion. IndexedDB itself
 * rejects what it can't use (`NaN`, an empty part), and the caller gets an AppFailure.
 */
export function toIdbKey(key: DbKey): IDBValidKey {
  // The readonly modifier is the only difference from IDBValidKey (see above).
  return key as IDBValidKey;
}

/** `undefined` (the whole store or index) when the range is open at both ends. */
export function toIdbRange(range: DbRange | undefined): IDBKeyRange | undefined {
  if (range === undefined) return undefined;
  if ('only' in range) return IDBKeyRange.only(toIdbKey(range.only));
  const { lower, upper, lowerOpen = false, upperOpen = false } = range;
  if (lower !== undefined && upper !== undefined) {
    return IDBKeyRange.bound(toIdbKey(lower), toIdbKey(upper), lowerOpen, upperOpen);
  }
  if (lower !== undefined) return IDBKeyRange.lowerBound(toIdbKey(lower), lowerOpen);
  if (upper !== undefined) return IDBKeyRange.upperBound(toIdbKey(upper), upperOpen);
  return undefined;
}
