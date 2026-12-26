// "Update available" and a screen whose chunk didn't load after a deploy (CORE-13; US-62 AC4; 05
// §4.5, §4.14.1, §4.16, §5.4) in the real shell, header, focus engine and kit, with a stand-in for
// the UpdateService (its rules are core/app/update's tests): where the line shows, the focus map,
// its sheet's Reload now and Not now by keys, mouse and touch, a dialog over it, French; and the panel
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
import { defineScreen } from './screen.ts';
import { settle, warmUp } from './test-support.tsx';

import type { AppContext, FeatureModule, ScreenModel, ScreenProps } from './types.ts';
import { createUiMode } from './ui-mode.ts';

warmUp(() => import('./update-sheet.tsx'));

const sync = (fn: () => void): void => void act(fn);
const tick = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

const NEWER = '20261212-1430-def5678';

const clock: Clock = { now: () => 0, monotonic: () => 0, after: () => () => undefined };

interface CtxModel extends ScreenModel {
  readonly ctx: AppContext;
}
const modelOf = (ctx: AppContext): CtxModel => ({ ctx, dispose: () => undefined });

const home = defineScreen({
  createModel: modelOf,
  View: ({ model }: ScreenProps<CtxModel>) => (
    <section>
      <h1>Home</h1>
      <FocusZone id="row" layout="row">
        <Button id="a" label="A" />
      </FocusZone>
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
  const line = () => element.querySelector<HTMLButtonElement>('[data-focus-id="banner/notice"]');
  const button = (text: string, within: ParentNode = element) =>
    [...within.querySelectorAll<HTMLButtonElement>('button')].find(
      (found) => found.textContent === text || found.getAttribute('aria-label') === text,
    );
  /** OK on the line, then its sheet's rows once they are there. */
  const sheet = async (): Promise<HTMLButtonElement[]> => {
    sync(() => line()?.click());
    return await vi.waitFor(() => {
      const rows = [...element.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')];
      if (rows.length === 0) throw new Error('no sheet');
      return rows;
    });
  };
  return { shell: created, element, updates, press, focused, line, button, sheet, engine };
}

describe('"Update available" at the top of Home (05 §4.5 item 5, §4.16)', () => {
  it.each(['tv', 'desktop', 'touch'] as const)(
    '%s: one line between the top line and the screen; the focus stays on the screen',
    async (mode) => {
      const s = await start({ mode });
      expect(s.line()?.textContent).toBe('Update available');
      expect(s.line()?.querySelector('use')?.getAttribute('href')).toMatch(/#refresh$/);
      expect(s.focused()).toBe('s/a');
      const main = s.element.querySelector('main') as HTMLElement;
      const after = s.line()?.compareDocumentPosition(main) ?? 0;
      expect(after & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },
  );

  it('nothing without an offer, and nowhere without the top line’s sections (a detail page)', async () => {
    const s = await start({ offer: null });
    expect(s.line()).toBeNull();
    sync(() => s.updates.banner.set({ buildId: NEWER }));
    expect(s.line()).not.toBeNull();
    sync(() => void s.shell.context.navigation.navigate('/detail'));
    await settle();
    expect(s.line()).toBeNull();
  });

  it('keys (05 §5.4): Up from the first row reaches it, Up again the tab; Down comes back through it', async () => {
    const s = await start();
    s.press('up');
    expect(s.focused()).toBe('banner/notice');
    s.press('up');
    expect(s.focused()).toBe('header/tab.home');
    s.press('down');
    expect(s.focused()).toBe('banner/notice');
    s.press('down');
    expect(s.focused()).toBe('s/a');
  });

  it.each(['tv', 'desktop', 'touch'] as const)(
    '%s: its sheet has Reload now, then Not now, which hides the line; the focus goes back to the screen',
    async (mode) => {
      const s = await start({ mode });
      const names = (rows: readonly HTMLButtonElement[]) =>
        rows.map((row) => row.textContent).filter((text) => text !== '');
      const rows = await s.sheet();
      expect(names(rows)).toEqual(['Reload now', 'Not now']);
      expect(s.element.querySelector('[role="dialog"] h2')?.textContent).toBe(
        'A new version of Salon is ready.',
      );
      expect(s.focused()).toBe('update.reload');
      s.press('ok');
      expect(s.updates.reload).toHaveBeenCalledTimes(1);
      s.press('down');
      s.press('ok');
      expect(s.updates.dismiss).toHaveBeenCalledTimes(1);
      expect(s.line()).toBeNull();
      expect(s.focused()).toBe('s/a');
    },
  );

  it('hidden from screen readers while a dialog covers the page, as the screen is', async () => {
    const s = await start({ mode: 'desktop' });
    sync(() => s.button('Open')?.click());
    expect(s.line()?.closest('[aria-hidden="true"]')).not.toBeNull();
    s.press('back');
    expect(s.line()?.closest('[aria-hidden="true"]')).toBeNull();
  });

  it('in French', async () => {
    const french = await createI18n({ deviceLanguage: 'fr-FR' });
    const s = await start({ overrides: { i18n: french } });
    expect(s.line()?.textContent).toBe(fr['shell.update.line']);
    const rows = await s.sheet();
    expect(rows.map((row) => row.textContent)).toEqual([
      fr['shell.update.reload'],
      fr['shell.update.later'],
    ]);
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
