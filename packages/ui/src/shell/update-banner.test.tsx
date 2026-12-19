// "Update available" and a screen whose chunk didn't load after a deploy (CORE-13; US-62 AC4; 05
// §4.5, §4.14.1, §4.16, §5.4) in the real shell, header, focus engine and kit, with a stand-in for
// the UpdateService (its rules are core/app/update's tests): where the banner shows, the focus map,
// Reload now and ✕ by keys, mouse and touch, the TV slide, a dialog over it, French; and the panel
// that offers the reload instead of Try again. happy-dom; placeholders and made-up build IDs only.
import type { UpdateOffer } from '@salon/core/app';
import { writable, type Clock, type InputAction, type UiMode } from '@salon/core/ports';
import { createFocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Button } from '../components/button.tsx';
import { createI18n } from '../i18n/create-i18n.ts';
import { en } from '../i18n/en.ts';
import { fr } from '../i18n/fr.ts';
import type { I18n } from '../i18n/types.ts';
import { createShell, type Shell, type ShellOptions } from './create-shell.ts';
import { FocusZone } from './focus/index.ts';
import { engineFocusKeeper } from './focus-keeper.ts';
import { useHeaderSlide } from './header/header.tsx';
import type { HeaderModel } from './header/header-model.ts';
import { defineScreen } from './screen.ts';
import styles from './shell.module.css';
import type { AppContext, FeatureModule, ScreenModel, ScreenProps } from './types.ts';
import { createUiMode } from './ui-mode.ts';

const sync = (fn: () => void): void => void act(fn);
const tick = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
const settle = async (): Promise<void> => {
  await tick();
  await vi.waitFor(() => {
    if (document.querySelector('main[aria-busy="true"]') !== null) throw new Error('loading');
  });
  await tick();
};

const NEWER = '20261212-1430-def5678';

const clock: Clock = { now: () => 0, monotonic: () => 0, after: () => () => undefined };

interface CtxModel extends ScreenModel {
  readonly ctx: AppContext;
}
const modelOf = (ctx: AppContext): CtxModel => ({ ctx, dispose: () => undefined });

/** A list that tells the header it left its first line (UI-04 `onScrolled`), and opens a dialog. */
function Row() {
  const slide = useHeaderSlide();
  return (
    <FocusZone id="row" layout="row">
      <Button id="a" label="A" />
      <Button id="scroll" label="Scroll" onPress={() => slide(true)} />
    </FocusZone>
  );
}

const home = defineScreen({
  createModel: modelOf,
  View: ({ model }: ScreenProps<CtxModel>) => (
    <section>
      <h1>Home</h1>
      <Row />
      <Button
        id="open"
        label="Open"
        onPress={() =>
          model.ctx.overlays.openDialog({
            render: (close) => <Button id="close" label="Close" onPress={close} />,
          })
        }
      />
    </section>
  ),
});
const plain = (title: string) =>
  defineScreen({ createModel: modelOf, View: () => <h1>{title}</h1> });

const broken = vi.fn(() =>
  Promise.reject(new Error('Failed to fetch dynamically imported module')),
);
const features: FeatureModule[] = [
  {
    id: 'test',
    routes: [
      { pattern: '/home', topLevel: true, section: 'home', load: () => Promise.resolve(home) },
      { pattern: '/detail', load: () => Promise.resolve(plain('Detail')) },
      { pattern: '/broken', load: broken },
    ],
  },
];

/** The UpdateService as the shell sees it: its offer, and what the buttons call. */
function fakeUpdates(offer: UpdateOffer | null, deployed = true) {
  const banner = writable<UpdateOffer | null>(offer);
  return {
    banner,
    chunkFailed: vi.fn(() => Promise.resolve(deployed)),
    dismiss: vi.fn(() => banner.set(null)),
    reload: vi.fn(),
  };
}

let i18n: I18n;
let shell: Shell | undefined;
beforeAll(async () => {
  i18n = await createI18n({ deviceLanguage: 'en-GB' });
});
afterEach(() => {
  sync(() => shell?.unmount());
  shell = undefined;
  document.body.replaceChildren();
});

interface StartOptions {
  readonly mode?: UiMode;
  readonly offer?: UpdateOffer | null;
  readonly deployed?: boolean;
  readonly overrides?: Partial<ShellOptions>;
}

