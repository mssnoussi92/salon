// The data worker's boot message (CORE-07c; 03 §3.4.10): the main thread's first message to the
// worker, sent before any RPC call. It carries what the worker can't find out by itself: the
// device profile's limits (ADR-0004 §7, US-55 AC5), which the main thread picks from the capability
// table. Both ends import this file, so one build always agrees on it. It has no `rpc` field, so
// the RPC ends ignore it; the worker reads the first one and ignores any later one.
import { START_MAX_CATEGORY_BYTES } from '../ports/index.ts';
import type { CapabilityLimits } from '../ports/index.ts';

const BOOT_TAG = 'salonDataBoot';

/**
 * The limits a malformed boot message falls back to: OD-08's starting TV limit (4 MB), below every
 * profile's since OD-13 raised the TVs to 12 MB, so the byte guard stays on and on the safe side
 * (AGENTS.md rule 5).
 */
export const FALLBACK_LIMITS: CapabilityLimits = { maxCategoryBytes: START_MAX_CATEGORY_BYTES.tv };

interface BootMessage {
  readonly [BOOT_TAG]: 1;
  readonly limits: CapabilityLimits;
}

export function bootMessage(limits: CapabilityLimits): BootMessage {
  const { maxCategoryBytes, cacheBudgetBytes } = limits;
  return {
    [BOOT_TAG]: 1,
    limits:
      cacheBudgetBytes === undefined
        ? { maxCategoryBytes }
        : { maxCategoryBytes, cacheBudgetBytes },
  };
}

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** A boot message's limits: `undefined` when `data` isn't one, `'malformed'` when they're bad. */
export function readBoot(data: unknown): CapabilityLimits | 'malformed' | undefined {
  if (typeof data !== 'object' || data === null || Reflect.get(data, BOOT_TAG) !== 1) {
    return undefined;
  }
  const limits: unknown = Reflect.get(data, 'limits');
  if (typeof limits !== 'object' || limits === null) return 'malformed';
  const maxCategoryBytes: unknown = Reflect.get(limits, 'maxCategoryBytes');
  const cacheBudgetBytes: unknown = Reflect.get(limits, 'cacheBudgetBytes');
  if (!isSize(maxCategoryBytes)) return 'malformed';
  if (cacheBudgetBytes === undefined) return { maxCategoryBytes };
  return isSize(cacheBudgetBytes) ? { maxCategoryBytes, cacheBudgetBytes } : 'malformed';
}
