// The laptop's frame in the real shell, focus engine and kit (UI-13b; 05 §3.6, §4.4, §5.2, §5.4): what the
// top line says, the wall in the path of the keys, the light it asks for, the player without a frame, a
// change of mode, and whose chunk it is. happy-dom: what it looks like and where it stands is
// desktop-layout.browser.test.tsx's. Placeholders only.
import type { Countdown } from '@salon/core/app';
import { writable, type UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../../components/button.tsx';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { settle, warmUp } from '../test-support.tsx';
import {
  account,
  route,
  startTouch,
  sync,
  type Said,
  type TouchOptions,
  type TouchShell,
} from '../touch/test-support.tsx';
import type { RouteDef } from '../types.ts';
import * as chunk from './entry.ts';

warmUp(
  () => import('../stage/window.tsx'),
  () => import('../touch/touch-stage.tsx'),
  () => import('../tv/tv-frame.tsx'),
);

let en: I18n;
beforeAll(async () => {
  en = await createI18n({ deviceLanguage: 'en-GB' });
});

let s: TouchShell;
beforeEach(() => vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined));
afterEach(() => {
  s.stop();
  vi.restoreAllMocks();
});

const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/[\u2066-\u2069]/g, '');
const root = document.documentElement;

interface Started {
  readonly home: ReturnType<typeof writable<Said>>;
  readonly film: ReturnType<typeof writable<Said>>;
  readonly play: ReturnType<typeof writable<Said>>;
}

/** Home, Live TV, a film one level down and the player, whose route has no light. */
async function start(
  options: Partial<TouchOptions> = {},
  routes: readonly RouteDef[] = [],
): Promise<Started> {
  const says = { home: writable<Said>({}), film: writable<Said>({}), play: writable<Said>({}) };
  s = startTouch({
    i18n: en,
    mode: 'desktop',
    routes: [
      route('/home', says.home, { topLevel: true, section: 'home', stage: { tableTop: 678 } }),
      route('/live', writable<Said>({}), { topLevel: true, section: 'live' }),
      route('/film', says.film, { stage: { tableTop: 768, light: 'films' } }),
      route('/play', says.play, { stage: { tableTop: 744, light: 'off' } }),
      ...routes,
    ],
    ...options,
  });
  await settle();
  return says;
}

const wall = (): HTMLElement | null => s.element.querySelector('[data-top]');
const title = (): string => plain(s.element.querySelector('h1')?.textContent);

describe('the top line (05 §3.6, §4.4)', () => {
  it('the mark, the five sections in words, the accounts, the clock; the open section is said', async () => {
    await start();
    expect(plain(s.line()?.querySelector('p')?.textContent)).toBe('Salon');
    expect(s.tabs().map((tab) => tab.textContent)).toEqual([
      'Home',
      'Live TV',
      'Movies',
      'Series',
      'Settings',
    ]);
    expect(s.button('Home')?.getAttribute('aria-current')).toBe('page');
    expect(plain(s.line()?.textContent)).toContain('21:40');
    // One line: the last thing on it is the clock.
    expect(s.line()?.lastElementChild?.textContent).toBe('21:40');
  });

  it('one level down the clock alone, and no trace of the accounts', async () => {
    await start();
    s.go('/film');
    await settle();
    expect(s.tabs()).toHaveLength(0);
    expect(s.accounts()).toBeNull();
    expect(s.line()?.textContent).toBe('21:40');
    s.press('back');
    await settle();
    expect(s.tabs()).toHaveLength(5);
  });

  const SOON: Countdown = { band: 'week', minutesLeft: 23 * 60 + 41 };
  it.each([
    ['one account', null, undefined, 'Living room', false],
    ['one, which ends soon', null, SOON, 'Living room', true],
    ['several, one shown', 'one', undefined, 'Living room', false],
    ['several, together', 'all', undefined, 'All accounts', false],
  ] as const)('the accounts: %s', async (_, view, countdown, words, marked) => {
    await start({
      ...(countdown === undefined ? {} : { active: account('Living room', countdown) }),
      ...(view === null ? {} : { several: { view, expiry: null } }),
    });
    const accounts = s.accounts();
    expect(plain(accounts?.textContent)).toBe(words);
    expect(plain(accounts?.getAttribute('aria-label'))).toContain(words);
    // The mark that an account ends is on the icon; when it ends is in the name.
    expect(accounts?.querySelectorAll('svg')).toHaveLength(marked ? 2 : 1);
    expect(plain(accounts?.getAttribute('aria-label')).includes('23 h 41 min')).toBe(marked);
  });

  it('opens the switcher under the accounts, by keys and by a click; Back closes it on them', async () => {
    await start();
    s.press('up');
    for (let i = 0; i < 5; i += 1) s.press('right');
    expect(s.focused()).toBe('header/account');
    s.press('ok');
    expect(s.switcher.openings.map(({ from }) => from)).toEqual(['chip']);
    expect(s.line()?.getAttribute('aria-hidden')).toBe('true');
    expect(root.style.getPropertyValue('--popover-start')).toBe('0px');
    s.press('back');
    expect(s.focused()).toBe('header/account');
    expect(s.accounts()?.getAttribute('aria-expanded')).toBe('false');
    s.tap(s.accounts());
    expect(s.dialogs()).toHaveLength(1);
  });
});

