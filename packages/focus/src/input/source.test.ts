// The input source (US-11b) in happy-dom: key phases and hold time, consumption and defaults, text
// fields and shortcuts, the input mode and the two root attributes, the key log, blur and dispose.
// References: DESIGN.md §13, ADR-0006 §1, 03 §3.4.6, §3.4.10, 05 §2.8, §2.9, §5.7, §6.
import type { Clock, InputAction, InputEvent, InputMode, Unsubscribe } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdStage } from './hold.ts';
import {
  INPUT_MODE_ATTRIBUTE,
  KEY_REPEAT_ATTRIBUTE,
  KEY_REPEAT_STALE_MS,
  KEY_REPEAT_TAIL_MS,
} from './root-attributes.ts';
import { createInputSource, HELD_SILENCE_MS } from './source.ts';
import { editsText, isTextEntry } from './text-entry.ts';
import { INITIAL_INPUT_MODE, type InputSourceHandle, type KeyLogEntry } from './types.ts';

/** A stand-in for PLT-03's lookup: by key, then `kc:<keyCode>` (desktop keys and the LG's 461). */
const MAP: Readonly<Record<string, InputAction>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'ok',
  Escape: 'back',
  Backspace: 'back',
  ' ': 'playPause',
  '5': 'digit5',
  MediaPlayPause: 'playPause',
  'kc:461': 'back',
};
const lookup = ({ key, keyCode }: { key: string; keyCode: number }): InputAction | undefined =>
  MAP[key] ?? MAP[`kc:${String(keyCode)}`];

/** A manual clock: `advance` runs the timers that fall due, in time order. */
function manualClock() {
  let now = 0;
  let timers: { readonly at: number; readonly fn: () => void }[] = [];
  const clock: Pick<Clock, 'monotonic' | 'after'> = {
    monotonic: () => now,
    after(ms, fn): Unsubscribe {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
  };
  const advance = (ms: number): void => {
    const until = now + ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (due === undefined) break;
      timers = timers.filter((t) => t !== due);
      now = due.at;
      due.fn();
    }
    now = until;
  };
  return { clock, advance, pending: () => timers.length };
}

const html = document.documentElement;
let made: InputSourceHandle | undefined;
/** The test's clock: a browser stamps its events with the same one. */
let nowOf = (): number => 0;

afterEach(() => {
  made?.dispose();
  made = undefined;
  document.body.replaceChildren();
});

function setUp({ mode = 'keys', withLog = true }: { mode?: InputMode; withLog?: boolean } = {}) {
  const time = manualClock();
  nowOf = time.clock.monotonic;
  const log: KeyLogEntry[] = [];
  const input = createInputSource({
    document,
    window,
    keys: lookup,
    clock: time.clock,
    mode,
    ...(withLog ? { keyLog: (entry: KeyLogEntry) => void log.push(entry) } : {}),
  });
  made = input;
  const seen: InputEvent[] = [];
  input.subscribe((event) => void seen.push(event));
  return { input, seen, log, ...time };
}

interface KeyInit {
  readonly type?: 'keydown' | 'keyup';
  readonly repeat?: boolean;
  readonly target?: EventTarget;
  readonly keyCode?: number;
  readonly code?: string;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  readonly isComposing?: boolean;
  /** When the key was pressed, if the page read it later. */
  readonly timeStamp?: number;
}

function key(name: string, init: KeyInit = {}): KeyboardEvent {
  const { type = 'keydown', target = document.body, timeStamp = nowOf(), ...rest } = init;
  const event = new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, ...rest });
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  target.dispatchEvent(event);
  return event;
}
const up = (name: string, init: KeyInit = {}) => key(name, { ...init, type: 'keyup' });

function pointer(type: 'pointerdown' | 'pointermove', pointerType: string, x = 0, y = 0): void {
  document.body.dispatchEvent(
    new PointerEvent(type, { pointerType, clientX: x, clientY: y, bubbles: true }),
  );
}

const field = (type = 'text'): HTMLInputElement => {
  const element = document.createElement('input');
  element.type = type;
  document.body.append(element);
  return element;
};

