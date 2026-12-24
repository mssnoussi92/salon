// The key log's events (CORE-14; ADR-0006 §1 "Received keys are logged for Diagnostics"; 03 §5.3
// `keys`: "`key`, `code`, `keyCode`, the mapped action"; US-14 AC1, GA-3: which keys and which Back
// each device delivers). US-11b's input source makes them (`KeyLogEntry` in @salon/focus, which the
// core can't import: the same fields, structurally): every key the page received, mapped or not,
// and never one typed in a text field (focus DESIGN.md §13), so nothing typed reaches the log. Since
// US-52b the root records them only while Diagnostics' key test is open (US-52 AC5, 2026-12-24).
import { INPUT_ACTIONS, type InputAction, type InputEvent } from '../../ports/index.ts';

/** One key received, as `salon-diag` and Diagnostics keep it. */
export interface KeyEvent {
  /** Epoch ms when it was recorded (the input source's own `at` is monotonic: this session only). */
  readonly at: number;
  readonly phase: InputEvent['phase'];
  readonly key: string;
  readonly code: string;
  readonly keyCode: number;
  /** Absent: the key map has no action for it. */
  readonly action?: InputAction;
  /** A subscriber consumed it: its default was prevented. */
  readonly consumed: boolean;
  /** Not a key: a Back the history trap caught (US-12). */
  readonly delivery?: 'popstate';
}

/** What the input source gives (`KeyLogEntry`): its `at` is dropped. */
export type KeyInput = Omit<KeyEvent, 'at'>;

/** Key names are short (`ArrowDown`, `MediaPlayPause`, `''` for webOS's 461): a longer one is cut. */
export const MAX_KEY_NAME_LENGTH = 32;

const PHASES: readonly InputEvent['phase'][] = ['down', 'repeat', 'up'];

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** The event for a received key: its known fields only, names cut to {@link MAX_KEY_NAME_LENGTH}. */
export function keyEventOf(input: KeyInput, at: number): KeyEvent {
  const event: Mutable<KeyEvent> = {
    at,
    phase: input.phase,
    key: input.key.slice(0, MAX_KEY_NAME_LENGTH),
    code: input.code.slice(0, MAX_KEY_NAME_LENGTH),
    keyCode: input.keyCode,
    consumed: input.consumed,
  };
  if (input.action !== undefined) event.action = input.action;
  if (input.delivery !== undefined) event.delivery = input.delivery;
  return event;
}

/** A stored value as a KeyEvent, or undefined when it isn't one. */
export function readKeyEvent(value: unknown): KeyEvent | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const get = (key: keyof KeyEvent): unknown => Reflect.get(value, key);
  const at = get('at');
  const phase = get('phase');
  const key = get('key');
  const code = get('code');
  const keyCode = get('keyCode');
  const consumed = get('consumed');
  const action = get('action');
  const delivery = get('delivery');
  if (
    typeof at !== 'number' ||
    !Number.isFinite(at) ||
    !isOneOf(PHASES, phase) ||
    typeof key !== 'string' ||
    typeof code !== 'string' ||
    typeof keyCode !== 'number' ||
    !Number.isInteger(keyCode) ||
    typeof consumed !== 'boolean'
  ) {
    return undefined;
  }
  const input: Mutable<KeyInput> = {
    phase,
    key,
    code,
    keyCode,
    consumed,
  };
  if (isOneOf(INPUT_ACTIONS, action)) input.action = action;
  if (delivery === 'popstate') input.delivery = delivery;
  return keyEventOf(input, at);
}
