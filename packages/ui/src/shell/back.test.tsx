// The Back pipeline (US-12; ADR-0006 §4; 03 §3.6; 05 §4.16, §5.2) through the shell: the focused
// node's onBack, the top dialog, the screen below with its focus, "Leave Salon?"; Back to the top
// of a scrolled grid first (AC5) on a real VirtualGrid; and the browser's Back through the input
// source's history trap while the player plays (it stops the stream and returns, the page stays).
// happy-dom, the real shell, focus engine and kit; the tab's history is a stand-in.
import {
  writable,
  type Clock,
  type InputAction,
  type InputEvent,
  type InputMode,
} from '@salon/core/ports';
import { createFocusEngine, createInputSource, type InputSourceHandle } from '@salon/focus';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../components/button.tsx';
import { Dialog } from '../components/overlays.tsx';
import {
  CHANNEL,
  FILM,
  HOME_TITLE,
  settle as settlePlayer,
  startPlayer,
  stopPlayers,
} from '../features/player/test-support.tsx';
import { createI18n } from '../i18n/create-i18n.ts';
import { fr } from '../i18n/fr.ts';
import type { I18n } from '../i18n/types.ts';
import { POSTER_GRID } from '../virtual/layouts.ts';
import {
  films,
  installDom,
  NameTile,
  shift,
  track,
  type Dom,
  type Film,
} from '../virtual/test-support.tsx';
import { VirtualGrid } from '../virtual/virtual-grid.tsx';
import { createShell, type Shell, type ShellOptions } from './create-shell.ts';
import { FocusZone } from './focus/index.ts';
import { engineFocusKeeper } from './focus-keeper.ts';
import { shellEn as messagesEn } from './messages.en.ts';
import { defineScreen } from './screen.ts';
import type { AppContext, FeatureModule, ScreenModel, ScreenProps } from './types.ts';

const sync = (fn: () => void): void => void act(fn);
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

function manualClock() {
  const timers: (() => void)[] = [];
  const clock: Clock = {
    now: () => 0,
    monotonic: () => 0,
    after(_ms, fn) {
      timers.push(fn);
      return () => undefined;
    },
  };
  return clock;
}

interface CtxModel extends ScreenModel {
  readonly ctx: AppContext;
}
const modelOf = (ctx: AppContext): CtxModel => ({ ctx, dispose: () => undefined });

/** The keys screen's own Back handler: consumes when told to. */
let consume = false;
const onBack = vi.fn(() => consume);

const home = defineScreen({
  createModel: modelOf,
  View: ({ model }: ScreenProps<CtxModel>) => (
    <section>
      <h1>Home</h1>
      <Button id="open" label="Open" onPress={() => model.ctx.navigation.navigate('/keys')} />
    </section>
  ),
});

const keys = defineScreen({
  createModel: modelOf,
  View: () => (
    <FocusZone id="keys" layout="column" onBack={onBack}>
      <h1>Keys</h1>
      {['a', 'b', 'c'].map((id) => (
        <Button key={id} id={id} label={id.toUpperCase()} />
      ))}
    </FocusZone>
  ),
});

const items = films(500);
const grid = defineScreen({
  createModel: modelOf,
  View: () => (
    <section>
      <h1>Grid</h1>
      <VirtualGrid
        id="grid"
        items={items}
        itemKey={(film: Film) => film.id}
        Tile={NameTile}
        label="Films"
        layout={POSTER_GRID.tv}
      />
    </section>
  ),
});

const features: FeatureModule[] = [
  {
    id: 'test',
    routes: [
      { pattern: '/home', topLevel: true, load: () => Promise.resolve(home) },
      { pattern: '/keys', load: () => Promise.resolve(keys) },
      { pattern: '/grid', load: () => Promise.resolve(grid) },
    ],
  },
];