describe('keys become actions through the key map (ADR-0006 §1; 05 §5.7)', () => {
  it('maps arrows, Enter = OK, Escape and Backspace = Back; an unmapped key gives nothing', () => {
    const { seen } = setUp();
    for (const name of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape']) {
      key(name);
    }
    key('Backspace');
    key('q');
    expect(seen.map((e) => e.action)).toEqual([
      'up',
      'down',
      'left',
      'right',
      'ok',
      'back',
      'back',
    ]);
    expect(seen[0]).toEqual({
      action: 'up',
      phase: 'down',
      heldMs: 0,
      at: 0,
      source: 'keys',
      raw: { key: 'ArrowUp', code: '', keyCode: 0 },
    });
  });

  it('finds a remote key by its code when the name is empty or Unidentified (LG 461, PLT-03)', () => {
    const { seen } = setUp();
    key('Unidentified', { keyCode: 461 });
    up('', { keyCode: 461 });
    // One press: webOS may name its down and its up differently; the code pairs them.
    expect(seen.map((e) => [e.action, e.phase])).toEqual([
      ['back', 'down'],
      ['back', 'up'],
    ]);
    expect(seen[1]?.raw).toEqual({ key: '', code: '', keyCode: 461 });
  });
});

describe('key phases and the hold (ADR-0006 §1 heldMs; US-42 AC2, US-14 AC2)', () => {
  it('gives down, repeat and up, each with how long the key has been held', () => {
    const { seen, advance } = setUp();
    key('ArrowDown');
    advance(300);
    key('ArrowDown', { repeat: true });
    advance(200);
    key('ArrowDown', { repeat: true });
    advance(50);
    up('ArrowDown');
    expect(seen.map((e) => [e.phase, e.heldMs, e.at])).toEqual([
      ['down', 0, 0],
      ['repeat', 300, 300],
      ['repeat', 500, 500],
      ['up', 550, 550],
    ]);
  });

  it('a repeat whose down came before the page listened starts the hold; a down after a lost key-up restarts it', () => {
    const { seen, advance } = setUp();
    key('ArrowRight', { repeat: true });
    advance(100);
    key('ArrowRight', { repeat: true });
    advance(400);
    key('ArrowRight'); // its key-up never came: a new press
    advance(100);
    up('ArrowRight');
    expect(seen.map((e) => [e.phase, e.heldMs])).toEqual([
      ['repeat', 0],
      ['repeat', 100],
      ['down', 0],
      ['up', 100],
    ]);
  });

  describe('repeats that no browser flags (Chromium on Android): one `keydown` after another', () => {
    const phases = (seen: readonly InputEvent[]): (string | number)[][] =>
      seen.map((e) => [e.action, e.phase, e.heldMs]);

    it('from a key that says its key-up they are one press, held', () => {
      const { seen, advance } = setUp();
      key('ArrowUp');
      up('ArrowUp');
      seen.length = 0;
      key('ArrowDown');
      advance(400);
      key('ArrowDown');
      advance(50);
      key('ArrowDown');
      up('ArrowDown');
      key('ArrowDown');
      expect(phases(seen)).toEqual([
        ['down', 'down', 0],
        ['down', 'repeat', 400],
        ['down', 'repeat', 450],
        ['down', 'up', 450],
        ['down', 'down', 0],
      ]);
    });

    it('OK held is one OK; it says a key-up for the arrows, and they for it', () => {
      const { seen } = setUp();
      key('ArrowDown');
      up('ArrowDown');
      key('Enter');
      key('Enter');
      key('Enter');
      expect(seen.slice(2).map((e) => e.phase)).toEqual(['down', 'repeat', 'repeat']);
    });

    it('a key that has said no key-up so far: each is a press, as a TV may send Back', () => {
      const { seen, advance } = setUp();
      key('ArrowDown');
      up('ArrowDown');
      key('Escape');
      advance(300);
      key('Escape');
      expect(phases(seen).slice(2)).toEqual([
        ['back', 'down', 0],
        ['back', 'down', 0],
      ]);
    });

    it('silent for more than a second: its key-up is lost, and this is a new press', () => {
      const { seen, advance } = setUp();
      key('ArrowDown');
      up('ArrowDown');
      key('ArrowDown');
      advance(HELD_SILENCE_MS);
      key('ArrowDown');
      advance(HELD_SILENCE_MS + 1);
      key('ArrowDown');
      expect(seen.slice(2).map((e) => e.phase)).toEqual(['down', 'repeat', 'down']);
    });

    it('to a page that was busy, it is when they were pressed that counts', () => {
      const { seen, advance } = setUp();
      key('ArrowDown');
      up('ArrowDown');
      key('ArrowDown');
      advance(3_000);
      key('ArrowDown', { timeStamp: 400 });
      key('ArrowDown', { timeStamp: 450 });
      expect(seen.slice(2).map((e) => e.phase)).toEqual(['down', 'repeat', 'repeat']);
    });
  });

  describe('a key read late, by a page that was busy', () => {
    it('a stamp of 0 is no time, in the page’s first seconds too: its press isn’t a long one', () => {
      const { seen, advance } = setUp();
      advance(4_900);
      key('ArrowDown', { timeStamp: 0 });
      advance(200);
      up('ArrowDown', { timeStamp: 5_050 });
      expect(seen.map((e) => [e.at, e.heldMs])).toEqual([
        [4_900, 0],
        [5_050, 150],
      ]);
    });

    it('came when the browser says, and was held for as long as the hand held it', () => {
      const { seen, log, advance } = setUp();
      advance(1_000);
      key('ArrowDown', { timeStamp: 700 });
      up('ArrowDown', { timeStamp: 780 });
      key('ArrowDown');
      expect(seen.map((e) => [e.phase, e.at, e.heldMs])).toEqual([
        ['down', 700, 0],
        ['up', 780, 80],
        ['down', 1_000, 0],
      ]);
      expect(log.map((e) => e.at)).toEqual([700, 780, 1_000]);
    });

    it.each([
      ['0, as an event made by an app can carry', 0],
      ['after now', 9_001],
    ])('a stamp that isn’t the clock’s (%s): it came now', (_name, timeStamp) => {
      const { seen, advance } = setUp();
      advance(9_000);
      key('ArrowDown', { timeStamp });
      up('ArrowDown', { timeStamp });
      expect(seen.map((e) => [e.at, e.heldMs])).toEqual([
        [9_000, 0],
        [9_000, 0],
      ]);
    });

    it('its press’s down had no stamp of the clock’s, its key-up has one before it: not held', () => {
      const { seen, advance } = setUp();
      advance(9_000);
      key('ArrowDown', { timeStamp: 0 });
      up('ArrowDown', { timeStamp: 8_900 });
      expect(seen.map((e) => e.heldMs)).toEqual([0, 0]);
    });
  });

  it('a key-up without its down (pressed before the page listened) is no event', () => {
    const { seen } = setUp();
    up('ArrowLeft');
    expect(seen).toEqual([]);
  });

  it('holdStage counts the thresholds a hold has reached: the seek’s 10, 30, 60 s (05 §6.3)', () => {
    const steps = [10, 30, 60];
    expect(
      [0, 999, 1000, 2999, 3000, 9000].map((ms) => steps[holdStage(ms, [1000, 3000])]),
    ).toEqual([10, 10, 30, 30, 60, 60]);
    expect(holdStage(2500, [2000])).toBe(1);
    expect(holdStage(500, [])).toBe(0);
  });

  it('when the window loses focus, each held key ends with an up, so a seek still commits on release', () => {
    const { seen, advance } = setUp();
    key('ArrowLeft');
    key('Enter');
    advance(700);
    window.dispatchEvent(new Event('blur'));
    expect(seen.slice(2).map((e) => [e.action, e.phase, e.heldMs])).toEqual([
      ['left', 'up', 700],
      ['ok', 'up', 700],
    ]);
    // Their real key-ups, if they come later, find no press.
    up('ArrowLeft');
    expect(seen).toHaveLength(4);
  });
});