async function start(options: StartOptions = {}) {
  const element = document.createElement('div');
  document.body.append(element);
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const updates = fakeUpdates(
    options.offer === undefined ? { buildId: NEWER } : options.offer,
    options.deployed,
  );
  const created = createShell({
    env: { staging: false },
    clock,
    i18n,
    ui: createUiMode({ detected: options.mode ?? 'tv' }),
    features,
    root: '/home',
    header: {
      account: { active: writable(null) },
    },
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
    updates,
    ...options.overrides,
  });
  shell = created;
  sync(() => created.mount(element));
  await settle();
  const press = (action: InputAction): void =>
    sync(() => void created.handle({ action, phase: 'down', heldMs: 0, at: 0, source: 'keys' }));
  const focused = (): string | undefined => engine.focused.get()?.id.replace(/^s\d+\//, 's/');
  const banner = () => element.querySelector(`.${styles.bannerHost}`);
  const button = (text: string, within: ParentNode = element) =>
    [...within.querySelectorAll<HTMLButtonElement>('button')].find(
      (found) => found.textContent === text || found.getAttribute('aria-label') === text,
    );
  const frame = () => element.firstElementChild;
  /** The shell's frame carries the banner's class (the screen's space below it). */
  const withBanner = (): boolean => frame()?.classList.contains(styles.withBanner ?? '') === true;
  return { shell: created, element, updates, press, focused, banner, button, withBanner, engine };
}

describe('"Update available" at the top of Home (05 §4.5, §4.14.1, §4.16)', () => {
  it('a full-width row between the header and the screen: the sentence, Reload now and ✕; the focus stays on the screen', async () => {
    const s = await start();
    const host = s.banner();
    expect(host?.textContent).toContain('A new version of Salon is ready.');
    expect(s.button('Reload now', host ?? s.element)).toBeDefined();
    expect(s.button('Close', host ?? s.element)).toBeDefined();
    // In the page's flow: the header, the banner, then the screen.
    expect(host?.previousElementSibling?.tagName).toBe('HEADER');
    expect(host?.nextElementSibling?.tagName).toBe('MAIN');
    expect(s.withBanner()).toBe(true);
    // Never taken (05 §4.14.1): the screen's first item has the focus.
    expect(s.focused()).toBe('s/a');
  });

  it('nothing without an offer, and nowhere without the header (a detail page)', async () => {
    const none = await start({ offer: null });
    expect(none.banner()).toBeNull();
    expect(none.withBanner()).toBe(false);
    sync(() => none.updates.banner.set({ buildId: NEWER }));
    expect(none.banner()).not.toBeNull();
    sync(() => void none.shell.context.navigation.navigate('/detail'));
    await settle();
    expect(none.banner()).toBeNull();
  });

  it('keys (05 §5.4): Up from the first row reaches it, Up again the tab; Down comes back through it', async () => {
    const s = await start();
    s.press('up');
    expect(s.focused()).toBe('banner/update.reload');
    s.press('right');
    expect(s.focused()).toBe('banner/update.close');
    s.press('left');
    s.press('up');
    expect(s.focused()).toBe('header/tab.home');
    s.press('down');
    expect(s.focused()).toBe('banner/update.reload');
    s.press('down');
    expect(s.focused()).toBe('s/a');
  });

  it('OK on Reload now reloads; OK on ✕ hides it and the focus goes back to the screen', async () => {
    const s = await start();
    s.press('up');
    s.press('ok');
    expect(s.updates.reload).toHaveBeenCalledTimes(1);
    s.press('right');
    s.press('ok');
    expect(s.updates.dismiss).toHaveBeenCalledTimes(1);
    expect(s.banner()).toBeNull();
    expect(s.withBanner()).toBe(false);
    expect(s.focused()).toBe('s/a');
  });

  it('a click or a tap does the same, on the desktop and on the phone', async () => {
    for (const mode of ['desktop', 'touch'] as const) {
      const s = await start({ mode });
      expect(s.banner()).not.toBeNull();
      sync(() => s.button('Reload now')?.click());
      expect(s.updates.reload).toHaveBeenCalledTimes(1);
      sync(() => s.button('Close')?.click());
      expect(s.updates.dismiss).toHaveBeenCalledTimes(1);
      expect(s.banner()).toBeNull();
      sync(() => shell?.unmount());
      document.body.replaceChildren();
    }
  });

  it('TV: the focus on it keeps the header in view, as the header’s own does (05 §3.2)', async () => {
    const s = await start();
    const header = s.shell.context.header as HeaderModel;
    s.press('right');
    s.press('ok');
    expect(header.collapsed.get()).toBe(true);
    s.press('left');
    s.press('up');
    expect(s.focused()).toBe('banner/update.reload');
    expect(header.collapsed.get()).toBe(false);
  });

  it('hidden from screen readers while a dialog covers the page, as the screen is', async () => {
    const s = await start({ mode: 'desktop' });
    sync(() => s.button('Open')?.click());
    expect(s.banner()?.getAttribute('aria-hidden')).toBe('true');
    s.press('back');
    expect(s.banner()?.hasAttribute('aria-hidden')).toBe(false);
  });

  it('in French', async () => {
    const french = await createI18n({ deviceLanguage: 'fr-FR' });
    const s = await start({ overrides: { i18n: french } });
    expect(s.banner()?.textContent).toContain(fr['shell.update.text']);
    expect(s.button(fr['shell.update.reload'])).toBeDefined();
    expect(s.button('Fermer')).toBeDefined();
  });
});

describe('a screen whose chunk didn’t load (CORE-13)', () => {
  it('after a deploy: "Salon has been updated" with Reload now, focused, instead of Try again', async () => {
    const s = await start({ offer: null, mode: 'desktop' });
    broken.mockClear();
    sync(() => void s.shell.context.navigation.navigate('/broken'));
    await settle();
    expect(s.updates.chunkFailed).toHaveBeenCalledTimes(1);
    const panel = s.element.querySelector('main [role="alert"]');
    expect(panel?.textContent).toContain(en['shell.update.title']);
    expect(panel?.textContent).toContain(en['shell.update.sentence']);
    expect(s.button(en['shell.screen.retry'])).toBeUndefined();
    const reload = s.button('Reload now', panel ?? s.element);
    expect(document.activeElement).toBe(reload);
    expect(panel?.querySelector('use')?.getAttribute('href')).toMatch(/#refresh$/);
    sync(() => reload?.click());
    expect(s.updates.reload).toHaveBeenCalledTimes(1);
  });

  it('no other build: the usual panel with Try again', async () => {
    const s = await start({ offer: null, deployed: false });
    sync(() => void s.shell.context.navigation.navigate('/broken'));
    await settle();
    const panel = s.element.querySelector('main [role="alert"]');
    expect(panel?.textContent).toContain(en['shell.screen.failed']);
    expect(s.focused()).toBe('s/retry');
  });

  it('the screen stays loading while /version.json answers, and a screen left meanwhile stays left', async () => {
    let answer: (deployed: boolean) => void = () => undefined;
    const s = await start({ offer: null });
    s.updates.chunkFailed.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
    );
    sync(() => void s.shell.context.navigation.navigate('/broken'));
    await tick();
    expect(s.element.querySelector('main')?.getAttribute('aria-busy')).toBe('true');
    expect(s.element.querySelector('[role="alert"]')).toBeNull();
    s.press('back');
    await settle();
    await act(() => answer(true));
    expect(s.element.querySelector('main h1')?.textContent).toBe('Home');
    expect(s.element.querySelector('[role="alert"]')).toBeNull();
  });

  it('a screen whose model throws is not a deploy: Try again, no check', async () => {
    const throwing = defineScreen({
      createModel: () => {
        throw new Error('a bug');
      },
      View: () => null,
    });
    const s = await start({
      offer: null,
      overrides: {
        features: [
          ...features,
          { id: 'bug', routes: [{ pattern: '/bug', load: () => Promise.resolve(throwing) }] },
        ],
      },
    });
    sync(() => void s.shell.context.navigation.navigate('/bug'));
    await settle();
    expect(s.updates.chunkFailed).not.toHaveBeenCalled();
    expect(s.element.querySelector('main [role="alert"]')?.textContent).toContain(
      en['shell.screen.failed'],
    );
  });
});
