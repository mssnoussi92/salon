// The dialog on the phone in a real Chromium with the real stylesheets (UI-13c, its review; 05 §2.16,
// §4.16): held sideways, long French words pushed the safe key, the focused one, under the screen's end.
// It has no ✕ and a tap outside does nothing, so its keys stay on the screen whatever its words, which
// scroll above them. What a dialog does is overlays.test.tsx's.
import { writable } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { createI18n } from '../i18n/create-i18n.ts';
import type { I18n, Translator } from '../i18n/types.ts';
import { settle, warmUp } from '../shell/test-support.tsx';
import { route, startTouch, sync, type TouchShell } from '../shell/touch/test-support.tsx';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import statesCss from '../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../styles/test-support.ts';
import tokensCss from '../styles/tokens.css?raw';
import { TextField } from './field.tsx';
import { Dialog } from './overlays.tsx';

warmUp();

let fr: I18n;
beforeAll(async () => {
  fr = await createI18n({ deviceLanguage: 'fr-FR' });
  // The global stylesheet, ahead of the CSS Modules as in the app; nothing moves in these tests.
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  const still = document.createElement('style');
  still.textContent =
    '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.append(still);
  await latinFontLoaded();
});

let s: TouchShell | undefined;
afterEach(() => {
  s?.stop();
  s = undefined;
  document.documentElement.removeAttribute('style');
});

interface Words {
  readonly title: string;
  readonly body: ComponentChildren;
  /** The keys as a screen gives them: the safe one first. */
  readonly keys: readonly [string, string];
}

/** 12 px between two sentences, as the screens' own dialogs have it. */
const lines = (...texts: readonly string[]): ComponentChildren =>
  texts.map((text, i) => (
    <p key={text} style={{ marginBlockStart: i === 0 ? '0px' : '12px', marginBlockEnd: '0px' }}>
      {text}
    </p>
  ));

type T = Translator['t'];
/** The app's own words in French, its longest confirmations first, then more than any screen says. */
const DIALOGS: Readonly<Record<string, (t: T) => Words>> = {
  'Supprimer tous les comptes': (t) => ({
    title: t('accounts.clear.title'),
    body: lines(t('accounts.clear.lost'), t('accounts.clear.kept')),
    keys: [t('accounts.clear.cancel'), t('accounts.clear.confirm')],
  }),
  'Vider le cache': (t) => ({
    title: t('settings.data.cache.title'),
    body: lines(t('settings.data.cache.lost'), t('settings.data.cache.kept')),
    keys: [t('settings.data.cancel'), t('settings.data.cache.confirm')],
  }),
  'Effacer la progression': (t) => ({
    title: t('settings.data.progress.title'),
    body: lines(t('settings.data.progress.lost', 'Secours'), t('settings.data.progress.kept')),
    keys: [t('settings.data.cancel'), t('settings.data.progress.confirm')],
  }),
  'keys of several words': (t) => ({
    title: t('onboarding.host.title'),
    body: lines(t('onboarding.host.sentence', 'http://pro•••:8080')),
    keys: [t('onboarding.host.new'), t('onboarding.host.anyway')],
  }),
  'a name of 60 characters and ten sentences': (t) => ({
    title: t(
      'accounts.delete.title',
      'Abonnement principal du salon, essai de décembre, chez Exemple',
    ),
    body: lines(
      ...Array.from({ length: 10 }, (_, i) => `${String(i)}. ${t('accounts.clear.kept')}`),
    ),
    keys: [t('accounts.delete.cancel'), t('accounts.delete.confirm')],
  }),
};

