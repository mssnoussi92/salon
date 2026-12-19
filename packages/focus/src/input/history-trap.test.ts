// The history trap (US-12; ADR-0006 §4; 03 §3.6; DESIGN.md §14) through the input source, in
// happy-dom with a stand-in for the tab's session history: entries of documents, a `popstate` on
// `window` for a step inside Salon's document, none for a step to another page (a page load).
// `back()` is the user's Back: the browser's button, Alt+←, the Android gesture.
import type {
  BackDeliveries,
  Clock,
  InputAction,
  InputEvent,
  InputMode,
  Unsubscribe,
} from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import { markOf, type TrapHistory } from './history-trap.ts';
import { BACK_PAIR_MS, createInputSource } from './source.ts';
import type { InputSourceHandle, KeyLogEntry } from './types.ts';

const MAP: Readonly<Record<string, InputAction>> = {
  ArrowDown: 'down',
  Enter: 'ok',
  Escape: 'back',
  Backspace: 'back',
  'kc:461': 'back',
};
const lookup = ({ key, keyCode }: { key: string; keyCode: number }): InputAction | undefined =>
  MAP[key] ?? MAP[`kc:${String(keyCode)}`];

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
    now += ms;
    const due = timers.filter((t) => t.at <= now);
    timers = timers.filter((t) => t.at > now);
    due.forEach((t) => t.fn());
  };
  return { clock, advance, pending: () => timers.length };
}

interface Entry {
  readonly state: unknown;
  readonly url: string;
  /** Entries of one document traverse with a `popstate`; another document is a page load. */
  readonly doc: number;
}

const SALON = 'http://salon.example/';

/**
 * A tab: `pagesBefore` pages of other sites, then Salon's entry, current. `salonDoc` gives the
 * pages before Salon's document instead (a fragment entry, an earlier load of Salon).
 */
function fakeTab({
  pagesBefore = 1,
  before,
  current = null,
}: { pagesBefore?: number; before?: readonly Entry[]; current?: unknown } = {}) {
  const entries: Entry[] = [
    ...(before ??
      Array.from({ length: pagesBefore }, (_, i) => ({
        state: null,
        url: `http://elsewhere.example/${String(i)}`,
        doc: 0,
      }))),
    { state: current, url: `${SALON}#/home`, doc: 1 },
  ];
  let index = entries.length - 1;
  let left: string | undefined;
  let refuse = 0;
  const at = (i: number): Entry => {
    const entry = entries[i];
    if (entry === undefined) throw new Error(`no entry ${String(i)}`);
    return entry;
  };
  const traverse = (to: number): void => {
    if (to < 0 || to >= entries.length) return; // nothing there: the browser does nothing
    const from = at(index);
    index = to;
    const target = at(to);
    if (target.doc !== from.doc) {
      left = target.url;
      return;
    }
    window.dispatchEvent(new PopStateEvent('popstate', { state: target.state }));
  };
  const history: TrapHistory & { pushes: number } = {
    pushes: 0,
    get state() {
      return at(index).state;
    },
    get length() {
      return entries.length;
    },
    pushState(state: unknown, _unused: string, url?: string | URL | null) {
      if (refuse > 0) {
        refuse -= 1;
        throw new Error('SecurityError: too many calls');
      }
      history.pushes += 1;
      const now = at(index);
      entries.splice(index + 1);
      entries.push({ state, url: url == null ? now.url : `${SALON}${String(url)}`, doc: now.doc });
      index += 1;
    },
    replaceState(state: unknown, _unused: string, url?: string | URL | null) {
      const now = at(index);
      entries[index] = { ...now, state, url: url == null ? now.url : `${SALON}${String(url)}` };
    },
    go: (delta: number) => traverse(index + delta),
  };
  return {
    history,
    entries,
    /** The user's Back: the browser's button, Alt+←, the Android gesture. */
    back: () => traverse(index - 1),
    forward: () => traverse(index + 1),
    index: () => index,
    current: () => at(index),
    /** Where the tab went when it left Salon's document. */
    left: () => left,
    /** The next `n` pushes throw, as Safari does past its limit. */
    refuse(n: number) {
      refuse = n;
    },
    /** The user typed a new fragment into the address bar: an entry that isn't Salon's. */
    fragment(hash: string) {
      entries.splice(index + 1);
      entries.push({ state: null, url: `${SALON}${hash}`, doc: at(index).doc });
      index += 1;
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    },
    /** The back-forward cache brings Salon's page back at entry `i`. */
    restore(i: number) {
      index = i;
      window.dispatchEvent(new Event('pageshow'));
    },
  };
}