describe('subscribers and defaults (03 §3.4.6, ports/input.ts)', () => {
  it('calls the subscribers in order until one consumes; the default is prevented only then', () => {
    const { input } = setUp();
    const calls: string[] = [];
    input.subscribe((event) => {
      calls.push('engine');
      return event.action === 'down';
    });
    input.subscribe(() => void calls.push('shell'));
    expect(key('ArrowDown').defaultPrevented).toBe(true);
    expect(calls).toEqual(['engine']);
    expect(key('ArrowUp').defaultPrevented).toBe(false);
    expect(calls).toEqual(['engine', 'engine', 'shell']);
  });

  it('a press consumed on its down keeps its repeats and key-up prevented (Space never clicks after play/pause)', () => {
    const { input } = setUp();
    input.subscribe((event) => event.action === 'playPause' && event.phase === 'down');
    expect(key(' ').defaultPrevented).toBe(true);
    expect(key(' ', { repeat: true }).defaultPrevented).toBe(true);
    expect(up(' ').defaultPrevented).toBe(true);
    // A press not consumed on its down keeps its default throughout.
    expect(key('5').defaultPrevented).toBe(false);
    expect(up('5').defaultPrevented).toBe(false);
  });

  it('a listener unsubscribed by an earlier one is not called for that event; unsubscribe stops it', () => {
    const { input, seen } = setUp();
    const later = vi.fn();
    let stopLater: Unsubscribe = () => undefined;
    input.subscribe(() => {
      stopLater();
    });
    stopLater = input.subscribe(later);
    key('ArrowDown');
    expect(later).not.toHaveBeenCalled();
    expect(seen).toHaveLength(1);
  });
});