let i18n: I18n;
let shell: Shell | undefined;
beforeAll(async () => {
  i18n = await createI18n({ deviceLanguage: 'en-GB' });
});
beforeEach(() => {
  consume = false;
  onBack.mockClear();
});
afterEach(() => {
  sync(() => shell?.unmount());
  shell = undefined;
  document.body.replaceChildren();
});

async function start(overrides: Partial<ShellOptions> = {}) {
  const writes: string[] = [];
  const element = document.createElement('div');
  document.body.append(element);
  const engine = createFocusEngine({ dir: writable('ltr') });
  const created = createShell({
    env: { staging: false },
    clock: manualClock(),
    i18n,
    features,
    root: '/home',
    address: { read: () => '', write: (hash) => writes.push(hash) },
    engine,
    focus: engineFocusKeeper(engine, document),
    ...overrides,
  });
  shell = created;
  sync(() => created.mount(element));
  await settle();
  const handle = (action: InputAction, phase: InputEvent['phase'] = 'down'): boolean => {
    let consumed = false;
    sync(() => {
      consumed = created.handle({ action, phase, heldMs: 0, at: 0, source: 'keys' });
    });
    return consumed;
  };
  const open = async (path: string): Promise<string> => {
    sync(() => void created.context.navigation.navigate(path));
    await settle();
    return element.querySelector('main')?.getAttribute('data-focus-scope') ?? '';
  };
  const heading = () => element.querySelector('main h1')?.textContent;
  const dialog = () => element.querySelector('[role="dialog"]');
  const toast = () => element.querySelector('[role="status"]')?.textContent;
  const focusedText = () => document.activeElement?.textContent;
  return {
    shell: created,
    element,
    engine,
    writes,
    handle,
    open,
    heading,
    dialog,
    toast,
    focusedText,
  };
}

