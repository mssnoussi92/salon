// The remote keys the tooling checks send, as CDP `Input.dispatchKeyEvent` parameters, and the
// comparison of what the test page saw (GZ-04: GT-1 and GT-4; docs/04 §6.5, §6.6, §9.2).
// Shared by the Chromium 79 check (raw CDP) and the Playwright check (a CDP session).
import type { CheckResult } from './report.ts';

/** One key press: what we send, and what the page should see. */
export interface KeySpec {
  readonly label: string;
  /** `KeyboardEvent.key`; empty when the key has no DOM key value (the LG Back key, 461). */
  readonly key: string;
  /** `KeyboardEvent.code`; empty when the key has none. */
  readonly code: string;
  /** `KeyboardEvent.keyCode` (and `which`): the Windows virtual key code. */
  readonly keyCode: number;
  /** The character a key types (Enter types "\r"); it makes the press a `keyDown` with text. */
  readonly text?: string;
}

/** The D-pad and OK, as the TVs send them. */
export const DPAD_KEYS: readonly KeySpec[] = [
  { label: 'ArrowUp', key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  { label: 'ArrowDown', key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  { label: 'ArrowLeft', key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  { label: 'ArrowRight', key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  { label: 'Enter', key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
];

/**
 * The LG Back key exactly as 04 §6.5 sends it: `windowsVirtualKeyCode: 461` and nothing else.
 * What `key` the LG browser itself reports is G0-1's key log (UNVERIFIED here).
 */
export const LG_BACK: KeySpec = { label: 'LG Back (461)', key: '', code: '', keyCode: 461 };

/** LG Back with a DOM key value, for a key map that matches on `key` instead of `kc:461`. */
export const LG_BACK_GO_BACK: KeySpec = {
  label: 'LG Back (461) with key "GoBack"',
  key: 'GoBack',
  code: '',
  keyCode: 461,
};

/** One `Input.dispatchKeyEvent` call. */
export interface DispatchKeyEventParams {
  type: 'keyDown' | 'rawKeyDown' | 'keyUp';
  windowsVirtualKeyCode: number;
  key?: string;
  code?: string;
  text?: string;
  unmodifiedText?: string;
}

/**
 * The `Input.dispatchKeyEvent` calls for one press: down, then up. A key that types text goes
 * down as `keyDown` with the text (so the page also gets `keypress`, as with a real Enter);
 * any other key as `rawKeyDown`. This is the shape Playwright's own keyboard sends.
 */
export function pressParams(spec: KeySpec): DispatchKeyEventParams[] {
  const common: Omit<DispatchKeyEventParams, 'type'> = { windowsVirtualKeyCode: spec.keyCode };
  if (spec.key !== '') common.key = spec.key;
  if (spec.code !== '') common.code = spec.code;
  const down: DispatchKeyEventParams =
    spec.text === undefined
      ? { type: 'rawKeyDown', ...common }
      : { type: 'keyDown', ...common, text: spec.text, unmodifiedText: spec.text };
  return [down, { type: 'keyUp', ...common }];
}

/** One `keydown` or `keyup` as the test page records it (see key-page.ts). */
export interface KeyLogEntry {
  type: string;
  key: string;
  code: string;
  keyCode: number;
  which: number;
  isTrusted: boolean;
}

/** A DOM key value that means "none": Chromium gives "" for a bare key code, the spec "Unidentified". */
const NO_KEY = new Set(['', 'Unidentified']);

function describe(entry: KeyLogEntry | undefined): string {
  if (entry === undefined) return 'nothing';
  return `${entry.type} key=${JSON.stringify(entry.key)} code=${JSON.stringify(entry.code)} keyCode=${entry.keyCode} which=${entry.which} ${entry.isTrusted ? 'trusted' : 'UNTRUSTED'}`;
}

function entryProblems(spec: KeySpec, type: string, got: KeyLogEntry | undefined): string[] {
  if (got === undefined) return [`no ${type} event`];
  const problems: string[] = [];
  if (got.type !== type) problems.push(`expected ${type}, got ${describe(got)}`);
  const keyOk = spec.key === '' ? NO_KEY.has(got.key) : got.key === spec.key;
  if (!keyOk)
    problems.push(`${type}: key ${JSON.stringify(got.key)}, expected ${JSON.stringify(spec.key)}`);
  const codeOk = spec.code === '' ? NO_KEY.has(got.code) : got.code === spec.code;
  if (!codeOk)
    problems.push(
      `${type}: code ${JSON.stringify(got.code)}, expected ${JSON.stringify(spec.code)}`,
    );
  if (got.keyCode !== spec.keyCode)
    problems.push(`${type}: keyCode ${got.keyCode}, expected ${spec.keyCode}`);
  if (got.which !== spec.keyCode)
    problems.push(`${type}: which ${got.which}, expected ${spec.keyCode}`);
  if (!got.isTrusted)
    problems.push(`${type}: isTrusted is false (a synthetic event, not a real key)`);
  return problems;
}

/**
 * Compares the page's log for one press with the key that was sent: it passes when the page saw
 * exactly one matching, trusted keydown and then one keyup.
 */
export function checkPress(spec: KeySpec, log: readonly KeyLogEntry[]): CheckResult {
  const problems = [
    ...entryProblems(spec, 'keydown', log[0]),
    ...entryProblems(spec, 'keyup', log[1]),
  ];
  if (log.length > 2) problems.push(`${log.length - 2} extra event(s): ${describe(log[2])}`);
  const pass = problems.length === 0;
  return { label: spec.label, pass, detail: pass ? describe(log[0]) : problems.join('; ') };
}

/** Narrows the page's log (an unknown value from `Runtime.evaluate`) to key log entries. */
export function parseKeyLog(value: unknown): KeyLogEntry[] {
  if (!Array.isArray(value)) throw new Error('the page returned no key log');
  return value.map((item: unknown, index) => {
    const entry = item as Partial<Record<keyof KeyLogEntry, unknown>> | null;
    if (
      entry === null ||
      typeof entry !== 'object' ||
      typeof entry.type !== 'string' ||
      typeof entry.key !== 'string' ||
      typeof entry.code !== 'string' ||
      typeof entry.keyCode !== 'number' ||
      typeof entry.which !== 'number' ||
      typeof entry.isTrusted !== 'boolean'
    ) {
      throw new Error(`key log entry ${index} has an unexpected shape`);
    }
    return {
      type: entry.type,
      key: entry.key,
      code: entry.code,
      keyCode: entry.keyCode,
      which: entry.which,
      isTrusted: entry.isTrusted,
    };
  });
}

/** The Chrome major version in a user agent ("HeadlessChrome/79.0…" counts), or undefined. */
export function chromeMajor(userAgent: string): number | undefined {
  const match = /(?:^|[\s(])(?:Headless)?Chrome\/(\d+)\./.exec(userAgent);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}