let made: InputSourceHandle | undefined;
afterEach(() => {
  made?.dispose();
  made = undefined;
  document.body.replaceChildren();
});

type Tab = ReturnType<typeof fakeTab>;

function setUp(
  tab: Tab = fakeTab(),
  { mode = 'keys', backDelivery }: { mode?: InputMode; backDelivery?: BackDeliveries } = {},
) {
  const time = manualClock();
  const log: KeyLogEntry[] = [];
  const input = createInputSource({
    document,
    window,
    keys: lookup,
    clock: time.clock,
    mode,
    keyLog: (entry) => void log.push(entry),
    history: tab.history,
    ...(backDelivery === undefined ? {} : { backDelivery }),
  });
  made = input;
  const seen: InputEvent[] = [];
  let consume = true;
  input.subscribe((event) => {
    seen.push(event);
    return consume;
  });
  const consuming = (value: boolean): void => {
    consume = value;
  };
  return { input, tab, seen, log, consuming, ...time };
}

function key(name: string, keyCode = 0): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: name,
    keyCode,
    bubbles: true,
    cancelable: true,
  });
  document.body.dispatchEvent(event);
  document.body.dispatchEvent(new KeyboardEvent('keyup', { key: name, keyCode, bubbles: true }));
  return event;
}

const tap = (): void =>
  void document.body.dispatchEvent(
    new PointerEvent('pointerup', { pointerType: 'touch', bubbles: true }),
  );

/** The `back`s the subscribers saw, as `phase:source`. */
const backs = (seen: readonly InputEvent[]): string[] =>
  seen.filter((e) => e.action === 'back').map((e) => `${e.phase}:${e.source}`);

