// The touch stage in the real shell, focus engine and kit (UI-13c; 05 §2.13, §3.1, §3.6, §4.4): the
// title's line and its accounts button, the table with its tabs and its slot, the choices' and the
// accounts' sheets, the notice, Back, the keys, the light. happy-dom: what it looks like and where it
// stands is touch-layout.browser.test.tsx's. Placeholders only.
import { writable } from '@salon/core/ports';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { playerEn } from '../../features/player/messages.en.ts';
import { playerFr } from '../../features/player/messages.fr.ts';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { settle, warmUp } from '../test-support.tsx';
import type { HeaderAccountsView, TouchLight } from '../types.ts';
import { account, route, startTouch, sync, type Said, type TouchShell } from './test-support.tsx';
import styles from './touch.module.css';

warmUp(
  () => import('./choices-sheet.tsx'),
  () => import('../header/coming-soon.tsx'),
);

let en: I18n;
let fr: I18n;
beforeAll(async () => {
  en = await createI18n({ deviceLanguage: 'en-GB' });
  fr = await createI18n({ deviceLanguage: 'fr-FR' });
});

/** A window of this size for the layouts' media queries, and a way to fold, open and turn it. */
function viewport(width: number, height: number): (width: number, height: number) => void {
  let size = { width, height };
  const fits = (query: string): boolean =>
    query.split(' and ').every((part) => {
      const found = /\((min|max)-(width|height): ([\d.]+)px\)/.exec(part);
      if (found === null) return false;
      const value = found[2] === 'width' ? size.width : size.height;
      return found[1] === 'min' ? value >= Number(found[3]) : value <= Number(found[3]);
    });
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return fits(query);
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
  return (nextWidth, nextHeight) => {
    size = { width: nextWidth, height: nextHeight };
    sync(() => {
      for (const listener of [...listeners]) listener();
    });
  };
}

let s: TouchShell;
afterEach(() => {
  s.stop();
  vi.unstubAllGlobals();
});

const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/[\u2066-\u2069]/g, '');
const cls = (name: string): string => styles[name] ?? 'none';

interface Options extends Partial<Omit<Parameters<typeof startTouch>[0], 'routes'>> {
  readonly light?: TouchLight;
}

/** Home and Live TV with a page one level down, on a phone held upright unless told otherwise. */
async function start(options: Options = {}) {
  const says = { home: writable<Said>({}), live: writable<Said>({}), film: writable<Said>({}) };
  const { light, ...rest } = options;
  s = startTouch({
    i18n: en,
    routes: [
      route('/home', says.home, {
        topLevel: true,
        section: 'home',
        ...(light === undefined ? {} : { touchLight: light }),
      }),
      route('/live', says.live, { topLevel: true, section: 'live' }),
      route('/film', says.film),
      route('/settings', writable<Said>({}), { topLevel: true, section: 'settings' }),
    ],
    ...rest,
  });
  await settle();
  return says;
}

const slotKey = (label = 'Resume', onPress: () => void = () => undefined) => ({
  main: { id: 'resume', label, onPress },
});

