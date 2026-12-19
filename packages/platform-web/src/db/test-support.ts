// Helpers for the browser-mode tests of the idb adapter (CORE-07a). Imported by tests only.
import { AppFailure, toAppError, type AppError } from '@salon/core/domain';
import type { Clock, DbName } from '@salon/core/ports';

// The playwright provider gives `cdp()` a `send` at run time (Chromium only). Its own typing of it
// would bring Playwright's Node types into this browser package, so the one shape the tests use
// is declared here.
declare module 'vitest/browser' {
  interface CDPSession {
    send(method: string, params?: Readonly<Record<string, unknown>>): Promise<unknown>;
  }
}

/** A Clock whose timers fire only when the test advances it (04 §6.2: tests never sleep). */
export interface ManualClock extends Clock {
  advance(ms: number): void;
  /** Timers armed and not yet fired or cancelled. */
  pending(): number;
}

export function manualClock(): ManualClock {
  let now = 0;
  const timers = new Set<{ readonly at: number; readonly fn: () => void }>();
  return {
    now: () => now,
    monotonic: () => now,
    after(ms, fn) {
      const timer = { at: now + ms, fn };
      timers.add(timer);
      return () => {
        timers.delete(timer);
      };
    },
    advance(ms) {
      now += ms;
      for (const timer of [...timers]) {
        if (timer.at > now) continue;
        timers.delete(timer);
        timer.fn();
      }
    },
    pending: () => timers.size,
  };
}

let sequence = 0;

/**
 * A database of its own for one test. The adapter takes only the three Salon names (DbName); a
 * name outside them keeps the real ones out of the tests that don't need them.
 */
export function testDbName(label: string): DbName {
  sequence += 1;
  // Test-only widening: the adapter passes the name to IndexedDB as is.
  return `salon-test-${label}-${String(sequence)}` as DbName;
}

/** What a promise rejected with, as plain AppError data; fails the test if it resolved. */
export async function rejection(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (caught) {
    if (!(caught instanceof AppFailure))
      throw new Error(`expected an AppFailure: ${String(caught)}`);
    return toAppError(caught, 'start');
  }
  throw new Error('expected a rejection');
}

/** Opens `name` with plain IndexedDB and never lets go: an older tab without the adapter. */
export function openStubbornConnection(name: string, version: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.addEventListener('upgradeneeded', () => {
      request.result.createObjectStore('items', { keyPath: 'id' });
    });
    request.addEventListener('success', () => {
      resolve(request.result);
    });
    request.addEventListener('error', () => {
      reject(request.error ?? new Error('open failed'));
    });
  });
}

/** Lets the event loop run one task, so a transaction with nothing pending commits. */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** The database's current version, 0 when it doesn't exist (tests run in current Chromium). */
export async function storedVersion(name: string): Promise<number> {
  const all = await indexedDB.databases();
  return all.find((info) => info.name === name)?.version ?? 0;
}
