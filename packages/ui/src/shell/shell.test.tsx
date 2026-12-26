import { writable, type Clock } from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Button } from '../components/button.tsx';
import { createI18n } from '../i18n/create-i18n.ts';
import { en } from '../i18n/en.ts';
import { fr } from '../i18n/fr.ts';
import type { I18n } from '../i18n/types.ts';
import { useApp } from './context.ts';
import { createShell, type Shell, type ShellOptions } from './create-shell.ts';
import { engineFocusKeeper } from './focus-keeper.ts';
import { browserAddressBar } from './router.ts';
import { defineScreen } from './screen.ts';
import type { AppContext, FeatureModule, ScreenModel, ScreenProps } from './types.ts';

/** Runs `fn` and flushes Preact's renders and effects; synchronous for a synchronous `fn`. */
const sync = (fn: () => void): void => void act(fn);

/** Lets the chunk promises settle and Preact render. */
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
  return { clock, fire: () => timers.splice(0).forEach((fn) => fn()) };
}

class HomeModel implements ScreenModel {
  readonly ctx: AppContext;
  readonly dispose = vi.fn();
  constructor(ctx: AppContext) {
    this.ctx = ctx;
  }
  openDetails(): void {
    this.ctx.navigation.navigate('/details/7');
  }
}

function HomeView({ model }: ScreenProps<HomeModel>) {
  const app = useApp();
  const ask = () =>
    app.overlays.openDialog({
      labelledBy: 'question',
      render: (close) => (
        <>
          <p id="question">Leave?</p>
          <button type="button" onClick={close}>
            Leave
          </button>
          <button type="button" data-autofocus onClick={close}>
            Stay
          </button>
        </>
      ),
    });
  return (
    <section>
      <h1>Home</h1>
      <button type="button" onClick={() => model.openDetails()}>
        Details
      </button>
      <button type="button" onClick={ask}>
        Ask
      </button>
    </section>
  );
}

const homeScreen = defineScreen({ createModel: (ctx) => new HomeModel(ctx), View: HomeView });
const detailsScreen = defineScreen({
  createModel: (_ctx, params) => ({ id: params['id'] ?? '', dispose: () => undefined }),
  View: ({ model }: ScreenProps<ScreenModel & { id: string }>) => <h1>Details {model.id}</h1>,
});
const fixedScreen = defineScreen({
  createModel: () => ({ dispose: () => undefined }),
  View: () => <h1>Fixed</h1>,
});

/** A screen of the kit's buttons: engine items, scoped by the entry's FocusScope. */
const keysScreen = defineScreen({
  createModel: (ctx) => ({ ctx, dispose: () => undefined }),
  View: ({ model }: ScreenProps<ScreenModel & { ctx: AppContext }>) => (
    <section>
      <h1>Keys</h1>
      {['a', 'b', 'c'].map((id) => (
        <Button
          key={id}
          id={id}
          label={id.toUpperCase()}
          onPress={() => model.ctx.navigation.navigate('/details/9')}
        />
      ))}
    </section>
  ),
});

const flakyLoad = vi.fn();
const features: FeatureModule[] = [
  {
    id: 'test',
    routes: [
      { pattern: '/home', topLevel: true, load: () => Promise.resolve(homeScreen) },
      { pattern: '/details/:id', load: () => Promise.resolve(detailsScreen) },
      { pattern: '/flaky', load: flakyLoad },
      { pattern: '/keys', load: () => Promise.resolve(keysScreen) },
    ],
  },
];

