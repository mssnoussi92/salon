// The web input source (US-11b, US-12; ADR-0006 §1, §4; 03 §3.4.6, §3.4.10, §3.6; 05 §2.8, §2.9,
// §5.7, §6; DESIGN.md §13, §14). It turns `keydown` and `keyup` into InputEvents through the
// device's key map (PLT-03), with their phase (down, repeat, up) and how long the key has been
// held; it hands each event to the subscribers in subscription order until one consumes it, and
// prevents the platform default of a consumed press; it keeps the input mode (keys, pointer,
// touch) and writes the root attributes `data-input` and `data-key-repeat`; it reports each key
// received to the key log. It owns the history trap (frozen ports/input.ts): the browser's Back,
// Alt+← and the Android back gesture arrive as a `popstate`, which becomes one `back`, paired with
// a key's Back so one press is one `back`. The launcher's `salonhost` Back joins with US-18d; media
// keys are already actions here, US-14a gives them a meaning in the player.
import {
  START_BACK_DELIVERY,
  writable,
  type InputAction,
  type InputEvent,
  type InputMode,
  type Unsubscribe,
} from '@salon/core/ports';
import { isArrow } from '../direction.ts';
import { createHistoryTrap } from './history-trap.ts';
import { INPUT_MODE_ATTRIBUTE, createKeyRepeatCue, writeInputMode } from './root-attributes.ts';
import { editsText, isTextEntry } from './text-entry.ts';
import type { InputSourceHandle, InputSourceOptions, KeyLogEntry } from './types.ts';

type Listener = (event: InputEvent) => boolean | void;
type RawKey = NonNullable<InputEvent['raw']>;
type Phase = InputEvent['phase'];

/** A key held now: from its `down` (or first `repeat`) to its `up`. */
interface Press {
  readonly action: InputAction;
  readonly downAt: number;
  /** The browser's time of its last `keydown`: when the key said it was held, not when it was read. */
  seen: number;
  readonly raw: RawKey;
  /** Consumed on its `down`: its repeats and its `up` keep their default prevented too. */
  consumed: boolean;
}

/** Keys that only modify another, or lock one: pressed alone they don't make the mode `keys`. */
const MODIFIER_KEYS: readonly string[] = [
  'Alt',
  'AltGraph',
  'CapsLock',
  'Control',
  'Fn',
  'FnLock',
  'Hyper',
  'Meta',
  'NumLock',
  'OS',
  'ScrollLock',
  'Shift',
  'Super',
  'Symbol',
  'SymbolLock',
];

/** A browser or system shortcut (Ctrl+R, Alt+←, ⌘W): the browser's, never an action. */
const isShortcut = (raw: KeyboardEvent): boolean => raw.ctrlKey || raw.altKey || raw.metaKey;

/**
 * Typing, when it lands in a text field: a key that edits text, or an IME composing (`isComposing`,
 * keyCode 229). It stays with the field: no action, no key-log entry, no change of mode.
 */
const types = (raw: KeyboardEvent): boolean =>
  editsText(raw.key) || raw.isComposing || raw.keyCode === 229;

/**
 * Which key: by code when there is one, because webOS may name the same key `'Unidentified'` on
 * its down and `''` on its up (PLT-03); by name otherwise.
 */
const keyOf = (raw: RawKey): string => (raw.keyCode === 0 ? raw.key : `kc:${String(raw.keyCode)}`);

/**
 * After a key-delivered Back, how long the input source waits for the `popstate` a TV browser may
 * add for the same press (ports/input.ts: "until the next key press or a generous timeout"), so a
 * slow TV can't make one press two. A browser's Back pressed this soon after Escape is lost: rare.
 */
export const BACK_PAIR_MS = 2000;

/**
 * Chromium on Android flags no repeat of a held key: each one comes as another `keydown`. It is a repeat
 * all the same when its press isn't over: no key-up yet, from a key that says them, and not silent for
 * longer than this (a lost key-up).
 */