describe('the wall (05 §3.6, §5.4; J4)', () => {
  const keys = (
    <>
      <Button id="resume" label="Resume" />
      <Button id="more" label="More" />
    </>
  );

  it('says the screen’s words, and changes with them; a screen that says nothing has no title there', async () => {
    const { home } = await start();
    expect(s.element.querySelector('h1')).toBeNull();
    expect(wall()?.dataset).toMatchObject({ top: '678' });
    sync(() =>
      home.set({
        wall: { title: 'The Lighthouse', size: 1, facts: ['2019', '1 h 48'], sentence: 'It ends.' },
      }),
    );
    expect(title()).toBe('The Lighthouse');
    const words = [...(wall()?.querySelectorAll('p') ?? [])].map((p) => p.textContent);
    expect(words).toEqual(expect.arrayContaining(['It ends.', '2019', '1 h 48']));
    sync(() => home.set({ wall: { title: 'Another', size: 1 } }));
    expect(title()).toBe('Another');
    s.go('/live');
    await settle();
    expect(s.element.querySelector('h1')).toBeNull();
    expect(wall()?.dataset).toMatchObject({ top: '134' });
  });

  it('its keys stand between the sections and the screen; Back gives them their focus back', async () => {
    const { home } = await start();
    const onOpen = vi.fn();
    sync(() =>
      home.set({
        wall: { title: 'Example', size: 1, keys, plot: { text: 'A plot', lines: 3, onOpen } },
      }),
    );
    expect(s.focused()).toBe('s/a');
    s.press('up');
    expect(s.focused()).toBe('s/wall/resume');
    s.press('right');
    expect(s.focused()).toBe('s/wall/more');
    s.press('up');
    expect(s.focused()).toBe('s/wall/plot');
    s.press('ok');
    expect(onOpen).toHaveBeenCalledOnce();
    s.press('up');
    expect(s.focused()).toBe('header/tab.home');
    s.press('down');
    expect(s.focused()).toBe('s/wall/more');
    s.go('/film');
    await settle();
    s.press('back');
    await settle();
    expect(s.focused()).toBe('s/wall/more');
    s.press('down');
    expect(s.focused()).toBe('s/a');
  });

  it('reached by the keys it is shown whole: the page goes back to its top; under the mouse it stays', async () => {
    const { home } = await start();
    sync(() => home.set({ wall: { title: 'Example', size: 1, keys } }));
    const scrolled = vi.spyOn(window, 'scrollTo');
    scrolled.mockClear();
    s.press('up');
    expect(scrolled).toHaveBeenLastCalledWith(0, 0);
    scrolled.mockClear();
    s.press('up');
    expect(s.focused()).toBe('header/tab.home');
    expect(scrolled).toHaveBeenLastCalledWith(0, 0);
    scrolled.mockClear();
    s.tap(s.button('More'));
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('is hidden from a reader while a dialog is over it', async () => {
    const { home } = await start();
    sync(() => home.set({ wall: { title: 'Example', size: 1 } }));
    const covered = (): boolean =>
      s.element.querySelector('h1')?.closest('[aria-hidden="true"]') !== null;
    expect(covered()).toBe(false);
    s.tap(s.accounts());
    expect(covered()).toBe(true);
  });
});

describe('Back on the laptop (05 §5.2 rows 8 to 10)', () => {
  it('a section: Home, the focus on its card; Home: "Leave Salon?"', async () => {
    await start();
    s.press('right');
    expect(s.focused()).toBe('s/b');
    s.tap(s.button('Live TV'));
    await settle();
    expect(s.path()).toBe('/live');
    s.press('back');
    await settle();
    expect(s.path()).toBe('/home');
    expect(s.focused()).toBe('s/b');
    s.press('back');
    expect(s.dialogs()[0]?.querySelector('h2')?.textContent).toBe('Leave Salon?');
  });
});

describe('the lamp (05 §2.12)', () => {
  it('burns in the route’s colours from the navigation on, at the level the screen asks', async () => {
    const { film } = await start();
    expect(root.dataset).toMatchObject({ light: 'home', lamp: 'full' });
    s.go('/live');
    expect(root.dataset).toMatchObject({ light: 'live' });
    s.go('/film');
    expect(root.dataset).toMatchObject({ light: 'films', lamp: 'full' });
    await settle();
    sync(() => film.set({ stage: { tableTop: 658, lamp: 'low' } }));
    expect(root.dataset).toMatchObject({ light: 'films', lamp: 'low' });
    expect(wall()?.dataset).toMatchObject({ top: '658' });
  });

  it('the player has no frame at all, until its screen says that nothing plays', async () => {
    const { play } = await start();
    s.go('/play');
    await settle();
    expect(wall()).toBeNull();
    expect(s.line()).toBeNull();
    expect(root.dataset.light).toBeUndefined();
    sync(() =>
      play.set({
        stage: { tableTop: 658, light: 'films', lamp: 'faint' },
        wall: { title: 'It doesn’t start', size: 1 },
      }),
    );
    expect(wall()?.dataset).toMatchObject({ top: '658' });
    expect(title()).toBe('It doesn’t start');
    expect(root.dataset).toMatchObject({ light: 'films', lamp: 'faint' });
  });
});

describe('whose frame it is', () => {
  it('a change of mode keeps the screen; the wall is the laptop’s and the TV’s', async () => {
    const { home } = await start();
    sync(() => home.set({ wall: { title: 'Example', size: 1 } }));
    const main = s.element.querySelector('main');
    const button = s.item('/a');
    for (const mode of ['tv', 'touch', 'desktop'] as const) {
      sync(() => void s.ui.choose(mode).catch(() => undefined));
      await settle();
      expect(s.element.querySelector('main')).toBe(main);
      expect(s.item('/a')).toBe(button);
      expect(wall() === null).toBe(mode === 'touch');
      expect(s.element.querySelectorAll('header')).toHaveLength(1);
    }
    expect(title()).toBe('Example');
  });

  it.each([
    ['tv', false],
    ['touch', false],
    ['desktop', true],
  ] as const)('on %s its chunk is asked for: %s', async (mode: UiMode, asked) => {
    const load = vi.spyOn(chunk, 'loadDesktopStage');
    await start({ mode });
    s.go('/film');
    await settle();
    expect(load.mock.calls.length > 0).toBe(asked);
  });
});