describe('the title’s line (05 §3.6, §4.4)', () => {
  it('names the section until the screen says a title; no ⚙, no clock, no ⋯ without choices', async () => {
    viewport(412, 915);
    const says = await start();
    expect(s.title()?.textContent).toBe('Home');
    expect([...(s.line()?.querySelectorAll('button') ?? [])]).toEqual([s.accounts()]);
    expect(plain(s.line()?.textContent)).toBe('Home');
    sync(() => says.home.set({ title: { title: 'Good evening' } }));
    expect(s.title()?.textContent).toBe('Good evening');
    sync(() => s.button('Live TV')?.click());
    await settle();
    expect(s.title()?.textContent).toBe('Live TV');
  });

  it('one level down: ‹ Back and the title the screen says, no accounts, no tabs; without a title, no line', async () => {
    viewport(412, 915);
    const says = await start();
    s.go('/film');
    await settle();
    expect(s.line()).toBeNull();
    expect(s.tabs()).toHaveLength(0);
    sync(() => says.film.set({ title: { title: 'The Long Way' } }));
    expect(s.title()?.textContent).toBe('The Long Way');
    expect(s.accounts()).toBeNull();
    sync(() => s.button('Back', s.line() ?? undefined)?.click());
    await settle();
    expect(s.path()).toBe('/home');
  });

  it('a title that is a key, and a key beside it, before the accounts (05 §4.7.1)', async () => {
    viewport(884, 1104);
    const says = await start();
    const [opens, beside] = [vi.fn(), vi.fn()];
    sync(() =>
      says.home.set({
        title: {
          title: 'Arabic',
          opens: { name: 'Arabic · Languages', isOpen: false, onPress: opens },
          beside: {
            ...{ icon: 'filter', text: 'Comedy +1', isOn: true },
            ...{ name: 'Filters: comedy, rated 7+', isOpen: true, onPress: beside },
          },
        },
      }),
    );
    const keys = [...(s.line()?.querySelectorAll('button') ?? [])];
    expect(keys.map((key) => plain(key.getAttribute('aria-label')))).toEqual([
      'Arabic · Languages',
      'Filters: comedy, rated 7+',
      'Account: Living room',
    ]);
    expect(keys.map((key) => key.getAttribute('aria-expanded'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(plain(keys[0]?.textContent)).toBe('Arabic');
    expect(plain(keys[1]?.textContent)).toBe('Comedy +1');
    sync(() => keys[0]?.click());
    sync(() => keys[1]?.click());
    expect([opens, beside].map((each) => each.mock.calls.length)).toEqual([1, 1]);
  });

  it('⋯: the page’s own act, else the category’s choices in a sheet that follows them', async () => {
    viewport(412, 915);
    const says = await start();
    const own = vi.fn();
    sync(() => says.home.set({ title: { title: 'Home', onMore: own } }));
    // After the accounts button, 05 §4.4.
    expect(
      [...(s.line()?.querySelectorAll('button') ?? [])].map((b) =>
        plain(b.getAttribute('aria-label')),
      ),
    ).toEqual(['Account: Living room', 'More options']);
    sync(() => s.button('More options')?.click());
    expect(own).toHaveBeenCalledTimes(1);

    const onChoose = vi.fn();
    const hide = vi.fn();
    const choices = (value: string) => ({
      heading: 'Drama',
      note: '1,240 films',
      rows: [
        {
          id: 'sort',
          label: 'Sort',
          value,
          options: [
            { id: 'added', label: 'Recently added', chosen: true },
            { id: 'az', label: 'A–Z', chosen: false },
          ],
          onChoose,
        },
        { id: 'hide', label: 'Hide this category', onChoose: hide },
      ],
    });
    sync(() => says.home.set({ choices: choices('Recently added') }));
    sync(() => s.button('More options')?.click());
    await settle();
    const [sheet] = s.dialogs();
    expect(sheet?.querySelector('h2')?.textContent).toBe('Drama');
    expect(sheet?.textContent).toContain('1,240 films');
    expect(s.focused()).toBe('choices.sort');
    // The screen's words change under it: the sheet says the new ones.
    sync(() => says.home.set({ choices: choices('A–Z') }));
    expect(s.item('choices.sort')?.textContent).toContain('A–Z');
    // A row with options opens them in a sheet on top, on the chosen one; Back goes one at a time.
    s.press('ok');
    expect(s.dialogs()).toHaveLength(2);
    expect(s.focused()).toBe('choices-sort.added');
    s.press('back');
    expect(s.dialogs()).toHaveLength(1);
    expect(s.focused()).toBe('choices.sort');
    s.press('ok');
    s.press('down');
    s.press('ok');
    expect(onChoose).toHaveBeenCalledWith('az');
    expect(s.dialogs()).toHaveLength(0);
    // A plain act: the sheet closes, then it is done.
    sync(() => s.button('More options')?.click());
    await settle();
    sync(() => s.item('choices.hide')?.click());
    expect(hide).toHaveBeenCalledTimes(1);
    expect(s.dialogs()).toHaveLength(0);
  });

  describe('⋯, and the choices’ part comes late or not at all (CHORE-CARDS-19)', () => {
    const CHOICES = {
      heading: 'Drama',
      rows: [{ id: 'hide', label: 'Hide this category', onChoose: () => undefined }],
    };
    let asked = 0;
    beforeEach(() => {
      asked = 0;
      vi.doMock('./choices-sheet.tsx', () => {
        asked += 1;
        throw new Error('not loaded');
      });
    });
    afterEach(() => vi.doUnmock('./choices-sheet.tsx'));

    /** An import takes its time on a busy machine; under the test's own 5 s. */
    const soon = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 4_000 });
    const toasts = (): string => s.element.querySelector('[role="status"]')?.textContent ?? '';

    it.each([
      ['en-GB', 'More options', playerEn],
      ['fr-FR', 'Plus d’options', playerFr],
    ] as const)(
      '%s: says so once, as the player does; the next tap asks again',
      async (at, name, words) => {
        viewport(344, 882);
        const says = await start({ i18n: at === 'fr-FR' ? fr : en });
        sync(() => says.home.set({ choices: CHOICES }));
        const more = (): void => sync(() => s.button(name)?.click());
        more();
        more();
        await soon(() => expect(toasts()).not.toBe(''));
        await settle();
        expect(toasts()).toBe(words['player.sheets.unloaded']);
        expect(s.dialogs()).toHaveLength(0);
        vi.doUnmock('./choices-sheet.tsx');
        more();
        await soon(() => expect(s.dialogs()).toHaveLength(1));
      },
    );

    it('two taps before it comes: one sheet', async () => {
      vi.doUnmock('./choices-sheet.tsx');
      viewport(344, 882);
      const says = await start();
      sync(() => says.home.set({ choices: CHOICES }));
      sync(() => s.button('More options')?.click());
      sync(() => s.button('More options')?.click());
      await soon(() => expect(s.dialogs()).not.toHaveLength(0));
      await settle();
      expect(s.dialogs()).toHaveLength(1);
    });

    it('the screen that offered them is gone: nothing is said', async () => {
      viewport(344, 882);
      const says = await start();
      sync(() => says.home.set({ choices: CHOICES }));
      sync(() => s.button('More options')?.click());
      sync(() => s.button('Live TV')?.click());
      await soon(() => expect(asked).toBe(1));
      await settle();
      expect(toasts()).toBe('');
    });
  });
});

describe('the accounts button (05 §4.4 "The look")', () => {
  const all = (expiry: HeaderAccountsView['expiry'] = null): HeaderAccountsView => ({
    view: 'all',
    expiry,
  });
  const name = (): string => plain(s.accounts()?.getAttribute('aria-label'));
  const icons = (): (string | null | undefined)[] =>
    [...(s.accounts()?.querySelectorAll('use') ?? [])].map((use) =>
      use.getAttribute('href')?.replace(/^.*#/, ''),
    );

  it('one account: its icon alone, round, named "Account: …"', async () => {
    viewport(412, 915);
    await start();
    expect(s.accounts()?.textContent).toBe('');
    expect(name()).toBe('Account: Living room');
    expect(icons()).toEqual(['account']);
    expect(s.accounts()?.classList.contains(cls('pill'))).toBe(false);
  });

  it('several: all of them round; one of them a pill with its name, and the title gives way', async () => {
    viewport(412, 915);
    await start({ several: all() });
    expect([s.accounts()?.textContent, name(), icons()]).toEqual([
      '',
      'All accounts',
      ['all-accounts'],
    ]);
    sync(() => s.several.set({ view: 'one', expiry: null }));
    expect([plain(s.accounts()?.textContent), name(), icons()]).toEqual([
      'Living room',
      'Showing: Living room',
      ['account'],
    ]);
    expect(s.accounts()?.classList.contains(cls('pill'))).toBe(true);
    expect(s.title()?.hasAttribute('data-small')).toBe(true);
    sync(() => s.several.set(all()));
    expect(s.title()?.hasAttribute('data-small')).toBe(false);
  });

  it('its mark under 7 days, a shape by how soon; the name says whose and how long', async () => {
    viewport(412, 915);
    await start({ active: account('Living room', { band: 'week', minutesLeft: 1421 }) });
    expect(icons()).toEqual(['account', 'clock']);
    expect(name()).toBe('Account: Living room, ends in 23 h 41 min');
    sync(() => s.active.set(account('Living room', { band: 'warning', minutesLeft: 312 })));
    expect(icons()).toEqual(['account', 'warning']);
    sync(() => s.active.set(account('Living room', { band: 'expired', minutesLeft: 0 })));
    expect(icons()).toEqual(['account', 'alert']);
    expect(name()).toBe('Account: Living room, has expired');
    // Under All accounts: the one that ends first, by its name.
    sync(() =>
      s.several.set(
        all({ nickname: 'Trial Monday', countdown: { band: 'danger', minutesLeft: 41 } }),
      ),
    );
    expect(icons()).toEqual(['all-accounts', 'alert']);
    expect(name()).toBe('All accounts, “Trial Monday” ends in 41 min');
    // More than 7 days: no mark.
    sync(() => s.active.set(account()));
    sync(() => s.several.set(null));
    expect(icons()).toEqual(['account']);
  });

  it('in French', async () => {
    viewport(412, 915);
    await start({
      i18n: fr,
      several: all({ nickname: 'Essai lundi', countdown: { band: 'week', minutesLeft: 1421 } }),
    });
    expect(s.title()?.textContent).toBe('Accueil');
    expect(name()).toBe('Tous les comptes, « Essai lundi » se termine dans 23 h 41 min');
  });

  it('opens the accounts’ sheet on its row; ✕, a tap outside and Back close it before the screen is left', async () => {
    viewport(412, 915);
    await start();
    s.go('/live');
    await settle();
    s.tap(s.accounts());
    expect(s.accounts()?.getAttribute('aria-expanded')).toBe('true');
    expect(s.switcher.openings.map((opening) => opening.from)).toEqual(['chip']);
    expect(s.focused()).toBe('switcher.other');
    s.press('back');
    await settle();
    expect(s.dialogs()).toHaveLength(0);
    expect(s.path()).toBe('/live');
    expect(s.focused()).toBe('header/account');
    s.tap(s.accounts());
    s.tap(s.button('Close', s.dialogs()[0]));
    expect(s.dialogs()).toHaveLength(0);
    s.tap(s.accounts());
    s.tap(s.dialogs()[0]?.querySelector('h2'));
    expect(s.dialogs()).toHaveLength(1);
    s.tap(s.dialogs()[0]?.parentElement);
    expect(s.dialogs()).toHaveLength(0);
    s.press('back');
    await settle();
    expect(s.path()).toBe('/home');
  });
});

describe('a sheet’s drag (05 §2.16)', () => {
  it('from the foot it follows the finger; from the side, on the Fold, it stays', async () => {
    const drag = (): string | undefined => {
      const [sheet] = s.dialogs();
      const head = sheet?.querySelector('h2')?.parentElement;
      const pointer = (type: string, clientY: number) =>
        sync(
          () =>
            void head?.dispatchEvent(
              new PointerEvent(type, { bubbles: true, isPrimary: true, button: 0, clientY }),
            ),
        );
      pointer('pointerdown', 500);
      pointer('pointermove', 540);
      const moved = sheet?.querySelector<HTMLElement>('[data-focus-id="switcher"], [style]');
      const at = moved?.style.transform;
      pointer('pointercancel', 540);
      return at;
    };
    const turn = viewport(412, 915);
    await start();
    s.tap(s.accounts());
    expect(drag()).toBe('translateY(40px)');
    // The Fold opened with the sheet open: the same sheet, now at the side.
    turn(884, 1104);
    expect(s.dialogs()).toHaveLength(1);
    expect(drag() ?? '').toBe('');
  });
});

describe('the table (05 §2.13, §3.1, §3.5)', () => {
  const labels = (): (string | null)[] => s.tabs().map((tab) => tab.textContent);
  const wordsHidden = (): (boolean | undefined)[] =>
    s
      .tabs()
      .map((tab) =>
        tab.querySelector('span:last-child')?.classList.contains(UTILITY_CLASSES.visuallyHidden),
      );
  const table = (): Element | null | undefined =>
    s.element.querySelector('nav')?.closest(`.${cls('table')}`);

  it('four tabs, the section’s open; Settings has none, and no line and no table over it', async () => {
    viewport(412, 915);
    await start();
    expect(labels()).toEqual(['Home', 'Live TV', 'Movies', 'Series']);
    expect(s.tabs()[0]?.getAttribute('aria-current')).toBe('page');
    sync(() => s.tabs()[1]?.click());
    await settle();
    expect(s.path()).toBe('/live');
    expect(s.tabs()[1]?.getAttribute('aria-current')).toBe('page');
    s.go('/settings');
    await settle();
    expect(s.tabs()).toHaveLength(0);
    expect(s.line()).toBeNull();
    s.press('back');
    await settle();
    expect(s.tabs()).toHaveLength(4);
  });

  it('the slot comes, changes and goes with what the screen says, the tabs and the focus where they were', async () => {
    viewport(412, 915);
    const says = await start();
    const slot = () => s.element.querySelector(`.${cls('slot')}`);
    const [home] = s.tabs();
    expect(slot()).toBeNull();
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('table/tab.home');
    const onPress = vi.fn();
    sync(() => says.home.set({ slot: slotKey('Resume', onPress) }));
    expect(slot()?.textContent).toBe('Resume');
    expect(s.tabs()[0]).toBe(home);
    expect(s.focused()).toBe('table/tab.home');
    sync(() =>
      says.home.set({
        slot: {
          main: {
            ...slotKey('Resume').main,
            onPress,
            icon: 'play',
            note: 'ends at 22:06',
            progress: 0.35,
          },
          others: <span id="chip">Trailer</span>,
        },
      }),
    );
    expect(slot()?.textContent).toBe('Resumeends at 22:06Trailer');
    expect(slot()?.querySelector<HTMLElement>(`.${cls('keyThread')}`)?.style.transform).toBe(
      'scaleX(0.35)',
    );
    sync(() => s.item('resume')?.click());
    expect(onPress).toHaveBeenCalledTimes(1);
    sync(() => says.home.set({}));
    expect(slot()).toBeNull();
    expect(s.tabs()[0]).toBe(home);
  });

  it('one level down the slot alone; nothing without one', async () => {
    viewport(412, 915);
    const says = await start();
    s.go('/film');
    await settle();
    expect(s.element.querySelector(`.${cls('table')}`)).toBeNull();
    sync(() => says.film.set({ slot: slotKey('Play') }));
    const own = s.element.querySelector(`.${cls('table')}`);
    expect(own?.textContent).toBe('Play');
    expect(own?.classList.contains(cls('withTabs'))).toBe(false);
  });

  it('a film’s page: the line over its window, a key a reader hears in full, the small keys under it on a phone alone', async () => {
    const turn = viewport(412, 915);
    const says = await start();
    s.go('/film');
    await settle();
    sync(() =>
      says.film.set({
        title: { title: '', over: true },
        slot: {
          main: { ...slotKey().main, name: 'Resume from 42:10', note: 'ends at 22:06' },
          under: <span>Favourite</span>,
        },
      }),
    );
    expect(s.item('resume')?.getAttribute('aria-label')).toBe('Resume from 42:10, ends at 22:06');
    expect(s.element.querySelector(`.${cls('under')}`)?.textContent).toBe('Favourite');
    expect(s.element.querySelector(`.${cls('line')}`)?.classList.contains(cls('over'))).toBe(true);
    // The page has them itself there.
    turn(884, 1104);
    expect(s.element.querySelector(`.${cls('under')}`)).toBeNull();
    sync(() => says.film.set({ title: { title: 'Film' } }));
    expect(s.element.querySelector(`.${cls('line')}`)?.classList.contains(cls('over'))).toBe(false);
  });

  it('on its side the tabs are icons named by their words, the key its icon named in full; the Fold keeps the words', async () => {
    const turn = viewport(915, 412);
    const says = await start();
    expect(table()?.classList.contains(cls('side'))).toBe(true);
    expect(wordsHidden()).toEqual([true, true, true, true]);
    sync(() =>
      says.home.set({
        slot: {
          main: { ...slotKey().main, icon: 'play', note: 'ends at 22:06' },
          others: <span>Trailer</span>,
        },
      }),
    );
    expect(s.item('resume')?.getAttribute('aria-label')).toBe('Resume, ends at 22:06');
    expect(table()?.textContent).not.toContain('Trailer');
    const [home] = s.tabs();
    const main = s.element.querySelector('main');
    turn(884, 1104);
    expect(table()?.classList.contains(cls('beside'))).toBe(true);
    expect(wordsHidden()).toEqual([false, false, false, false]);
    turn(344, 882);
    expect(table()?.classList.contains(cls('stacked'))).toBe(true);
    // Folding keeps the screen and the tabs (US-15 AC4).
    expect(s.element.querySelector('main')).toBe(main);
    expect(s.tabs()[0]).toBe(home);
  });

  it('the keys: line, screen, slot, tabs from the top down; Up from the line goes round to the table', async () => {
    viewport(412, 915);
    const says = await start();
    sync(() => says.home.set({ slot: slotKey() }));
    s.press('up');
    expect(s.focused()).toBe('header/account');
    s.press('up');
    expect(s.focused()).toBe('table/tab.home');
    s.press('up');
    expect(s.focused()).toBe('table/resume');
    s.press('up');
    expect(s.focused()).toBe('s/a');
    s.press('down');
    expect(s.focused()).toBe('table/resume');
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('table/tab.live');
  });

  it('under a sheet the line and the table are out of the way of screen readers', async () => {
    viewport(412, 915);
    await start();
    sync(() => s.accounts()?.click());
    expect(s.line()?.getAttribute('aria-hidden')).toBe('true');
    expect(table()?.getAttribute('aria-hidden')).toBe('true');
    s.press('back');
    expect(s.line()?.hasAttribute('aria-hidden')).toBe(false);
  });
});

describe('the notice under the title (05 §4.5 item 4)', () => {
  it('one line that opens what the screen says, on the TV too', async () => {
    viewport(412, 915);
    const says = await start();
    const onOpen = vi.fn();
    const notice = { icon: 'alert', text: 'Trial Monday ends in 5 h 12 min', onOpen } as const;
    sync(() => says.home.set({ notice }));
    const line = s.button(notice.text);
    expect(line).toBeDefined();
    sync(() => line?.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
    s.stop();
    const tv = await start({ mode: 'tv' });
    sync(() => tv.home.set({ notice }));
    expect(s.button(notice.text)).toBeDefined();
  });
});

describe('the light (05 §2.2, §2.12)', () => {
  const layer = () => s.element.querySelector(`.${cls('light')}`);
  const root = () => {
    const { light, lamp } = document.documentElement.dataset;
    return [light, lamp];
  };

  it('none on a route that doesn’t name its place; the TV’s is its frame’s', async () => {
    viewport(412, 915);
    await start();
    expect([layer(), root()]).toEqual([null, [undefined, undefined]]);
    s.stop();
    await start({ mode: 'tv', light: 'home' });
    expect([layer(), root()]).toEqual([null, ['home', 'full']]);
  });

  it('in the player none while something plays, then low and faint when the screen says so', async () => {
    viewport(412, 915);
    const says = await start({ light: 'player' });
    expect(layer()).toBeNull();
    sync(() => says.home.set({ stage: { tableTop: 658, light: 'live', lamp: 'low' } }));
    expect(layer()).not.toBeNull();
    expect(root()).toEqual(['live', 'low']);
    sync(() => says.home.set({ stage: { tableTop: 658, light: 'live', lamp: 'faint' } }));
    expect(root()).toEqual(['live', 'faint']);
    sync(() => says.home.set({}));
    expect([layer(), root()]).toEqual([null, [undefined, undefined]]);
  });

  it('gone again on the next route, and with the mode', async () => {
    viewport(412, 915);
    await start({ light: 'home' });
    expect(layer()).not.toBeNull();
    expect(root()).toEqual(['home', 'full']);
    s.go('/live');
    await settle();
    expect([layer(), root()]).toEqual([null, [undefined, undefined]]);
    s.press('back');
    await settle();
    expect(layer()).not.toBeNull();
    // (The choice is kept in the library, which this shell hasn’t.)
    sync(() => void s.ui.choose('desktop').catch(() => undefined));
    expect([layer(), root()]).toEqual([null, [undefined, undefined]]);
  });
});

describe('the on-screen keyboard (05 §4.2; §3.6, S14)', () => {
  /** A phone whose keyboard takes 300 px: the visual viewport alone shrinks. */
  function keyboard(): void {
    const seen = Object.assign(new EventTarget(), {
      height: window.innerHeight - 300,
      offsetTop: 0,
      scale: 1,
    });
    vi.stubGlobal('visualViewport', seen);
  }
  const table = (): string | undefined =>
    document.querySelector<HTMLElement>(`.${cls('table')}`)?.style.transform;

  it('a form’s table stands on it; any other stays under it, as Search’s filter does', async () => {
    keyboard();
    const says = await start();
    expect(table()).toBe('');
    sync(() => says.home.set({ slot: { others: <span>All</span> } }));
    expect(table()).toBe('');
    const main = { id: 'go', label: 'Go', onPress: () => undefined };
    sync(() => says.home.set({ slot: { main, overKeyboard: true } }));
    expect(table()).toBe('translateY(-300px)');
    sync(() => says.home.set({ slot: { main } }));
    expect(table()).toBe('');
  });
});