export const HELD_SILENCE_MS = 1000;

/** Read later than this, an event's stamp isn't the clock's time: one made by an app can carry 0. */
const LATE_MS = 5000;

/** The keys that say a key-up, or don't, together: the pad's are one part of a remote. Others by code. */
const kin = (id: string, action: InputAction): string =>
  isArrow(action) || action === 'ok' ? 'pad' : id;

/** A Back the trap caught has no key: its key-log entry names the way it came instead. */
const NO_KEY: RawKey = { key: '', code: '', keyCode: 0 };

const rawOf = (raw: KeyboardEvent): RawKey => ({
  key: raw.key,
  code: raw.code,
  // The only name webOS gives some remote keys (`kc:461`, PLT-03).
  keyCode: raw.keyCode,
});

export function createInputSource(options: InputSourceOptions): InputSourceHandle {
  const { document: doc, window: win, keys, clock, keyLog } = options;
  const trap = options.history === undefined ? undefined : createHistoryTrap(options.history);
  /** The profile takes Back from a history step (PLT-03's `backDelivery`). */
  const historyBack = (options.backDelivery ?? START_BACK_DELIVERY).includes('popstate');
  const root = doc.documentElement;
  const mode = writable<InputMode>(options.mode);
  writeInputMode(root, mode.get());
  const stopWriting = mode.subscribe((value) => writeInputMode(root, value));
  const cue = createKeyRepeatCue(root, clock);
  let listeners: readonly Listener[] = [];
  const held = new Map<string, Press>();
  /** The keys that have said a key-up (`kin`). */
  const saysUp = new Set<string>();
  /**
   * Keys pressed in a text field with no action (typing, a modifier, Tab, a shortcut): the field's
   * until their key-up, wherever their repeats and key-up land. Focus may leave the field while one
   * is still held (Enter commits it, Tab moves on): what lands outside then is no event and no log.
   */
  const fieldKeys = new Set<string>();
  /** Keys whose first `repeat` is in the key log: their later repeats are not. */
  const repeatLogged = new Set<string>();

  const log = (at: number, phase: Phase, raw: RawKey, action?: InputAction, consumed = false) => {
    const entry: KeyLogEntry = { at, phase, ...raw, consumed };
    keyLog?.(action === undefined ? entry : { ...entry, action });
  };

  /**
   * When a key came, by the browser's own time for it: a page that was busy reads it late, and the pace
   * of the presses and the time a key is held are the hand's, not the page's.
   */
  const cameAt = ({ timeStamp }: KeyboardEvent): number => {
    const now = clock.monotonic();
    return timeStamp > 0 && timeStamp < now && now - timeStamp <= LATE_MS ? timeStamp : now;
  };

  /**
   * A key's Back is waiting for its press's `popstate` (one press, one `back`): set when a key
   * delivers `back`, gone at the next key press, at the timeout, or when that `popstate` comes.
   */
  let pairing: Unsubscribe | undefined;
  const unpair = (): void => {
    pairing?.();
    pairing = undefined;
  };
  const pair = (): void => {
    unpair();
    pairing = clock.after(BACK_PAIR_MS, () => {
      pairing = undefined;
    });
  };

  /** In subscription order until one consumes: the PlaybackController, then the focus engine. */
  const dispatch = (event: InputEvent): boolean => {
    for (const listener of listeners) {
      // Unsubscribed by an earlier listener of this event: not called (ports/store.ts `Unsubscribe`).
      if (!listeners.includes(listener)) continue;
      if (listener(event) === true) return true;
    }
    return false;
  };

  const emit = (action: InputAction, phase: Phase, at: number, press: Press): boolean => {
    // Before the subscribers, so the move that follows is already instant (05 §2.9).
    if (isArrow(action) && phase === 'repeat') cue.repeat();
    if (isArrow(action) && phase === 'up') cue.release();
    return dispatch({
      action,
      phase,
      heldMs: Math.max(0, at - press.downAt),
      at,
      source: 'keys',
      raw: press.raw,
    });
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const raw = rawOf(event);
    const id = keyOf(raw);
    const before = held.get(id);
    const goesOn =
      before !== undefined &&
      saysUp.has(kin(id, before.action)) &&
      event.timeStamp - before.seen <= HELD_SILENCE_MS;
    const phase: Phase = event.repeat || goesOn ? 'repeat' : 'down';
    // A new press ends the wait for a key Back's `popstate`.
    if (phase === 'down') unpair();
    // After Leave stepped back to Salon's first entry, a Back key is the browser's (it leaves);
    // any other key means the user stayed, and the trap goes back in (Chrome: after an input).
    const letGo = trap?.released === true && keys(raw) === 'back';
    if (!letGo) trap?.arm();
    // A press is judged where its down came, not where its repeats land: the field's key stays the
    // field's, and the app's press stays the app's when its own action moved focus into a field.
    // A down ends whatever its key-up never ended (without an `up`), in a field or not.
    if (phase === 'down') {
      fieldKeys.delete(id);
      held.delete(id);
    } else if (fieldKeys.has(id)) return;
    const inField = !(phase === 'repeat' && held.has(id)) && isTextEntry(event.target);
    if (inField && types(event)) {
      fieldKeys.add(id);
      return;
    }
    const ours = !isShortcut(event) && !event.isComposing;
    // Tab in a field still shows the ring on the desktop; a modifier or a shortcut doesn't.
    if (ours && !MODIFIER_KEYS.includes(event.key)) mode.set('keys');
    const action = ours ? keys(raw) : undefined;
    // Nothing pressed in a text field reaches the key log unless it is an action (DESIGN.md §13).
    if (inField && action === undefined) {
      fieldKeys.add(id);
      return;
    }
    const at = cameAt(event);
    const logThis = phase === 'down' || !repeatLogged.has(id);
    if (phase === 'down') repeatLogged.delete(id);
    else repeatLogged.add(id);
    if (action === undefined || (letGo && action === 'back')) {
      if (logThis) log(at, phase, raw);
      return;
    }
    // A repeat continues its press; one whose down came before the page listened starts it.
    const press: Press =
      phase === 'repeat' && before !== undefined
        ? before
        : { action, downAt: at, seen: 0, raw, consumed: false };
    press.seen = event.timeStamp;
    held.set(id, press);
    const consumed = emit(action, phase, at, press);
    // A TV browser may add a `popstate` for the same press: it re-arms the trap, and that's all.
    if (action === 'back' && phase === 'down') pair();
    if (phase === 'down') press.consumed = consumed;
    const prevented = consumed || press.consumed;
    if (prevented) event.preventDefault();
    if (logThis) log(at, phase, raw, action, prevented);
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    const raw = rawOf(event);
    const id = keyOf(raw);
    repeatLogged.delete(id);
    // The field's key: no event and no log, even when it lands outside the field.
    if (fieldKeys.delete(id)) return;
    // Looked up first, so a press that began outside a field ends where it began, even when its
    // action moved focus into a field before the key-up (a Back, a Space, a digit).
    const press = held.get(id);
    if (press === undefined) {
      // In a field it is the field's; elsewhere not a press of the app's: unmapped, a shortcut, or
      // its down came before the page listened.
      if (!isTextEntry(event.target)) log(cameAt(event), 'up', raw);
      return;
    }
    const at = cameAt(event);
    saysUp.add(kin(id, press.action));
    held.delete(id);
    const prevented = emit(press.action, 'up', at, { ...press, raw }) || press.consumed;
    if (prevented) event.preventDefault();
    log(at, 'up', raw, press.action, prevented);
  };

  /** The window lost the keys: each held key ends with an `up` (a seek commits on release). */
  const onBlur = (): void => {
    const at = clock.monotonic();
    const presses = [...held.values()];
    held.clear();
    // `fieldKeys` stays: a typed key still held when the window comes back stays the field's. Each
    // id leaves on its key-up or its key's next down, so a stale one only hides an orphan event.
    repeatLogged.clear();
    for (const press of presses) emit(press.action, 'up', at, press);
  };

  /** Where the mouse was: a move event with the pointer still is no move. */
  let pointerAt: { readonly x: number; readonly y: number } | undefined;
  const onPointer = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' || event.pointerType === 'pen') {
      mode.set('touch');
      return;
    }
    // The mouse or the LG Magic Remote (US-13). Chromium sends a `pointermove` when content
    // scrolls under a still pointer: only a real move, or a press, makes the mode `pointer`.
    const was = pointerAt;
    pointerAt = { x: event.clientX, y: event.clientY };
    const still = was === undefined || (was.x === event.clientX && was.y === event.clientY);
    if (event.type === 'pointermove' && still) return;
    mode.set('pointer');
  };
  const onWheel = (): void => {
    mode.set('pointer');
  };

  /**
   * The end of a tap, a click, a press of the mouse: an input that counts as one for Chrome's
   * history intervention (the mouse's started at its `mousedown`), so the trap may go in.
   */
  const onActivation = (): void => {
    trap?.arm();
  };

  /** The browser stepped back in the history: one `back`, unless a key already gave it. */
  const onPopState = (event: PopStateEvent): void => {
    if (trap === undefined || !trap.popped(event.state)) return;
    const at = clock.monotonic();
    if (pairing !== undefined || !historyBack) {
      // The same press as a key's Back, or a profile whose Back isn't a history step.
      unpair();
      keyLog?.({ at, phase: 'down', ...NO_KEY, consumed: false, delivery: 'popstate' });
      return;
    }
    // One `down`, no `up` (ports/input.ts); in the mode of the moment (the phone's touch).
    const consumed = dispatch({ action: 'back', phase: 'down', heldMs: 0, at, source: mode.get() });
    keyLog?.({ at, phase: 'down', ...NO_KEY, action: 'back', consumed, delivery: 'popstate' });
  };

  /** The page came back (the back-forward cache): the trap reads where it is. */
  const onPageShow = (): void => {
    trap?.shown();
  };

  const passive = { capture: true, passive: true } as const;
  doc.addEventListener('keydown', onKeyDown);
  doc.addEventListener('keyup', onKeyUp);
  doc.addEventListener('pointerdown', onPointer, passive);
  doc.addEventListener('pointermove', onPointer, passive);
  doc.addEventListener('wheel', onWheel, passive);
  doc.addEventListener('pointerup', onActivation, passive);
  doc.addEventListener('click', onActivation, passive);
  win?.addEventListener('blur', onBlur);
  win?.addEventListener('popstate', onPopState);
  win?.addEventListener('pageshow', onPageShow);

  return {
    mode: { get: () => mode.get(), subscribe: (listener) => mode.subscribe(listener) },
    subscribe(listener): Unsubscribe {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
    exit: () => trap?.exit() ?? false,
    dispose() {
      doc.removeEventListener('keydown', onKeyDown);
      doc.removeEventListener('keyup', onKeyUp);
      doc.removeEventListener('pointerdown', onPointer, passive);
      doc.removeEventListener('pointermove', onPointer, passive);
      doc.removeEventListener('wheel', onWheel, passive);
      doc.removeEventListener('pointerup', onActivation, passive);
      doc.removeEventListener('click', onActivation, passive);
      win?.removeEventListener('blur', onBlur);
      win?.removeEventListener('popstate', onPopState);
      win?.removeEventListener('pageshow', onPageShow);
      unpair();
      listeners = [];
      held.clear();
      fieldKeys.clear();
      repeatLogged.clear();
      stopWriting();
      cue.clear();
      root.removeAttribute(INPUT_MODE_ATTRIBUTE);
    },
  };
}