describe('the trap (ADR-0006 §4; US-12 AC4)', () => {
  it('marks Salon’s entry as its base at start, keeps its address, and pushes nothing before an input', () => {
    const { tab } = setUp();
    expect(tab.current()).toEqual({
      state: { salon: 'base', depth: 1 },
      url: `${SALON}#/home`,
      doc: 1,
    });
    expect(tab.history.pushes).toBe(0);
    expect(tab.entries).toHaveLength(2);
  });

  it('the first key pushes one trap; no more however many inputs: at most one entry', () => {
    const { tab } = setUp();
    key('ArrowDown');
    expect(tab.history.pushes).toBe(1);
    expect(tab.current().state).toEqual({ salon: 'trap', depth: 2 });
    expect(tab.current().url).toBe(`${SALON}#/home`);
    for (let i = 0; i < 5; i += 1) key('ArrowDown');
    tap();
    document.body.click();
    expect(tab.history.pushes).toBe(1);
    expect(tab.entries).toHaveLength(3);
  });

  it('the end of a tap arms it (Chrome counts a touch at its end), and so does a click', () => {
    const tapped = setUp();
    tap();
    expect(tapped.tab.current().state).toEqual({ salon: 'trap', depth: 2 });
    made?.dispose();

    const clicked = setUp();
    document.body.click();
    expect(clicked.tab.current().state).toEqual({ salon: 'trap', depth: 2 });
  });

  it('the browser’s Back is one back: a down, no up, in the input mode; the trap goes back in', () => {
    const { tab, seen } = setUp(fakeTab(), { mode: 'touch' });
    tap();
    tab.back();
    expect(backs(seen)).toEqual(['down:touch']);
    expect(seen[0]).toMatchObject({ action: 'back', heldMs: 0 });
    expect(seen[0]?.raw).toBeUndefined();
    // Back on the trap, the page still Salon's: nothing left.
    expect(tab.current().state).toEqual({ salon: 'trap', depth: 2 });
    expect(tab.left()).toBeUndefined();
    expect(tab.entries).toHaveLength(3);
  });

  it('every Back the same, consumed or not: ten Backs, ten backs, and the history never grows', () => {
    const { tab, seen, consuming } = setUp();
    key('ArrowDown');
    for (let i = 0; i < 10; i += 1) {
      consuming(i % 2 === 0);
      tab.back();
    }
    expect(backs(seen)).toHaveLength(10);
    expect(tab.entries).toHaveLength(3);
    expect(tab.left()).toBeUndefined();
  });

  it('a trap pushed again takes the address the browser went back to: the shell writes it again', () => {
    const { tab } = setUp();
    key('ArrowDown');
    // The router writes the top screen into the trap, keeping its state.
    tab.history.replaceState(tab.history.state, '', '#/movies/c/7');
    tab.back();
    expect(tab.current()).toMatchObject({
      state: { salon: 'trap', depth: 2 },
      url: `${SALON}#/home`,
    });
  });

  it('a key’s Back and the popstate a TV adds for the same press are one back', () => {
    const { tab, seen, log } = setUp();
    const press = key('Unidentified', 461);
    expect(press.defaultPrevented).toBe(true);
    tab.back();
    expect(backs(seen)).toEqual(['down:keys', 'up:keys']);
    // The trap is back in all the same, and the key log shows both ways.
    expect(tab.current().state).toEqual({ salon: 'trap', depth: 2 });
    expect(
      log.map(({ phase, keyCode, action, delivery }) => ({ phase, keyCode, action, delivery })),
    ).toEqual([
      { phase: 'down', keyCode: 461, action: 'back', delivery: undefined },
      { phase: 'up', keyCode: 461, action: 'back', delivery: undefined },
      { phase: 'down', keyCode: 0, action: undefined, delivery: 'popstate' },
    ]);
    // The next Back of the browser is a back again.
    tab.back();
    expect(backs(seen)).toEqual(['down:keys', 'up:keys', 'down:keys']);
  });

  it('the pairing ends at the next key press, or after a generous wait', () => {
    const next = setUp();
    key('Escape');
    key('ArrowDown');
    next.tab.back();
    expect(backs(next.seen)).toEqual(['down:keys', 'up:keys', 'down:keys']);
    made?.dispose();

    const late = setUp();
    key('Escape');
    late.advance(BACK_PAIR_MS - 1);
    expect(late.pending()).toBe(1);
    late.advance(1);
    expect(late.pending()).toBe(0);
    late.tab.back();
    expect(backs(late.seen)).toEqual(['down:keys', 'up:keys', 'down:keys']);
  });

  it('logs the browser’s Back as a history step with no key, consumed or not', () => {
    const { tab, log, consuming } = setUp();
    tap();
    consuming(false);
    tab.back();
    expect(log).toEqual([
      {
        at: 0,
        phase: 'down',
        key: '',
        code: '',
        keyCode: 0,
        action: 'back',
        consumed: false,
        delivery: 'popstate',
      },
    ]);
  });

  it('a profile that doesn’t take Back from the history: popstate only puts the trap back', () => {
    const { tab, seen, log } = setUp(fakeTab(), { backDelivery: ['keydown'] });
    tap();
    tab.back();
    expect(seen).toEqual([]);
    expect(tab.current().state).toEqual({ salon: 'trap', depth: 2 });
    expect(log).toMatchObject([{ delivery: 'popstate', consumed: false }]);
    expect(log[0]?.action).toBeUndefined();
  });

  it('a fragment typed into the address bar is no Back; the next input puts the trap above it', () => {
    const { tab, seen } = setUp();
    key('ArrowDown');
    tab.fragment('#/elsewhere');
    expect(backs(seen)).toEqual([]);
    // Back from it lands on the trap: a step onto the trap is no Back either.
    tab.back();
    expect(backs(seen)).toEqual([]);
    tab.forward();
    key('ArrowDown');
    expect(tab.current().state).toEqual({ salon: 'trap', depth: 2 });
    tab.back();
    expect(tab.current().url).toBe(`${SALON}#/elsewhere`);
    expect(backs(seen)).toEqual([]);
  });

  it('a reload on the trap makes it the base; the next input pushes a trap above it, and Back holds', () => {
    // Before the reload: [elsewhere, base 1, trap 2], the trap current.
    const tab = fakeTab({
      before: [
        { state: null, url: 'http://elsewhere.example/', doc: 0 },
        { state: { salon: 'base', depth: 1 }, url: `${SALON}#/home`, doc: 2 },
      ],
      current: { salon: 'trap', depth: 2 },
    });
    const { seen } = setUp(tab);
    expect(tab.current().state).toEqual({ salon: 'base', depth: 2 });
    key('ArrowDown');
    expect(tab.current().state).toEqual({ salon: 'trap', depth: 3 });
    tab.back();
    expect(backs(seen)).toEqual(['down:keys']);
    expect(tab.left()).toBeUndefined();
    // Leave steps back past both of Salon's entries.
    expect(made?.exit()).toBe(true);
    expect(tab.left()).toBe('http://elsewhere.example/');
  });

  it('bfcache: the page comes back on its trap, and its Back is caught again', () => {
    const { tab, seen, input } = setUp();
    key('ArrowDown');
    expect(input.exit()).toBe(true);
    expect(tab.left()).toBe('http://elsewhere.example/0');
    tab.restore(2);
    tab.back();
    expect(backs(seen)).toEqual(['down:keys']);
    expect(tab.current().state).toEqual({ salon: 'trap', depth: 2 });
  });

  it('a push the browser refuses: no error; that Back still counts; the next input tries again', () => {
    const { tab, seen } = setUp();
    tab.refuse(1);
    key('ArrowDown');
    expect(tab.current().state).toEqual({ salon: 'base', depth: 1 });
    key('ArrowDown');
    expect(tab.current().state).toEqual({ salon: 'trap', depth: 2 });
    tab.refuse(1);
    tab.back();
    expect(backs(seen)).toEqual(['down:keys']);
    expect(tab.current().state).toEqual({ salon: 'base', depth: 1 });
    // Not armed: Leave has nothing to step past.
    expect(made?.exit()).toBe(false);
  });
});

