// The TV's frame in the real shell (UI-13b; 05 §3.2, §3.6, §4.4, §5.2 row 7, §5.4, §5.9), by keys alone:
// the line, what stands behind the screen, the words a screen gives, Back that climbs, and the paths of
// 05 §5.9 that cross the frame. How it looks: tv-layout.browser.test.tsx. Placeholders only.
import type { Countdown } from '@salon/core/app';
import { writable, type InputAction } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Button } from '../../components/button.tsx';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { settle } from '../test-support.tsx';
import {
  account,
  route,
  startTouch,
  sync,
  type Said,
  type TouchOptions,
  type TouchShell,
} from '../touch/test-support.tsx';
import styles from './frame.module.css';

let en: I18n;
beforeAll(async () => {
  en = await createI18n({ deviceLanguage: 'en-GB' });
});

let s: TouchShell;
afterEach(() => s.stop());

const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/[\u2066-\u2069]/g, '');
const root = document.documentElement;
const frame = (): HTMLElement | null => s.element.querySelector('[data-top]');

/** The five sections, a category inside Movies, a film one level down, the player. */
async function start(options: Partial<TouchOptions> = {}) {
  const home = writable<Said>({});
  const section = (id: 'live' | 'movies' | 'series' | 'settings') =>
    route(`/${id}`, writable<Said>({}), { topLevel: true, section: id });
  s = startTouch({
    i18n: en,
    mode: 'tv',
    routes: [
      route('/home', home, { topLevel: true, section: 'home' }),
      section('live'),
      section('movies'),
      section('series'),
      section('settings'),
      route('/movies/c/7', writable<Said>({}), { section: 'movies' }),
      route('/film', writable<Said>({}), { stage: { tableTop: 768, light: 'films' } }),
      route('/play', writable<Said>({}), { stage: { tableTop: 744, light: 'off' } }),
    ],
    ...options,
  });
  await settle();
  return home;
}

/** The keys one after the other, each once the screen it opened is there. */
async function keys(...actions: readonly InputAction[]): Promise<void> {
  for (const action of actions) {
    s.press(action);
    await settle();
  }
}
/** Where the remote is, and on which screen. */
const at = (): string => `${s.path()} ${s.focused() ?? ''}`;

describe('the line (05 §3.2, §4.4)', () => {
  it('the mark, the five sections, the accounts, the clock; one level down the clock alone', async () => {
    await start();
    expect(s.tabs().map((tab) => tab.textContent)).toEqual([
      'Home',
      'Live TV',
      'Movies',
      'Series',
      'Settings',
    ]);
    expect(s.button('Home')?.getAttribute('aria-current')).toBe('page');
    expect(s.line()?.querySelector('p')?.textContent).toBe('Salon');
    expect(s.line()?.lastElementChild?.textContent).toBe('21:40');
    s.go('/film');
    await settle();
    expect(s.line()?.textContent).toBe('21:40');
  });

  /** What a reader of the screen sees of the accounts while the remote is elsewhere. */
  const atRest = (): string =>
    [...(s.accounts()?.children ?? [])]
      .filter((part) => !part.classList.contains(styles['onFocus'] ?? 'none'))
      .map((part) => plain(part.textContent))
      .join('');

  const LATER: Countdown = { band: 'week', minutesLeft: 23 * 60 + 41 };
  const SOON: Countdown = { band: 'warning', minutesLeft: 312 };
  it.each([
    ['one account: its icon', null, undefined, '', 'Living room', 1],
    ['one that ends this week: the time left on focus', null, LATER, '', '23 h 41 min', 1],
    ['one that ends in under six hours: its mark at rest', null, SOON, '', '5 h 12 min', 2],
    ['several, together', 'all', undefined, '', 'All accounts', 1],
    ['several, one shown: its name stays', 'one', undefined, 'Living room', 'Living room', 1],
  ] as const)('%s', async (_, view, countdown, rest, whole, icons) => {
    await start({
      ...(countdown === undefined ? {} : { active: account('Living room', countdown) }),
      ...(view === null ? {} : { several: { view, expiry: null } }),
    });
    expect(atRest()).toBe(rest);
    expect(plain(s.accounts()?.textContent)).toContain(whole);
    expect(plain(s.accounts()?.getAttribute('aria-label'))).toContain(whole);
    expect(s.accounts()?.querySelectorAll('svg')).toHaveLength(icons);
  });
});