describe('the chain (03 §3.6; 05 §5.2)', () => {
  it('the focused node’s onBack comes first: consumed, the screen stays, the address is written again', async () => {
    const s = await start();
    await s.open('/keys');
    consume = true;
    const before = s.writes.length;
    expect(s.handle('back')).toBe(true);
    expect(onBack).toHaveBeenCalledOnce();
    expect(s.heading()).toBe('Keys');
    // A history Back left the browser on an older address: the top is written again.
    expect(s.writes.slice(before)).toEqual(['#/keys']);
  });

  it('a Back’s repeat and up are consumed and do nothing; other actions get the engine’s answer', async () => {
    const s = await start();
    await s.open('/keys');
    expect(s.handle('back', 'repeat')).toBe(true);
    expect(s.handle('back', 'up')).toBe(true);
    expect(onBack).not.toHaveBeenCalled();
    expect(s.heading()).toBe('Keys');
    expect(s.handle('menu')).toBe(false);
    expect(s.handle('down')).toBe(true);
  });

  it('a dialog closes first, then the screen pops with its focus, then "Leave Salon?" with Stay; Back again is Stay', async () => {
    const s = await start();
    expect(s.focusedText()).toBe('Open');
    const scope = await s.open('/keys');
    sync(() => s.engine.focus(`${scope}/b`));
    sync(() => {
      s.shell.context.overlays.openDialog({
        labelledBy: 'ask-title',
        render: (close) => (
          <Dialog
            id="ask"
            titleId="ask-title"
            title="Ask"
            actions={[{ id: 'ask.ok', label: 'OK', onPress: close }]}
          />
        ),
      });
    });
    expect(s.focusedText()).toBe('OK');

    // 1. The dialog (= Cancel): nothing behind it acts, the focus goes back to its opener.
    expect(s.handle('back')).toBe(true);
    expect(s.dialog()).toBeNull();
    expect(onBack).not.toHaveBeenCalled();
    expect(s.focusedText()).toBe('B');

    // 2. The screen pops: Home comes back with its focus.
    expect(s.handle('back')).toBe(true);
    expect(onBack).toHaveBeenCalledOnce();
    expect(s.heading()).toBe('Home');
    expect(s.focusedText()).toBe('Open');

    // 3. The root: "Leave Salon?", Stay focused (05 §4.16).
    expect(s.handle('back')).toBe(true);
    expect(s.dialog()?.textContent).toContain(messagesEn['shell.leave.title']);
    expect(s.dialog()?.getAttribute('aria-labelledby')).toBe('shell-leave-title');
    expect(s.focusedText()).toBe(messagesEn['shell.leave.stay']);

    // 4. Back again is Stay: the dialog goes, Home keeps its focus, nothing left.
    expect(s.handle('back')).toBe(true);
    expect(s.dialog()).toBeNull();
    expect(s.heading()).toBe('Home');
    expect(s.focusedText()).toBe('Open');
  });

  it('Stay closes it; Leave calls the platform’s exit once', async () => {
    const exit = vi.fn(() => true);
    const s = await start({ exit });
    s.handle('back');
    sync(() => (document.activeElement as HTMLElement).click());
    expect(s.dialog()).toBeNull();
    expect(exit).not.toHaveBeenCalled();

    s.handle('back');
    const leave = [...(s.dialog()?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === messagesEn['shell.leave.go'],
    );
    sync(() => leave?.click());
    expect(exit).toHaveBeenCalledOnce();
    expect(s.dialog()).toBeNull();
    expect(s.toast()).toBe('');
  });

  it('the Android app leaves from Home without a question, never from a screen above it (05 §5.2 row 10, J5)', async () => {
    vi.stubEnv('SALON_ANDROID', '1');
    const exit = vi.fn(() => true);
    const s = await start({ exit });
    await s.open('/grid');
    s.handle('back');
    expect(s.heading()).toBe('Home');
    expect(exit).not.toHaveBeenCalled();
    expect(s.handle('back')).toBe(true);
    expect(exit).toHaveBeenCalledOnce();
    expect(s.dialog()).toBeNull();
    vi.unstubAllEnvs();
  });

  it('when the page can’t go (Salon opened the tab), a toast says the next Back leaves', async () => {
    const s = await start({ exit: () => false });
    s.handle('back');
    sync(() => s.handle('right'));
    expect(s.focusedText()).toBe(messagesEn['shell.leave.go']);
    s.handle('ok');
    expect(s.toast()).toBe(messagesEn['shell.leave.again']);
  });

  it('without an exit, Leave only closes the dialog', async () => {
    const s = await start();
    s.handle('back');
    s.handle('right');
    s.handle('ok');
    expect(s.dialog()).toBeNull();
    expect(s.toast()).toBe('');
  });

  it('speaks French with a narrow no-break space before the question mark', async () => {
    const french = await createI18n({
      deviceLanguage: 'fr-FR',
      load: () => Promise.resolve(fr),
    });
    const s = await start({ i18n: french });
    s.handle('back');
    expect(s.dialog()?.querySelector('h2')?.textContent).toBe('Quitter Salon ?');
    expect(s.focusedText()).toBe('Rester');
  });
});

describe('Back to the top of a scrolled grid first (US-12 AC5; UI-04)', () => {
  let dom: Dom;
  beforeEach(() => {
    dom = installDom();
  });
  afterEach(() => {
    dom.restore();
  });

  it('first Back: the first item, the view at the top, the screen stays; second Back leaves it', async () => {
    const s = await start();
    const scope = await s.open('/grid');
    sync(() => s.engine.focus(`${scope}/grid`, { index: 60 }));
    const host = s.element;
    expect(shift(track(host)).y).toBeLessThan(0);

    expect(s.handle('back')).toBe(true);
    expect(s.engine.focused.get()).toEqual({ id: `${scope}/grid`, index: 0 });
    expect(shift(track(host)).y).toBe(0);
    expect(s.heading()).toBe('Grid');

    expect(s.handle('back')).toBe(true);
    expect(s.heading()).toBe('Home');
  });
});

/** The tab's history, a stand-in: one page of another site, then Salon's entry. `back()` is the browser's Back. */
function fakeTab() {
  const entries: { state: unknown; salon: boolean }[] = [
    { state: null, salon: false },
    { state: null, salon: true },
  ];
  let index = 1;
  let left = false;
  const go = (delta: number): void => {
    const target = entries[index + delta];
    if (target === undefined) return;
    index += delta;
    if (!target.salon) {
      left = true;
      return;
    }
    window.dispatchEvent(new PopStateEvent('popstate', { state: target.state }));
  };
  const history = {
    get state(): unknown {
      return entries[index]?.state ?? null;
    },
    get length(): number {
      return entries.length;
    },
    pushState(state: unknown) {
      entries.splice(index + 1);
      entries.push({ state, salon: true });
      index += 1;
    },
    replaceState(state: unknown) {
      entries[index] = { state, salon: true };
    },
    go,
  };
  return { history, back: () => go(-1), left: () => left, length: () => entries.length };
}

describe('the browser’s Back while the player plays (the history trap; US-12 AC1, AC2, AC4)', () => {
  let dom: Dom;
  const inputs: InputSourceHandle[] = [];
  beforeEach(() => {
    dom = installDom();
  });
  afterEach(() => {
    for (const input of inputs.splice(0)) input.dispose();
    stopPlayers();
    dom.restore();
  });

  const KEYS: Readonly<Record<string, InputAction>> = { ArrowDown: 'down', Escape: 'back' };
  const lookup = ({ key }: { key: string }): InputAction | undefined => KEYS[key];

  /** The player over Home, with the input source and its trap wired the root's way. */
  async function playerWithTrap(mode: InputMode) {
    const p = await startPlayer({ uiMode: mode === 'touch' ? 'touch' : 'desktop' });
    const tab = fakeTab();
    const input = createInputSource({
      document,
      window,
      keys: lookup,
      clock: p.clock,
      mode,
      history: tab.history,
    });
    inputs.push(input);
    input.subscribe((event) => {
      let consumed = false;
      p.act(() => {
        consumed = p.shell.handle(event);
      });
      return consumed;
    });
    return { p, tab };
  }

  it('a channel on the phone: the back gesture stops the stream and returns; the page stays', async () => {
    const { p, tab } = await playerWithTrap('touch');
    // The first tap puts the trap in (Chrome: only after an input).
    document.body.dispatchEvent(
      new PointerEvent('pointerup', { pointerType: 'touch', bubbles: true }),
    );
    expect(tab.length()).toBe(3);
    await p.open(CHANNEL);
    p.act(() => p.playback.playing());
    expect(p.text()).toContain('Channel 501');

    tab.back();
    await settlePlayer();
    expect(p.playback.stop).toHaveBeenCalledExactlyOnceWith('back');
    expect(p.video.isConnected).toBe(false);
    expect(p.text()).toContain(HOME_TITLE);
    // Still Salon, the trap back in: one more entry than the page, never more.
    expect(tab.left()).toBe(false);
    expect(tab.length()).toBe(3);
    expect(tab.history.state).toEqual({ salon: 'trap', depth: 2 });
  });

  it('a film with its controls showing: the first browser Back hides them, the second leaves', async () => {
    const { p, tab } = await playerWithTrap('keys');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await p.open(FILM);
    p.act(() => {
      p.playback.position.set({ current: 600, duration: 6000 });
      p.playback.playing();
    });
    expect(p.shown()).toBe(true);

    tab.back();
    expect(p.shown()).toBe(false);
    expect(p.playback.stop).not.toHaveBeenCalled();
    tab.back();
    await settlePlayer();
    expect(p.playback.stop).toHaveBeenCalledExactlyOnceWith('back');
    expect(p.text()).toContain(HOME_TITLE);
    expect(tab.left()).toBe(false);
    expect(tab.length()).toBe(3);
  });
});