describe('Leave (Platform.exit on the web; US-12 AC3)', () => {
  it('goes back past Salon’s entries to the page before, and nothing on the way is a Back', () => {
    const { tab, seen, input } = setUp(fakeTab({ pagesBefore: 2 }));
    key('ArrowDown');
    expect(input.exit()).toBe(true);
    expect(tab.left()).toBe('http://elsewhere.example/1');
    expect(backs(seen)).toEqual([]);
  });

  it('a step out that stays in Salon’s document is no Back either', () => {
    const tab = fakeTab({ before: [{ state: null, url: `${SALON}#/earlier`, doc: 1 }] });
    const { seen, input } = setUp(tab);
    key('ArrowDown');
    expect(input.exit()).toBe(true);
    expect(tab.index()).toBe(0);
    expect(backs(seen)).toEqual([]);
  });

  it('when Salon opened the tab: back to its first entry, false, and the next Back is the browser’s', () => {
    const { tab, seen, log, input } = setUp(fakeTab({ pagesBefore: 0 }));
    key('ArrowDown');
    seen.length = 0;
    log.length = 0;
    expect(input.exit()).toBe(false);
    expect(tab.index()).toBe(0);
    expect(tab.current().state).toEqual({ salon: 'base', depth: 1 });
    expect(backs(seen)).toEqual([]);

    // A Back key goes to the browser: not the app's, its default kept, no trap pushed.
    const escape = key('Escape');
    expect(escape.defaultPrevented).toBe(false);
    expect(seen).toEqual([]);
    expect(log.find((e) => e.phase === 'down')).toMatchObject({ key: 'Escape', consumed: false });
    expect(log.find((e) => e.phase === 'down')?.action).toBeUndefined();
    expect(tab.history.pushes).toBe(1);

    // Any other input: the user stayed, the trap goes back in, and Back is the app's again.
    key('ArrowDown');
    expect(tab.history.pushes).toBe(2);
    expect(key('Escape').defaultPrevented).toBe(true);
    expect(backs(seen)).toEqual(['down:keys', 'up:keys']);
  });

  it('Forward onto the trap after Leave: it holds again, and that step is no Back', () => {
    const { tab, seen, input } = setUp(fakeTab({ pagesBefore: 0 }), { mode: 'touch' });
    tap();
    input.exit();
    tab.forward();
    expect(backs(seen)).toEqual([]);
    expect(tab.history.pushes).toBe(1);
    tab.back();
    expect(backs(seen)).toEqual(['down:touch']);
    expect(tab.current().state).toEqual({ salon: 'trap', depth: 2 });
  });
});

describe('without a history', () => {
  it('no trap: exit() is false, and a popstate is nobody’s', () => {
    const time = manualClock();
    const input = createInputSource({
      document,
      window,
      keys: lookup,
      clock: time.clock,
      mode: 'keys',
    });
    made = input;
    const seen: InputEvent[] = [];
    input.subscribe((event) => void seen.push(event));
    key('ArrowDown');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { salon: 'base', depth: 1 } }));
    expect(input.exit()).toBe(false);
    expect(backs(seen)).toEqual([]);
  });

  it('dispose: no popstate, pageshow, tap or click reaches it, and the pairing timer goes', () => {
    const { tab, seen, input, pending } = setUp();
    key('Escape');
    expect(pending()).toBe(1);
    input.dispose();
    made = undefined;
    expect(pending()).toBe(0);
    tab.back();
    tap();
    document.body.click();
    window.dispatchEvent(new Event('pageshow'));
    expect(backs(seen)).toEqual(['down:keys', 'up:keys']);
    expect(tab.history.pushes).toBe(1);
  });
});

describe('markOf', () => {
  it('reads Salon’s marks only', () => {
    expect(markOf({ salon: 'trap', depth: 2 })).toEqual({ salon: 'trap', depth: 2 });
    for (const state of [
      null,
      undefined,
      'trap',
      {},
      { salon: 'other', depth: 1 },
      { salon: 'base', depth: 0 },
      { salon: 'base', depth: 1.5 },
      { salon: 'base', depth: '1' },
    ]) {
      expect(markOf(state)).toBeNull();
    }
  });
});