describe('what stands behind the screen (05 §2.12, §3.2)', () => {
  it('the table slides under a screen that stays; one that comes back on its own edge finds it there', async () => {
    const home = await start();
    const slides = (): boolean => frame()?.classList.contains(styles['slides'] ?? 'none') === true;
    const picture = () =>
      new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    await picture();
    sync(() => home.set({ stage: { tableTop: 376 } }));
    expect([frame()?.dataset['top'], slides()]).toEqual(['376', true]);
    s.go('/play');
    await settle();
    sync(() => home.set({}));
    s.press('back');
    await vi.waitFor(() => expect(frame()?.dataset['top']).toBe('134'), { interval: 1 });
    // Home says its evening's edge once it is there, before anyone has seen it.
    sync(() => home.set({ stage: { tableTop: 376 } }));
    expect([frame()?.dataset['top'], slides()]).toEqual(['376', false]);
    await picture();
    sync(() => home.set({}));
    expect([frame()?.dataset['top'], slides()]).toEqual(['134', true]);
  });

  it('the wall, the light and the table, in the section’s colours; nothing in the player', async () => {
    await start();
    expect(frame()?.dataset).toMatchObject({ top: '134' });
    expect(
      [...s.element.querySelectorAll('[data-stage]')].map((n) => n.getAttribute('data-stage')),
    ).toEqual(['behind', 'wall', 'light', 'table']);
    expect(root.dataset).toMatchObject({ light: 'home', lamp: 'full' });
    for (const [path, light] of [
      ['/live', 'live'],
      ['/movies/c/7', 'films'],
      ['/series', 'series'],
      ['/settings', 'home'],
      ['/film', 'films'],
    ] as const) {
      s.go(path);
      await settle();
      expect(root.dataset['light']).toBe(light);
    }
    // The film's route names 768 for the laptop: on the TV the edge is what the screen itself says.
    expect(frame()?.dataset).toMatchObject({ top: '134' });
    s.go('/play');
    await settle();
    expect(frame()).toBeNull();
    expect(root.dataset['light']).toBeUndefined();
  });

  it('a screen that moves the table’s edge, and its words, keys and window', async () => {
    const home = await start();
    const onOpen = vi.fn();
    sync(() =>
      home.set({
        stage: { tableTop: 660, light: 'series', lamp: 'low' },
        wall: {
          title: 'The Lighthouse',
          size: 1,
          facts: ['Season 2', 'Episode 5'],
          plot: { text: 'A plot', lines: 3, onOpen },
          keys: <Button id="more" label="More" />,
          window: { kind: 'ornament', seed: 'The Lighthouse' },
        },
      }),
    );
    expect(frame()?.dataset).toMatchObject({ top: '660', window: 'ornament' });
    expect(root.dataset).toMatchObject({ light: 'series', lamp: 'low' });
    expect(s.element.querySelector('h1')?.textContent).toBe('The Lighthouse');
    // Up from the screen: the wall's keys, its plot, then the line (05 §5.4).
    await keys('up');
    expect(at()).toBe('/home s/wall/more');
    await keys('up', 'ok');
    expect(onOpen).toHaveBeenCalledOnce();
    await keys('up');
    expect(at()).toBe('/home header/tab.home');
    await keys('down');
    expect(at()).toBe('/home s/wall/more');
  });
});

describe('Back climbs (05 §5.2 row 7; J4)', () => {
  it.each(['/live', '/movies', '/series', '/movies/c/7'])(
    'in %s: the open section in the line, then Home, then “Leave Salon?”',
    async (path) => {
      await start();
      s.go(path);
      await settle();
      const tab = `header/tab.${path.split('/')[1] ?? ''}`;
      await keys('right');
      expect(at()).toBe(`${path} s/b`);
      await keys('back');
      expect(at()).toBe(`${path} ${tab}`);
      // Down leads back to the place.
      await keys('down');
      expect(at()).toBe(`${path} s/b`);
      await keys('back', 'back');
      expect(s.path()).toBe('/home');
      expect(s.dialogs()).toHaveLength(0);
      await keys('back');
      expect(s.dialogs()).toHaveLength(1);
    },
  );

  it('from Settings and from a film Back leaves at once; a dialog closes first', async () => {
    await start();
    s.go('/settings');
    await settle();
    await keys('back');
    expect(s.path()).toBe('/home');
    s.go('/live');
    s.go('/film');
    await settle();
    await keys('back');
    expect(at()).toBe('/live s/a');
    await keys('up', 'up', 'ok');
    expect(s.dialogs()).toHaveLength(1);
    await keys('back');
    expect(at()).toBe('/live header/account');
    expect(s.dialogs()).toHaveLength(0);
  });

  it('a held Back is one step', async () => {
    await start();
    s.go('/live');
    await settle();
    s.press('back');
    for (const phase of ['repeat', 'repeat', 'up'] as const) {
      sync(
        () => void s.shell.handle({ action: 'back', phase, heldMs: 900, at: 0, source: 'keys' }),
      );
    }
    await settle();
    expect(at()).toBe('/live header/tab.live');
  });

  it('on the laptop and on the phone it goes Home', async () => {
    for (const mode of ['desktop', 'touch'] as const) {
      await start({ mode });
      s.go('/live');
      await settle();
      await keys('back');
      expect(s.path()).toBe('/home');
      if (mode === 'desktop') s.stop();
    }
  });
});

// Every path of 05 §5.9 that crosses the frame, from the screen's first item to the next screen's.
describe('the paths of 05 §5.9 across the frame', () => {
  it.each([
    ['path 1: Live TV’s favourites from Home', ['up', 'right', 'down'], '/live s/a'],
    ['path 5: a film by browsing', ['up', 'right', 'right', 'down'], '/movies s/a'],
    ['path 12: a setting', ['up', 'right', 'right', 'right', 'right', 'down'], '/settings s/a'],
    ['switch account, up to the sheet', ['up', 'up', 'ok'], '/home switcher.other'],
    ['switch account', ['up', 'up', 'ok', 'ok'], '/home header/account'],
    [
      'Right past the last section',
      ['up', 'right', 'right', 'right', 'right', 'right'],
      '/home header/account',
    ],
  ] as const)('%s', async (_, path, end) => {
    await start();
    await keys(...path);
    expect(at()).toBe(end);
  });

  it('path 14: another section from deep inside a grid, 3 presses', async () => {
    await start();
    s.go('/movies/c/7');
    await settle();
    await keys('right', 'back', 'right', 'down');
    expect(at()).toBe('/series s/a');
  });
});