describe('text fields and shortcuts (05 §5.7, §6.2)', () => {
  it('a text field keeps what types: Backspace, Space, digits and letters; Escape, arrows and Enter still act', () => {
    const { seen, log } = setUp({ mode: 'pointer' });
    const text = field();
    for (const name of ['Backspace', ' ', '5', 'p', 'Delete']) {
      expect(key(name, { target: text }).defaultPrevented).toBe(false);
      up(name, { target: text });
    }
    expect(seen).toEqual([]);
    expect(log).toEqual([]); // nothing typed reaches the key log
    expect(html.getAttribute(INPUT_MODE_ATTRIBUTE)).toBe('pointer'); // typing is not the D-pad
    key('Escape', { target: text });
    key('ArrowDown', { target: text });
    key('Enter', { target: text });
    key('Unidentified', { target: text, keyCode: 461 }); // the LG's Back is not typing
    expect(seen.map((e) => e.action)).toEqual(['back', 'down', 'ok', 'back']);
  });

  it('an IME composing in a field is the field’s; a textarea and an editable element take text too', () => {
    const { seen, log } = setUp();
    const text = field();
    key('Unidentified', { target: text, keyCode: 229 });
    key('Enter', { target: text, isComposing: true });
    const area = document.createElement('textarea');
    document.body.append(area);
    key('Backspace', { target: area });
    expect(seen).toEqual([]);
    expect(log).toEqual([]);
  });

  it('a checkbox or a button takes no text: its keys are the app’s', () => {
    const { seen } = setUp();
    key(' ', { target: field('checkbox') });
    key('Backspace', { target: field('button') });
    expect(seen.map((e) => e.action)).toEqual(['playPause', 'back']);
  });

  it('a shortcut (Ctrl, Alt, Meta) is the browser’s: no action, the default kept (Alt+← goes back through the history)', () => {
    const { input, seen } = setUp({ mode: 'pointer' });
    input.subscribe(() => true);
    expect(key('ArrowLeft', { altKey: true }).defaultPrevented).toBe(false);
    expect(key('Enter', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(key('ArrowDown', { metaKey: true }).defaultPrevented).toBe(false);
    expect(seen).toEqual([]);
    expect(html.getAttribute(INPUT_MODE_ATTRIBUTE)).toBe('pointer');
  });

  it('knows what takes typed text, and which keys edit it', () => {
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    document.body.append(editable);
    expect(isTextEntry(field())).toBe(true);
    expect(isTextEntry(field('password'))).toBe(true);
    expect(isTextEntry(field('url'))).toBe(true);
    expect(isTextEntry(document.createElement('textarea'))).toBe(true);
    expect(isTextEntry(editable)).toBe(true);
    expect(isTextEntry(field('radio'))).toBe(false);
    expect(isTextEntry(document.createElement('button'))).toBe(false);
    expect(isTextEntry(document)).toBe(false);
    expect(isTextEntry(null)).toBe(false);
    expect(
      ['a', ' ', '7', 'é', '😀', 'Backspace', 'Delete', 'Dead', 'Process'].every(editsText),
    ).toBe(true);
    expect(['Enter', 'Escape', 'Tab', 'ArrowUp', 'Unidentified', ''].some(editsText)).toBe(false);
  });
});

describe('a press belongs where its down came (brief §9; DESIGN.md §13)', () => {
  const button = (): HTMLButtonElement => {
    const element = document.createElement('button');
    document.body.append(element);
    return element;
  };

  it('a typed key still held when Enter commits the field: its repeats and key-up land outside and stay unlogged', () => {
    const { input, seen, log } = setUp();
    const password = field('password');
    const submit = button();
    // The login form's onCommit: OK in the field moves the focus to the submit button at once.
    input.subscribe((event) => {
      if (event.action !== 'ok' || event.phase !== 'down') return false;
      submit.focus();
      return true;
    });
    const x = { code: 'KeyX', keyCode: 88 };
    const enter = { code: 'Enter', keyCode: 13 };
    key('x', { ...x, target: password });
    key('Enter', { ...enter, target: password });
    key('x', { ...x, target: submit, repeat: true });
    up('x', { ...x, target: submit });
    up('Enter', { ...enter, target: submit });
    expect(seen.map((e) => [e.action, e.phase])).toEqual([
      ['ok', 'down'],
      ['ok', 'up'],
    ]);
    expect(log.map((e) => [e.code, e.phase])).toEqual([
      ['Enter', 'down'],
      ['Enter', 'up'],
    ]);
  });

  it('Tab out of a field with a character held: neither is logged; Tab still shows the ring', () => {
    const { input, seen, log } = setUp({ mode: 'pointer' });
    const password = field('password');
    const next = button();
    const y = { code: 'KeyY', keyCode: 89 };
    const tab = { code: 'Tab', keyCode: 9 };
    key('y', { ...y, target: password });
    key('Tab', { ...tab, target: password });
    up('y', { ...y, target: next });
    up('Tab', { ...tab, target: next });
    expect(seen).toEqual([]);
    expect(log).toEqual([]);
    expect(input.mode.get()).toBe('keys');
  });

  it('a modifier, a dead key, an IME key or a shortcut pressed in a field is not logged, nor its repeats or key-up', () => {
    const { input, seen, log } = setUp({ mode: 'pointer' });
    const text = field('password');
    const elsewhere = button();
    const pressed: readonly (readonly [string, string])[] = [
      ['Shift', 'ShiftLeft'],
      ['CapsLock', 'CapsLock'],
      ['AltGraph', 'AltRight'],
      ['Dead', 'BracketLeft'],
      ['Process', 'KeyA'],
    ];
    for (const [name, code] of pressed) {
      key(name, { target: text, code });
      key(name, { target: text, code, repeat: true });
      up(name, { target: elsewhere, code });
    }
    key('Control', { target: text, code: 'ControlLeft', ctrlKey: true });
    key('v', { target: text, code: 'KeyV', ctrlKey: true });
    up('v', { target: text, code: 'KeyV', ctrlKey: true });
    up('Control', { target: text, code: 'ControlLeft' });
    up('q', { target: text, code: 'KeyQ' }); // a key-up in a field whose down the page never saw
    expect(seen).toEqual([]);
    expect(log).toEqual([]);
    expect(input.mode.get()).toBe('pointer'); // nothing typed is the D-pad
    // Its key-up lost, the field's key is the app's again on its next down outside a field.
    key('Shift', { target: text, code: 'ShiftLeft' });
    key('Shift', { code: 'ShiftLeft' });
    expect(log.map((e) => [e.key, e.phase])).toEqual([['Shift', 'down']]);
  });

  it('a press that began outside a field ends there, even when its action focused a field before the key-up', () => {
    const { input, seen, log, advance } = setUp();
    const search = field();
    input.subscribe((event) => {
      if (event.action !== 'back' || event.phase !== 'down') return false;
      search.focus(); // Back returns to the search field
      return true;
    });
    const backspace = { code: 'Backspace', keyCode: 8 };
    key('Backspace', backspace);
    advance(200);
    // Still the app's Back: its repeat doesn't erase the field, its key-up ends the press.
    expect(key('Backspace', { ...backspace, target: search, repeat: true }).defaultPrevented).toBe(
      true,
    );
    advance(100);
    expect(up('Backspace', { ...backspace, target: search }).defaultPrevented).toBe(true);
    expect(seen.map((e) => [e.action, e.phase, e.heldMs])).toEqual([
      ['back', 'down', 0],
      ['back', 'repeat', 200],
      ['back', 'up', 300],
    ]);
    // Nothing left held: a later blur sends no stale up.
    window.dispatchEvent(new Event('blur'));
    expect(seen).toHaveLength(3);
    expect(log.map((e) => [e.phase, e.action, e.consumed])).toEqual([
      ['down', 'back', true],
      ['repeat', 'back', true],
      ['up', 'back', true],
    ]);
    // A new Backspace in the field types again.
    key('Backspace', { ...backspace, target: search });
    expect(seen).toHaveLength(3);
  });

  it('a down in a field ends the app’s press whose key-up was lost: no stale up on the next blur', () => {
    const { seen } = setUp();
    key(' '); // play/pause; its key-up never comes
    key(' ', { target: field() }); // typed in a field
    up(' ', { target: field() });
    window.dispatchEvent(new Event('blur'));
    expect(seen.map((e) => [e.action, e.phase])).toEqual([['playPause', 'down']]);
  });

  it('a typed key still held when the window comes back stays the field’s; its next down outside is logged', () => {
    const { seen, log } = setUp();
    const z = { code: 'KeyZ', keyCode: 90 };
    key('z', { ...z, target: field('password') });
    window.dispatchEvent(new Event('blur'));
    key('z', { ...z, repeat: true });
    up('z', z);
    expect(log).toEqual([]);
    key('z', z);
    expect(log.map((e) => [e.key, e.phase])).toEqual([['z', 'down']]);
    expect(seen).toEqual([]);
  });
});

describe('data-key-repeat while an arrow is held (05 §2.9; 03 §3.4.10)', () => {
  it('is set on an arrow’s first repeat, before the subscribers see it, and goes 100 ms after the key-up', () => {
    const { input, advance } = setUp();
    const attributeWhenSeen: boolean[] = [];
    input.subscribe(() => void attributeWhenSeen.push(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)));
    key('ArrowDown');
    expect(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(false); // a single press animates
    key('ArrowDown', { repeat: true });
    key('ArrowDown', { repeat: true });
    up('ArrowDown');
    expect(attributeWhenSeen).toEqual([false, true, true, true]);
    advance(KEY_REPEAT_TAIL_MS - 1);
    expect(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(true);
    advance(1);
    expect(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(false);
  });

  it('a repeat within the 100 ms keeps it; a key-up that never comes ends it after a second without repeats', () => {
    const { advance, pending } = setUp();
    key('ArrowRight', { repeat: true });
    up('ArrowRight');
    advance(50);
    key('ArrowRight', { repeat: true });
    advance(KEY_REPEAT_TAIL_MS);
    expect(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(true);
    advance(KEY_REPEAT_STALE_MS - KEY_REPEAT_TAIL_MS - 1);
    expect(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(true);
    advance(1);
    expect(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(false);
    expect(pending()).toBe(0);
  });

  it('only arrows: a held OK or Back leaves motion alone; a blur ends it like a key-up', () => {
    const { advance } = setUp();
    key('Enter', { repeat: true });
    key('Escape', { repeat: true });
    expect(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(false);
    key('ArrowUp', { repeat: true });
    window.dispatchEvent(new Event('blur'));
    advance(KEY_REPEAT_TAIL_MS);
    expect(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(false);
  });
});

describe('data-input and the mode store (05 §2.8, §5.6; US-13)', () => {
  it('starts from the UI mode: keys on TV, touch on a phone, the mouse on the desktop', () => {
    expect(INITIAL_INPUT_MODE).toEqual({ tv: 'keys', touch: 'touch', desktop: 'pointer' });
    const { input } = setUp({ mode: 'touch' });
    expect(input.mode.get()).toBe('touch');
    expect(html.getAttribute(INPUT_MODE_ATTRIBUTE)).toBe('touch');
  });

  it('a key makes it keys; a real mouse move or a press makes it pointer; a touch or a pen makes it touch', () => {
    const { input } = setUp({ mode: 'pointer' });
    const modes: InputMode[] = [];
    input.mode.subscribe((mode) => void modes.push(mode));
    key('ArrowDown');
    expect(html.getAttribute(INPUT_MODE_ATTRIBUTE)).toBe('keys');
    pointer('pointermove', 'mouse', 10, 10); // the first move only says where the mouse is
    pointer('pointermove', 'mouse', 10, 10); // content scrolled under a still pointer
    expect(input.mode.get()).toBe('keys');
    pointer('pointermove', 'mouse', 12, 10);
    expect(html.getAttribute(INPUT_MODE_ATTRIBUTE)).toBe('pointer');
    pointer('pointerdown', 'touch');
    expect(html.getAttribute(INPUT_MODE_ATTRIBUTE)).toBe('touch');
    key('Enter');
    pointer('pointerdown', 'mouse', 12, 10);
    key('ArrowUp');
    pointer('pointermove', 'pen', 1, 1);
    key('ArrowUp');
    document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    expect(modes).toEqual([
      'keys',
      'pointer',
      'touch',
      'keys',
      'pointer',
      'keys',
      'touch',
      'keys',
      'pointer',
    ]);
  });

  it('a modifier pressed alone, a shortcut or typing in a field leaves the mode; any other key makes it keys', () => {
    const { input } = setUp({ mode: 'pointer' });
    key('Shift');
    key('Control', { ctrlKey: true });
    key('c', { ctrlKey: true });
    key('a', { target: field() });
    expect(input.mode.get()).toBe('pointer');
    key('Tab'); // unmapped, but the keyboard: the ring shows on the desktop again
    expect(input.mode.get()).toBe('keys');
  });
});

describe('the key log (ADR-0006 §1; US-14 AC1; DIAG-10)', () => {
  it('records each down, the first repeat of a press and each up, mapped or not, with what consumed it', () => {
    const { input, log, advance } = setUp();
    input.subscribe((event) => event.action === 'down');
    key('ArrowDown', { code: 'ArrowDown', keyCode: 40 });
    advance(300);
    key('ArrowDown', { code: 'ArrowDown', keyCode: 40, repeat: true });
    key('ArrowDown', { code: 'ArrowDown', keyCode: 40, repeat: true });
    up('ArrowDown', { code: 'ArrowDown', keyCode: 40 });
    key('Info', { keyCode: 457 });
    key('Info', { keyCode: 457, repeat: true });
    key('Info', { keyCode: 457, repeat: true });
    up('Info', { keyCode: 457 });
    key('r', { ctrlKey: true, keyCode: 82 });
    const down = { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, action: 'down' };
    expect(log).toEqual([
      { at: 0, phase: 'down', ...down, consumed: true },
      { at: 300, phase: 'repeat', ...down, consumed: true },
      { at: 300, phase: 'up', ...down, consumed: true },
      { at: 300, phase: 'down', key: 'Info', code: '', keyCode: 457, consumed: false },
      { at: 300, phase: 'repeat', key: 'Info', code: '', keyCode: 457, consumed: false },
      { at: 300, phase: 'up', key: 'Info', code: '', keyCode: 457, consumed: false },
      { at: 300, phase: 'down', key: 'r', code: '', keyCode: 82, consumed: false },
    ]);
  });

  it('logs only keys received: not the up a blur makes; a source without a log works the same', () => {
    const { log } = setUp();
    key('ArrowUp');
    window.dispatchEvent(new Event('blur'));
    expect(log.map((entry) => entry.phase)).toEqual(['down']);
    made?.dispose();
    const bare = setUp({ withLog: false });
    key('ArrowUp');
    expect(bare.seen).toHaveLength(1);
  });
});

describe('dispose()', () => {
  it('removes the listeners, the timers and both root attributes', () => {
    const { input, seen, pending } = setUp();
    key('ArrowDown', { repeat: true });
    expect(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(true);
    input.dispose();
    made = undefined;
    expect(html.hasAttribute(KEY_REPEAT_ATTRIBUTE)).toBe(false);
    expect(html.hasAttribute(INPUT_MODE_ATTRIBUTE)).toBe(false);
    expect(pending()).toBe(0);
    key('ArrowDown');
    pointer('pointerdown', 'touch');
    window.dispatchEvent(new Event('blur'));
    expect(seen).toHaveLength(1);
    expect(input.mode.get()).toBe('keys');
  });
});