let shell: Shell | undefined;
let i18n: I18n;
beforeAll(async () => {
  i18n = await createI18n({ deviceLanguage: 'en-GB' });
});
afterEach(() => {
  sync(() => shell?.unmount());
  shell = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function start(overrides: Partial<ShellOptions> = {}) {
  const writes: string[] = [];
  const time = manualClock();
  const element = document.createElement('div');
  document.body.append(element);
  const engine: FocusEngine = createFocusEngine({ dir: writable('ltr') });
  const created = createShell({
    env: { staging: false },
    clock: time.clock,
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
  const button = (text: string) => {
    const found = Array.from(element.querySelectorAll('button')).find(
      (b) => b.textContent === text,
    );
    if (found === undefined) throw new Error(`no "${text}" button`);
    return found;
  };
  const main = () => element.querySelector('main');
  return { shell: created, element, writes, time, button, main, engine };
}

describe('the shell', () => {
  it('shows the first screen once its chunk arrives, and gives it the focus', async () => {
    const { element, main, button } = start();
    expect(main()?.getAttribute('aria-busy')).toBe('true');
    expect(element.querySelector('h1')).toBeNull();
    await settle();
    expect(element.querySelector('h1')?.textContent).toBe('Home');
    expect(main()?.hasAttribute('aria-busy')).toBe(false);
    expect(document.activeElement).toBe(button('Details'));
  });

  it('shows the Staging badge on staging only (FND-07)', async () => {
    const staging = start({ env: { staging: true } });
    await settle();
    expect(staging.element.textContent).toContain(en['shell.staging']);
    sync(() => staging.shell.unmount());

    const production = start();
    await settle();
    expect(production.element.textContent).not.toContain(en['shell.staging']);
  });

  it('switches language in place: the screen, its state and the focus stay (US-61 AC2)', async () => {
    const french = await createI18n({
      deviceLanguage: 'en',
      load: (l) => Promise.resolve(l === 'fr' ? fr : en),
    });
    // The library holds the choice (UI-09); here a store that keeps nothing.
    await french.connect('auto', () => Promise.resolve());
    const { element, button } = start({ env: { staging: true }, i18n: french });
    await settle();
    const heading = element.querySelector('h1');
    const details = button('Details');
    details.focus();
    expect(element.textContent).toContain(en['shell.staging']);

    await act(() => french.choose('fr'));
    expect(element.textContent).toContain(fr['shell.staging']);
    expect(element.textContent).not.toContain(en['shell.staging']);
    expect(element.querySelector('h1')).toBe(heading);
    expect(document.activeElement).toBe(details);
  });

  it('hands screens the context: env, clock, i18n, services, the empty video slot', () => {
    const { shell: s, time } = start();
    expect(s.context.clock).toBe(time.clock);
    expect(s.context.i18n).toBe(i18n);
    expect(s.context.services).toEqual({});
    expect(s.context.video).toEqual({ element: null });
    expect('platform' in s.context).toBe(false);
  });

  it('a dialog takes the focus and hides the screen; Back closes it and the opener gets the focus', async () => {
    const { shell: s, element, button, main } = start();
    await settle();
    const ask = button('Ask');
    const beside = [...(main()?.parentElement?.children ?? [])];
    ask.focus();
    sync(() => ask.click());
    const dialog = element.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    // Not among the shell's own children: the browser would restyle the whole page for it.
    expect([...(main()?.parentElement?.children ?? [])]).toEqual(beside);
    expect(dialog?.getAttribute('aria-labelledby')).toBe('question');
    expect(document.activeElement).toBe(button('Stay'));
    expect(main()?.getAttribute('aria-hidden')).toBe('true');

    let outcome: string | undefined;
    sync(() => {
      outcome = s.back();
    });
    expect(outcome).toBe('overlay');
    expect(element.querySelector('[role="dialog"]')).toBeNull();
    expect(main()?.hasAttribute('aria-hidden')).toBe(false);
    expect(document.activeElement).toBe(ask);
  });

  it("a dialog's own button closes it the same way", async () => {
    const { element, button } = start();
    await settle();
    const ask = button('Ask');
    ask.focus();
    sync(() => ask.click());
    sync(() => button('Leave').click());
    expect(element.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(ask);
  });

  it('Back pops the screen, then reports the bottom; the address bar follows', async () => {
    const { shell: s, element, writes, button } = start();
    await settle();
    sync(() => button('Details').click());
    await settle();
    expect(element.querySelector('h1')?.textContent).toBe('Details 7');
    expect(writes).toEqual(['#/home', '#/details/7']);

    let outcome: string | undefined;
    sync(() => {
      outcome = s.back();
    });
    expect(outcome).toBe('screen');
    expect(element.querySelector('h1')?.textContent).toBe('Home');
    // The DOM keeper can't find the old button again: the screen gets its default focus.
    expect(document.activeElement).toBe(button('Details'));
    sync(() => {
      outcome = s.back();
    });
    expect(outcome).toBe('root');
    expect(writes.slice(2)).toEqual(['#/home', '#/home', '#/home']);
  });

  it('renders each entry in its own focus scope; Back gives the focus back by snapshot (US-11 AC2)', async () => {
    const { shell: s, element, engine, main } = start();
    await settle();
    sync(() => {
      s.context.navigation.navigate('/keys');
    });
    await settle();
    const scope = main()?.getAttribute('data-focus-scope');
    expect(scope).toMatch(/^s\d+$/);
    // The entry's scope entered by its rule: the first button, ringed and focused.
    expect(engine.focused.get()).toEqual({ id: `${scope ?? ''}/a` });
    sync(() => engine.focus(`${scope ?? ''}/b`));
    const b = element.querySelector<HTMLElement>(`[data-focus-id="${scope ?? ''}/b"]`);
    expect(document.activeElement).toBe(b);

    const forget = vi.spyOn(engine, 'forget');
    sync(() => b?.click());
    await settle();
    expect(element.querySelector('h1')?.textContent).toBe('Details 9');
    const details = main()?.getAttribute('data-focus-scope');
    expect(details).not.toBe(scope);
    sync(() => {
      s.back();
    });
    expect(element.querySelector('h1')?.textContent).toBe('Keys');
    expect(main()?.getAttribute('data-focus-scope')).toBe(scope);
    expect(engine.focused.get()).toEqual({ id: `${scope ?? ''}/b` });
    expect(document.activeElement?.textContent).toBe('B');
    // The details entry left the stack: its focus memory goes, the Keys entry's stays.
    expect(forget).toHaveBeenCalledWith(details);
    expect(forget).not.toHaveBeenCalledWith(scope);
  });

  it('a chunk that fails shows a panel in place; Try again loads it', async () => {
    flakyLoad.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(fixedScreen);
    const onError = vi.fn();
    const { shell: s, element, button } = start({ onError });
    await settle();
    sync(() => {
      s.context.navigation.navigate('/flaky');
    });
    await settle();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      en['shell.screen.failed'],
    );
    // A shape with the words, never colour alone (05 §2.8; A11Y-05); the words name it.
    const shape = element.querySelector('[role="alert"] svg');
    expect(shape?.querySelector('use')?.getAttribute('href')).toMatch(/#alert$/);
    expect(shape?.getAttribute('aria-hidden')).toBe('true');
    expect(onError).toHaveBeenCalledTimes(1);
    const retry = button(en['shell.screen.retry']);
    expect(document.activeElement).toBe(retry);
    sync(() => retry.click());
    await settle();
    expect(element.querySelector('h1')?.textContent).toBe('Fixed');
  });

  it('toasts appear in a polite live region, never take the focus, and go when their time is up', async () => {
    const { shell: s, element, time, button } = start();
    await settle();
    const region = element.querySelector('[role="status"]');
    expect(region?.getAttribute('aria-live')).toBe('polite');
    sync(() => {
      s.context.overlays.showToast({ text: 'Saved' });
    });
    expect(region?.textContent).toBe('Saved');
    expect(document.activeElement).toBe(button('Details'));
    sync(() => time.fire());
    expect(region?.textContent).toBe('');
  });

  it('unmount removes the view and disposes the screen; mounting twice is refused', async () => {
    const { shell: s, element } = start();
    await settle();
    const state = (s.context.navigation as unknown as { screen: { get(): { model?: HomeModel } } })
      .screen;
    const model = state.get().model;
    expect(() => s.mount(element)).toThrow(/already mounted/);
    sync(() => s.unmount());
    sync(() => s.unmount());
    expect(element.innerHTML).toBe('');
    expect(model?.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('the history (frozen ports/input.ts: the input source owns the trap)', () => {
  it('only ever calls replaceState: no pushState, history.back, popstate or hashchange', async () => {
    const listen = vi.spyOn(window, 'addEventListener');
    const push = vi.spyOn(window.history, 'pushState');
    const back = vi.spyOn(window.history, 'back');
    const replace = vi.spyOn(window.history, 'replaceState');
    const { shell: s, button } = start({ address: browserAddressBar(window) });
    await settle();
    sync(() => button('Details').click());
    await settle();
    expect(window.location.hash).toBe('#/details/7');
    sync(() => {
      s.back();
    });
    expect(window.location.hash).toBe('#/home');
    expect(replace).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
    const events = listen.mock.calls.map(([type]) => type);
    expect(events).not.toContain('popstate');
    expect(events).not.toContain('hashchange');
  });
});

describe('useApp', () => {
  it('refuses to run outside the shell', () => {
    const Probe = () => {
      useApp();
      return null;
    };
    const element = document.createElement('div');
    expect(() => render(<Probe />, element)).toThrow(/outside the shell/);
  });
});