/** The dialog, open over a screen, laid out. */
async function open(words: Words, entry?: string) {
  const t = startTouch({ i18n: fr, routes: [route('/home', writable({}), { topLevel: true })] });
  s = t;
  await settle();
  sync(() => {
    t.shell.context.overlays.openDialog({
      labelledBy: 'long-title',
      render: (close) => (
        <Dialog
          id="long"
          titleId="long-title"
          title={words.title}
          safe="long.safe"
          {...(entry === undefined ? {} : { entry })}
          actions={[
            { id: 'long.safe', label: words.keys[0], onPress: close },
            { id: 'long.other', label: words.keys[1], variant: 'destructive', onPress: close },
          ]}
        >
          {words.body}
        </Dialog>
      ),
    });
  });
  await document.fonts.ready;
  for (let i = 0; i < 3; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
  const [frame] = t.dialogs();
  const title = frame?.querySelector('h2');
  const scroller = title?.parentElement;
  const panel = scroller?.parentElement;
  const safe = t.button(words.keys[0], frame);
  const other = t.button(words.keys[1], frame);
  if (!title || !scroller || !panel || !safe || !other) throw new Error('no dialog');
  return { t, title, scroller, panel, safe, other };
}

const box = (element: Element): DOMRect => element.getBoundingClientRect();
const inside = (rect: DOMRect, width: number, height: number): boolean =>
  rect.left >= 0 && rect.top >= 0 && rect.right <= width && rect.bottom <= height;

describe('a dialog on the phone: its keys never leave the screen (05 §2.16, §4.16)', () => {
  for (const [width, height, inset] of [
    [882, 344, 0],
    [915, 412, 0],
    // Less a browser's bars, with a gesture bar.
    [882, 264, 24],
    [344, 882, 0],
    [360, 640, 24],
  ] as const) {
    const sideways = height < 500;
    for (const [name, words] of Object.entries(DIALOGS)) {
      it(`${String(width)} × ${String(height)}, ${name}: both keys whole, every word within reach`, async () => {
        await page.viewport(width, height);
        document.documentElement.style.setProperty('--safe-area-bottom', `${String(inset)}px`);
        const d = await open(words(fr.translator.get().t));
        const [panel, safe, other] = [box(d.panel), box(d.safe), box(d.other)];
        expect([panel.width, panel.bottom]).toEqual([sideways ? 420 : width, height]);
        expect(panel.top).toBeGreaterThanOrEqual(0);
        for (const key of [safe, other]) {
          expect(inside(key, width, height - inset)).toBe(true);
          expect(key.height).toBeGreaterThanOrEqual(48);
        }
        // The safe one last: at the end when they stand side by side, else at the foot.
        expect(safe.top === other.top).toBe(sideways);
        const apart = sideways ? safe.left - other.right : safe.top - other.bottom;
        expect(apart).toBeGreaterThanOrEqual(8);
        expect(d.t.focused()).toBe('long.safe');
        // The words start at the title and scroll to their last line, never under a key.
        expect(box(d.title).top).toBeGreaterThanOrEqual(panel.top);
        expect(d.scroller.scrollWidth).toBe(d.scroller.clientWidth);
        d.scroller.scrollTop = d.scroller.scrollHeight;
        const last = box(d.scroller.querySelector('p:last-child') ?? d.scroller);
        const keysTop = Math.min(safe.top, other.top);
        expect(last.bottom).toBeLessThanOrEqual(keysTop - 8);
        expect(box(d.scroller).bottom).toBeLessThanOrEqual(keysTop);
        expect(last.bottom).toBeGreaterThan(box(d.scroller).top);
        expect(box(d.safe).top).toBe(safe.top);
      });
    }
  }

  it('882 × 344: the app’s longest confirmations show whole, nothing to scroll', async () => {
    await page.viewport(882, 344);
    for (const name of ['Supprimer tous les comptes', 'Vider le cache', 'Effacer la progression']) {
      const words = DIALOGS[name];
      if (words === undefined) throw new Error(name);
      const d = await open(words(fr.translator.get().t));
      expect(d.scroller.scrollHeight).toBe(d.scroller.clientHeight);
      d.t.stop();
    }
  });

  it('882 × 344: a field that measures itself on the screen is no wider than the dialog', async () => {
    await page.viewport(882, 344);
    const t = fr.translator.get().t;
    const d = await open(
      {
        title: t('accounts.rename.title'),
        body: (
          <div style={{ inlineSize: '416px' }}>
            <TextField
              id="long.name"
              label={t('accounts.rename.field')}
              value="Secours"
              hint={t('accounts.rename.hint')}
              onInput={() => undefined}
            />
          </div>
        ),
        keys: [t('accounts.rename.save'), t('accounts.rename.cancel')],
      },
      'long.name',
    );
    expect(d.t.focused()).toBe('long.name');
    const field = box(d.scroller.querySelector('input') ?? d.scroller);
    const within = box(d.scroller);
    expect(d.scroller.scrollWidth).toBe(d.scroller.clientWidth);
    expect(field.left).toBeGreaterThanOrEqual(within.left);
    expect(field.right).toBeLessThanOrEqual(within.right);
    for (const key of [d.safe, d.other]) expect(inside(box(key), 882, 344)).toBe(true);
  });

  // Seen on the laptop: Tab from the last key went to the page under the dialog (US-11 AC3).
  it('1280 × 800: Tab and Shift+Tab go round in the dialog, a field included, never to the page', async () => {
    await page.viewport(1280, 800);
    const t = fr.translator.get().t;
    const d = await open({
      title: t('accounts.rename.title'),
      body: <TextField id="long.name" label="Nom" value="Secours" onInput={() => undefined} />,
      keys: [t('accounts.rename.save'), t('accounts.rename.cancel')],
    });
    const field = d.scroller.querySelector('input');
    const outside = [...document.querySelectorAll('button')].filter(
      (each) => each.closest('[role="dialog"]') === null && each.tabIndex >= 0,
    );
    expect(outside.length).toBeGreaterThan(0);
    const walk = async (options?: { readonly shift: boolean }) => {
      const seen: (Element | null)[] = [];
      for (let i = 0; i < 4; i++) {
        await userEvent.tab(options);
        seen.push(document.activeElement);
      }
      return seen;
    };
    d.safe.focus();
    expect(await walk()).toEqual([d.other, field, d.safe, d.other]);
    d.safe.focus();
    expect(await walk({ shift: true })).toEqual([field, d.other, d.safe, field]);
    // The frame itself has the focus.
    const frame = d.panel.closest<HTMLElement>('[role="dialog"]');
    frame?.focus();
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(d.other);
  });

  // A film's ⋯, "À propos du film": the text to read has the focus, after the only key.
  it('1280 × 800: from a text that Tab does not stop on, wherever it stands, Tab stays in the dialog', async () => {
    await page.viewport(1280, 800);
    const t = fr.translator.get().t;
    const d = await open({
      title: t('accounts.rename.title'),
      body: <TextField id="long.name" label="Nom" value="Secours" onInput={() => undefined} />,
      keys: [t('accounts.rename.save'), t('accounts.rename.cancel')],
    });
    const field = d.scroller.querySelector('input');
    if (field === null) throw new Error('no field');
    const text = document.createElement('p');
    text.tabIndex = -1;
    text.textContent = 'Texte';
    const from = async (shift: boolean) => {
      text.focus();
      expect(document.activeElement).toBe(text);
      await userEvent.tab({ shift });
      return document.activeElement;
    };
    // After the last key, before the first stop, between two.
    d.panel.append(text);
    expect(await from(false)).toBe(field);
    expect(await from(true)).toBe(d.other);
    d.panel.prepend(text);
    expect(await from(false)).toBe(field);
    expect(await from(true)).toBe(d.other);
    d.safe.after(text);
    expect(await from(false)).toBe(d.other);
    expect(await from(true)).toBe(d.safe);
    // Nothing in the dialog that Tab stops on: the focus stays where it is.
    for (const each of [field, d.safe, d.other]) each.setAttribute('tabindex', '-1');
    for (const shift of [false, true]) {
      expect(await from(shift)).toBe(text);
      d.other.focus();
      await userEvent.tab({ shift });
      expect(document.activeElement).toBe(d.other);
    }
  });
});
