// The header (UI-07; 05 UX-5, §3.2, §4.4, §5.4, §8.2) in the real shell, focus engine and kit:
// where it shows, the focus map, select on focus, OK and Down, Back, the "coming soon" tabs, the
// account chip opening the account switcher (a stand-in here: US-07's is the accounts feature's,
// tested there), the mouse and touch, the three modes, the Staging badge, the clock and the slide.
// happy-dom; a manual clock; placeholders only.
import type { Countdown } from '@salon/core/app';
import { writable, type Clock, type InputAction, type UiMode } from '@salon/core/ports';
import { createFocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Button } from '../../components/button.tsx';
import { Sheet } from '../../components/overlays.tsx';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { createShell, type Shell, type ShellOptions } from '../create-shell.ts';
import { FocusZone } from '../focus/index.ts';
import { engineFocusKeeper } from '../focus-keeper.ts';
import { defineScreen } from '../screen.ts';
import type {
  AccountSwitcher,
  AppContext,
  FeatureModule,
  HeaderAccountView,
  ScreenModel,
  ScreenProps,
  SwitcherOpening,
} from '../types.ts';
import { createUiMode } from '../ui-mode.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { useHeaderSlide } from './header.tsx';
import styles from './header.module.css';
import { SELECT_DELAY_MS, type HeaderModel } from './header-model.ts';

const sync = (fn: () => void): void => void act(fn);
const tick = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

/**
 * Lets promises settle and Preact render, and waits for a screen whose lazy chunk is still loading
 * (`aria-busy` on the shell's `<main>`), as the features' test supports do. Two ticks were not
 * enough: the coming-soon chunk's first import, started by an earlier test, could still be under
 * way under load (CHORE-FLAKE-8).
 */
const settle = async (): Promise<void> => {
  await tick();
  await vi.waitFor(() => {
    if (document.querySelector('main[aria-busy="true"]') !== null) throw new Error('loading');
  });
  await tick();
};

/** Local 21:40:30, so the clock reads the same in any time zone. */
const START = new Date(2026, 11, 8, 21, 40, 30).getTime();

function manualClock() {
  let now = START;
  let timers: { at: number; fn: () => void }[] = [];
  const clock: Clock & { advance(ms: number): void } = {
    now: () => now,
    monotonic: () => now,
    after(ms, fn) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    advance(ms) {
      const until = now + ms;
      sync(() => {
        for (;;) {
          const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
          if (due === undefined) break;
          timers = timers.filter((t) => t !== due);
          now = due.at;
          due.fn();
        }
        now = until;
      });
    },
  };
  return clock;
}

interface CtxModel extends ScreenModel {
  readonly ctx: AppContext;
}
const modelOf = (ctx: AppContext): CtxModel => ({ ctx, dispose: () => undefined });

const screen = (title: string, ids: readonly string[], next?: string) =>
  defineScreen({
    createModel: modelOf,
    View: ({ model }: ScreenProps<CtxModel>) => (
      <section>
        <h1>{title}</h1>
        <FocusZone id="row" layout="row">
          {ids.map((id) => (
            <Button key={id} id={id} label={id.toUpperCase()} />
          ))}
          {next !== undefined && (
            <Button id="open" label="Open" onPress={() => model.ctx.navigation.navigate(next)} />
          )}
        </FocusZone>
      </section>
    ),
  });

/** A list that tells the header it left its first line (UI-04 `onScrolled`). */
function Scroller() {
  const slide = useHeaderSlide();
  return <Button id="scroll" label="Scroll" onPress={() => slide(true)} />;
}

const features: FeatureModule[] = [
  {
    id: 'test',
    routes: [
      {
        pattern: '/welcome',
        topLevel: true,
        load: () => Promise.resolve(screen('Welcome', ['signin'])),
      },
      {
        pattern: '/home',
        topLevel: true,
        section: 'home',
        load: () => Promise.resolve(screen('Home', ['a', 'b', 'c'], '/detail')),
      },
      {
        pattern: '/live',
        topLevel: true,
        section: 'live',
        load: () =>
          Promise.resolve(
            defineScreen({
              createModel: modelOf,
              View: ({ model }: ScreenProps<CtxModel>) => (
                <section>
                  <h1>Live TV</h1>
                  <FocusZone id="row" layout="row">
                    <Button id="ch1" label="CH1" />
                    <Scroller />
                    <Button
                      id="open"
                      label="Open"
                      onPress={() => model.ctx.navigation.navigate('/live/c/7')}
                    />
                  </FocusZone>
                </section>
              ),
            }),
          ),
      },
      {
        pattern: '/live/c/:catId',
        section: 'live',
        load: () => Promise.resolve(screen('Category', ['x'])),
      },
      { pattern: '/detail', load: () => Promise.resolve(screen('Detail', ['play'])) },
    ],
  },
];

const ACCOUNT: HeaderAccountView = {
  nickname: 'Living room',
  maskedHost: 'http://pro•••:8080',
  status: { state: 'active', expiresAt: START + 312 * 60_000, checkedAt: 0 },
  countdown: { band: 'warning', minutesLeft: 312 },
  checking: false,
};

/**
 * A stand-in account switcher (US-07's is the accounts feature's): a popover under the chip on TV
 * and desktop, a sheet on the phone, one row that closes it. It keeps how it was opened.
 */
function standInSwitcher(): AccountSwitcher & { readonly openings: SwitcherOpening[] } {
  const openings: SwitcherOpening[] = [];
  return {
    openings,
    canSwitch: writable(true),
    open(ctx, opening) {
      openings.push(opening);
      const sheet = ctx.ui.mode.get() === 'touch';
      const row = (close: () => void) => (
        <Button id="switcher.other" label="Other account" onPress={close} />
      );
      ctx.overlays.openDialog({
        labelledBy: 'switcher-title',
        ...(opening.onClose === undefined ? {} : { onClose: opening.onClose }),
        ...(sheet ? {} : { placement: 'top-end' as const }),
        render: (close) =>
          sheet ? (
            <Sheet
              id="switcher"
              titleId="switcher-title"
              title="Accounts"
              onClose={close}
              defaultChild="switcher.other"
            >
              {row(close)}
            </Sheet>
          ) : (
            <FocusZone id="switcher" type="trap" layout="column" defaultChild="switcher.other">
              <h2 id="switcher-title">Accounts</h2>
              {row(close)}
            </FocusZone>
          ),
      });
    },
  };
}

let i18n: I18n;
let shell: Shell | undefined;
let unfollow: (() => void) | undefined;
beforeAll(async () => {
  i18n = await createI18n({ deviceLanguage: 'en-GB' });
});
afterEach(() => {
  unfollow?.();
  unfollow = undefined;
  sync(() => shell?.unmount());
  shell = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

/**
 * A window of this size for the layouts' media queries (happy-dom answers them for 1024 × 768),
 * and a way to turn it (a rotation, the Fold opening): the queries' listeners hear it.
 */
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

/**
 * A click as Chrome makes it: the mousedown, unless prevented, moves the DOM focus to the
 * focusable element under the pointer, or to `<body>` when there is none; then the click.
 */
function mouseClick(target: Element): { readonly prevented: boolean } {
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  sync(() => {
    target.dispatchEvent(down);
    if (!down.defaultPrevented) {
      const focusable = target.closest<HTMLElement>('button, [tabindex]');
      if (focusable !== null) focusable.focus();
      else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  return { prevented: down.defaultPrevented };
}

interface StartOptions {
  readonly mode?: UiMode;
  readonly staging?: boolean;
  readonly countdown?: Countdown;
  /** A shell without an account switcher, as a test's may be. */
  readonly noSwitcher?: boolean;
  readonly overrides?: Partial<ShellOptions>;
}

async function start(options: StartOptions = {}) {
  const element = document.createElement('div');
  document.body.append(element);
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  // The engine follows a DOM focus that moved by itself (a click), as the app wires it (app.ts).
  const follow = (event: FocusEvent): void => {
    if (event.target instanceof Element) engine.followDom(event.target);
  };
  document.addEventListener('focusin', follow);
  unfollow = () => document.removeEventListener('focusin', follow);
  const clock = manualClock();
  const active = writable<HeaderAccountView | null>({
    ...ACCOUNT,
    ...(options.countdown === undefined ? {} : { countdown: options.countdown }),
  });
  const writes: string[] = [];
  const switcher = standInSwitcher();
  const created = createShell({
    env: { staging: options.staging ?? false },
    clock,
    i18n,
    ui: createUiMode({ detected: options.mode ?? 'tv' }),
    features,
    root: '/home',
    header: { account: { active } },
    ...(options.noSwitcher === true ? {} : { switcher }),
    address: { read: () => '', write: (hash) => writes.push(hash) },
    engine,
    focus: engineFocusKeeper(engine, document),
    ...options.overrides,
  });
  shell = created;
  sync(() => created.mount(element));
  await settle();
  const press = (action: InputAction): void =>
    sync(() => void created.handle({ action, phase: 'down', heldMs: 0, at: 0, source: 'keys' }));
  const header = () => element.querySelector('header');
  const tab = (label: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('nav button')].find(
      (button) => button.textContent === label,
    );
  /** The focused node's ID, the screen's scope written `s`. */
  const focused = (): string | undefined => engine.focused.get()?.id.replace(/^s\d+\//, 's/');
  const path = () => created.context.navigation.path.get();
  const heading = () => element.querySelector('main h1')?.textContent;
  const dialog = () => element.querySelector('[role="dialog"]');
  const button = (text: string, within: ParentNode = element) =>
    [...within.querySelectorAll<HTMLButtonElement>('button')].find(
      (found) => found.textContent === text || found.getAttribute('aria-label') === text,
    );
  return {
    shell: created,
    model: created.context.header as HeaderModel,
    element,
    engine,
    clock,
    active,
    switcher,
    writes,
    press,
    header,
    tab,
    focused,
    path,
    heading,
    dialog,
    button,
  };
}

const plain = (text: string | null | undefined): string => (text ?? '').replace(/ /g, ' ');

describe('where the header shows (03 §3.6; 05 §8.2)', () => {
  it('above the screens of a section, with its tab selected; not on a detail page or Welcome', async () => {
    const s = await start();
    expect(s.header()).not.toBeNull();
    expect(s.element.querySelector('nav')?.getAttribute('aria-label')).toBe('Sections');
    expect([...s.element.querySelectorAll('nav button')].map((b) => b.textContent)).toEqual([
      'Home',
      'Live TV',
      'Movies',
      'Series',
      'Settings',
    ]);
    expect(s.tab('Home')?.getAttribute('aria-current')).toBe('page');
    expect(s.tab('Live TV')?.getAttribute('aria-current')).toBeNull();

    sync(() => s.button('Open')?.click());
    await settle();
    expect(s.heading()).toBe('Detail');
    expect(s.header()).toBeNull();
    s.press('back');
    await settle();
    expect(s.header()).not.toBeNull();

    sync(() => s.shell.context.navigation.reset('/welcome'));
    await settle();
    expect(s.heading()).toBe('Welcome');
    expect(s.header()).toBeNull();
  });

  it('a section’s sub-screen keeps it, with the section’s tab selected', async () => {
    const s = await start();
    sync(() => void s.shell.context.navigation.navigate('/live/c/7'));
    await settle();
    expect(s.heading()).toBe('Category');
    expect(s.tab('Live TV')?.getAttribute('aria-current')).toBe('page');
  });
});

describe('the focus map (05 §5.4)', () => {
  it('Up from the screen: the current tab; Up: the chip; Down: the current tab; Down: the screen’s remembered item', async () => {
    const s = await start();
    expect(s.focused()).toBe('s/a');
    s.press('right');
    expect(s.focused()).toBe('s/b');
    s.press('up');
    expect(s.focused()).toBe('header/tab.home');
    s.press('up');
    expect(s.focused()).toBe('header/account');
    s.press('down');
    expect(s.focused()).toBe('header/tab.home');
    s.press('down');
    expect(s.focused()).toBe('s/b');
  });

  it('entering the tabs always lands on the current one', async () => {
    const s = await start();
    s.press('up');
    s.press('right');
    s.press('right');
    expect(s.focused()).toBe('header/tab.movies');
    s.press('up');
    s.press('down');
    expect(s.focused()).toBe('header/tab.home');
  });
});

describe('select on focus (05 UX-5)', () => {
  it('a tab opens its section after 350 ms and keeps the focus; a fast walk opens only the last', async () => {
    const s = await start();
    s.press('up');
    s.press('right');
    s.clock.advance(SELECT_DELAY_MS - 1);
    expect(s.path()).toBe('/home');
    s.clock.advance(1);
    await settle();
    expect(s.path()).toBe('/live');
    expect(s.heading()).toBe('Live TV');
    expect(s.focused()).toBe('header/tab.live');
    expect(s.tab('Live TV')?.getAttribute('aria-current')).toBe('page');

    const before = s.writes.length;
    s.press('right');
    s.clock.advance(100);
    s.press('right');
    s.clock.advance(100);
    s.press('right');
    s.clock.advance(SELECT_DELAY_MS);
    await settle();
    expect(s.writes.slice(before)).toEqual(['#/settings']);
    expect(s.focused()).toBe('header/tab.settings');
  });

  it('Down on a tab not selected yet opens it at once and goes into it', async () => {
    const s = await start();
    s.press('up');
    s.press('right');
    s.press('down');
    await settle();
    expect(s.path()).toBe('/live');
    expect(s.focused()).toBe('s/ch1');
    s.clock.advance(1000);
    expect(s.path()).toBe('/live');
  });

  it('OK opens the section at once and goes into it', async () => {
    const s = await start();
    s.press('up');
    s.press('right');
    s.press('right');
    s.press('ok');
    await settle();
    expect(s.path()).toBe('/movies');
    expect(s.focused()).toBe('s/home');
  });

  it('Back from a section opened on focus: Home with its remembered item, never a tab', async () => {
    const s = await start();
    s.press('right');
    s.press('up');
    s.press('right');
    s.clock.advance(SELECT_DELAY_MS);
    await settle();
    expect(s.path()).toBe('/live');
    s.press('back');
    await settle();
    expect(s.path()).toBe('/home');
    expect(s.focused()).toBe('s/b');
  });

  it('Home selected on focus keeps the tab focused; Down then goes to Home’s remembered item', async () => {
    const s = await start();
    s.press('right');
    s.press('up');
    s.press('right');
    s.press('down');
    await settle();
    expect(s.path()).toBe('/live');
    s.press('up');
    s.press('left');
    s.clock.advance(SELECT_DELAY_MS);
    await settle();
    expect(s.path()).toBe('/home');
    expect(s.focused()).toBe('header/tab.home');
    s.press('down');
    expect(s.focused()).toBe('s/b');
  });
});

describe('a tab no feature has taken (05 §4.15.2)', () => {
  it('says so, and its one action goes Home', async () => {
    const s = await start();
    sync(() => void s.shell.context.navigation.navigate('/series'));
    await settle();
    expect(s.tab('Series')?.getAttribute('aria-current')).toBe('page');
    expect(s.element.querySelector('main')?.textContent).toContain('Series will be here soon.');
    expect(s.focused()).toBe('s/home');
    s.press('ok');
    await settle();
    expect(s.path()).toBe('/home');
  });
});

describe('the account chip and the switcher (05 §4.4; US-07)', () => {
  it('the strip: the clock, the expiry chip within 7 days, the chip with the nickname', async () => {
    const s = await start();
    const strip = plain(s.header()?.textContent);
    expect(strip).toContain('21:40');
    expect(strip).toContain('Expires in 5 h 12 min');
    expect(s.button('Living room')?.getAttribute('aria-haspopup')).toBe('dialog');
    s.clock.advance(30_000);
    expect(plain(s.header()?.textContent)).toContain('21:41');
    sync(() => s.active.set({ ...ACCOUNT, countdown: { band: 'later', minutesLeft: 20_000 } }));
    expect(plain(s.header()?.textContent)).not.toContain('Expires in');
  });

  it('Up, Up, OK opens the switcher from the chip (US-07: the switch is its next OK); Back closes it on the chip', async () => {
    const s = await start();
    s.press('up');
    s.press('up');
    s.press('ok');
    const switcher = s.dialog();
    expect(switcher?.getAttribute('aria-modal')).toBe('true');
    expect(s.switcher.openings.map((opening) => opening.from)).toEqual(['chip']);
    expect(s.focused()).toBe('switcher.other');
    expect(s.header()?.getAttribute('aria-hidden')).toBe('true');
    expect(s.button('Living room')?.getAttribute('aria-expanded')).toBe('true');
    s.press('back');
    expect(s.dialog()).toBeNull();
    expect(s.focused()).toBe('header/account');
    expect(s.button('Living room')?.getAttribute('aria-expanded')).toBe('false');
    // Again: one switcher per press, never two.
    s.press('ok');
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    s.press('ok');
    expect(s.dialog()).toBeNull();
    expect(s.switcher.openings).toHaveLength(2);
  });

  it('a shell without a switcher (a test’s) keeps the chip, which opens nothing', async () => {
    const s = await start({ noSwitcher: true });
    sync(() => s.button('Living room')?.click());
    expect(s.dialog()).toBeNull();
    expect(s.button('Living room')?.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('the mouse and touch', () => {
  it('a click on a tab opens it at once; on the current tab, back to its own screen', async () => {
    const s = await start({ mode: 'desktop' });
    sync(() => s.tab('Live TV')?.click());
    await settle();
    expect(s.path()).toBe('/live');
    expect(s.focused()).toBe('s/ch1');
    sync(() => s.button('Open')?.click());
    await settle();
    expect(s.heading()).toBe('Category');
    sync(() => s.tab('Live TV')?.click());
    await settle();
    expect(s.path()).toBe('/live');
    expect(s.shell.context.navigation.depth.get()).toBe(2);
  });

  it('the desktop’s one line: the tabs, then the chip', async () => {
    const s = await start({ mode: 'desktop' });
    s.press('up');
    expect(s.focused()).toBe('header/tab.home');
    for (let i = 0; i < 4; i += 1) s.press('right');
    expect(s.focused()).toBe('header/tab.settings');
    s.press('right');
    expect(s.focused()).toBe('header/account');
    s.press('down');
    expect(s.focused()).toBe('s/a');
  });

  it('the desktop’s popover: a click on the scrim outside it closes it as Back does, the focus back on the chip', async () => {
    const s = await start({ mode: 'desktop' });
    const chip = s.button('Living room');
    expect(chip).toBeDefined();
    mouseClick(chip as HTMLButtonElement);
    expect(s.focused()).toBe('switcher.other');
    expect(chip?.getAttribute('aria-expanded')).toBe('true');
    const scrim = s.dialog()?.parentElement as HTMLElement;

    // A click inside the popover, or a press that starts in it and ends on the scrim, keeps it.
    mouseClick(s.dialog()?.querySelector('h2') as HTMLElement);
    expect(s.dialog()).not.toBeNull();
    sync(() => {
      s.dialog()?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      scrim.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(s.dialog()).not.toBeNull();

    expect(mouseClick(scrim).prevented).toBe(true);
    expect(s.dialog()).toBeNull();
    expect(s.focused()).toBe('header/account');
    expect(document.activeElement).toBe(chip);
    expect(chip?.getAttribute('aria-expanded')).toBe('false');
    // The keys go on from the chip.
    s.press('down');
    expect(s.focused()).toBe('s/a');
  });

  it('a press on a dialog’s scrim keeps the focus in it; a centred dialog stays open', async () => {
    const s = await start({ mode: 'desktop' });
    s.press('back');
    expect(s.dialog()?.querySelector('h2')?.textContent).toBe('Leave Salon?');
    const stay = s.button('Stay', s.dialog() ?? s.element);
    expect(document.activeElement).toBe(stay);
    expect(mouseClick(s.dialog()?.parentElement as HTMLElement).prevented).toBe(true);
    expect(s.dialog()?.querySelector('h2')?.textContent).toBe('Leave Salon?');
    expect(s.focused()).toBe('shell-leave.stay');
    expect(document.activeElement).toBe(stay);
  });

  it('the phone: the account icon named "Account: …", the switcher in a sheet; no clock', async () => {
    viewport(412, 915);
    const s = await start({ mode: 'touch' });
    const chip = s.button('Account: Living room');
    expect(chip?.textContent).toBe('');
    expect(plain(s.header()?.textContent)).not.toContain('21:40');
    mouseClick(chip as HTMLButtonElement);
    expect(s.button('Close', s.dialog() ?? s.element)).toBeDefined();
    expect(s.switcher.openings.map((opening) => opening.from)).toEqual(['chip']);
    // The sheet's own first focus, never its ✕ above it (UI-06a).
    expect(s.focused()).toBe('switcher.other');
    expect(document.activeElement).toBe(s.button('Other account', s.dialog() ?? s.element));
    // A tap inside keeps it; a tap on the scrim closes it as Back does, the focus on the chip.
    mouseClick(s.dialog()?.querySelector('h2') as HTMLElement);
    expect(s.dialog()).not.toBeNull();
    expect(mouseClick(s.dialog()?.parentElement as HTMLElement).prevented).toBe(true);
    expect(s.dialog()).toBeNull();
    expect(s.focused()).toBe('header/account');
  });
});

describe('the touch layouts (UI-06a; 05 §3.1, §3.5, §8.2)', () => {
  const navLabels = (s: Awaited<ReturnType<typeof start>>): string[] =>
    [...s.element.querySelectorAll('nav button')].map((b) => b.textContent ?? '');
  const has = (s: Awaited<ReturnType<typeof start>>, name: string): boolean =>
    s.header()?.classList.contains(styles[name] ?? 'none') ?? false;

  it('a phone held upright: the strip names the section beside the chips and ⚙; four tabs in a bottom bar', async () => {
    viewport(412, 915);
    const s = await start({ mode: 'touch' });
    expect(has(s, 'touch') && has(s, 'bottomBar')).toBe(true);
    expect(navLabels(s)).toEqual(['Home', 'Live TV', 'Movies', 'Series']);
    // Home shows the wordmark; another section its name.
    expect(s.header()?.querySelector(`.${styles['place'] ?? 'none'}`)).toBeNull();
    sync(() => s.tab('Live TV')?.click());
    await settle();
    expect(s.header()?.querySelector(`.${styles['place'] ?? 'none'}`)?.textContent).toBe('Live TV');
    expect(s.tab('Live TV')?.getAttribute('aria-current')).toBe('page');
    // ⚙ in the strip, named, after the account chip; the keys reach it from the chip.
    const gear = s.button('Settings', s.header()?.querySelector('[data-focus-id]') ?? s.element);
    expect(gear?.closest('nav')).toBeNull();
    expect(gear?.textContent).toBe('');
    s.press('up');
    expect(s.focused()).toBe('header/tab.live');
    s.press('up');
    expect(s.focused()).toBe('header/account');
    s.press('right');
    expect(s.focused()).toBe('header/settings');
  });

  it('⚙ opens Settings as a page of its own: no header, its own ‹ Back (05 §4.12 phone)', async () => {
    viewport(412, 915);
    const s = await start({ mode: 'touch' });
    mouseClick(s.button('Settings') as HTMLButtonElement);
    await settle();
    expect(s.path()).toBe('/settings');
    expect(s.header()).toBeNull();
    s.press('back');
    await settle();
    expect(s.path()).toBe('/home');
    expect(s.header()).not.toBeNull();
  });

  it('a phone on its side: a 64 px rail of icons, each named by its label', async () => {
    viewport(915, 412);
    const s = await start({ mode: 'touch' });
    expect(has(s, 'iconRail')).toBe(true);
    expect(navLabels(s)).toEqual(['Home', 'Live TV', 'Movies', 'Series']);
    const label = s.tab('Live TV')?.querySelector('span:last-child');
    expect(label?.classList.contains(UTILITY_CLASSES.visuallyHidden)).toBe(true);
  });

  it('a tablet, or the Fold opened: an 80 px rail of icons and labels; a rotation moves the tabs', async () => {
    const turn = viewport(840, 900);
    const s = await start({ mode: 'touch' });
    expect(has(s, 'sideRail')).toBe(true);
    const label = s.tab('Live TV')?.querySelector('span:last-child');
    expect(label?.classList.contains(UTILITY_CLASSES.visuallyHidden)).toBe(false);
    turn(412, 915);
    expect(has(s, 'bottomBar')).toBe(true);
    expect(has(s, 'sideRail')).toBe(false);
    turn(915, 412);
    expect(has(s, 'iconRail')).toBe(true);
  });

  it('the desktop under 1,024 px: two lines, the strip over the five tabs, the keys as on TV', async () => {
    const turn = viewport(700, 800);
    const s = await start({ mode: 'desktop' });
    expect(has(s, 'twoLines')).toBe(true);
    expect(navLabels(s)).toEqual(['Home', 'Live TV', 'Movies', 'Series', 'Settings']);
    s.press('up');
    expect(s.focused()).toBe('header/tab.home');
    s.press('up');
    expect(s.focused()).toBe('header/account');
    s.press('down');
    expect(s.focused()).toBe('header/tab.home');
    // Wider again: one line.
    turn(1366, 768);
    expect(has(s, 'oneLine')).toBe(true);
    expect(has(s, 'twoLines')).toBe(false);
  });

  it('a desktop window of a phone’s width (a phone switched to Desktop) keeps two lines with a long nickname: no clock, the chip its icon', async () => {
    // The default nickname is the server's host and the date (US-04 AC1): long on a real server.
    const nickname = 'a-household-provider-with-a-long-name.example 2026-12-11';
    const turn = viewport(412, 915);
    const s = await start({ mode: 'desktop', staging: true });
    sync(() => s.active.set({ ...ACCOUNT, nickname }));
    expect(has(s, 'twoLines')).toBe(true);
    expect(navLabels(s)).toEqual(['Home', 'Live TV', 'Movies', 'Series', 'Settings']);
    // The strip holds the wordmark, Staging, the expiry chip and the account icon, nothing else
    // that could push it onto a second line over the tabs (the shell keeps 7.5 rem for two).
    const strip = s.header()?.querySelector(`.${styles['status'] ?? 'none'}`);
    expect(plain(strip?.textContent)).not.toContain('21:40');
    expect(plain(strip?.textContent)).toContain('Expires in 5 h 12 min');
    const chip = s.button(`Account: ${nickname}`);
    expect(chip?.classList.contains(styles['chipIcon'] ?? 'none')).toBe(true);
    expect(chip?.textContent).toBe('');
    expect(plain(s.header()?.textContent)).not.toContain(nickname);
    // The keys as before, and the chip still opens the switcher, under it as on the desktop.
    s.press('up');
    s.press('up');
    expect(s.focused()).toBe('header/account');
    mouseClick(chip as HTMLButtonElement);
    expect(s.dialog()?.querySelector('h2')?.textContent).toBe('Accounts');
    s.press('back');
    // 600 px and wider: the clock and the nickname again, cut to the strip's room by its CSS.
    turn(600, 800);
    expect(has(s, 'twoLines')).toBe(true);
    expect(plain(s.header()?.textContent)).toContain('21:40');
    const named = s.button(nickname);
    expect(named?.getAttribute('aria-label')).toBeNull();
    const name = named?.querySelector(`.${styles['chipName'] ?? 'none'}`);
    expect(name?.classList.contains(UTILITY_CLASSES.truncate)).toBe(true);
  });

  it('the desktop’s one line gives way to two when its words overflow it (French, a long nickname), and comes back with the room', async () => {
    viewport(1100, 800);
    // The tabs' slots, from the first one's start to the last one's end, against the nav's box
    // (happy-dom lays nothing out; CHORE-UI-8 measures the slots, not the nav's scrollWidth).
    let content = 1200;
    const box = 700;
    const isSlot = (element: Element): boolean =>
      element.parentElement?.parentElement?.tagName === 'NAV';
    const layout = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return isSlot(this) ? new DOMRect(0, 0, content, 40) : new DOMRect();
      });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.tagName === 'NAV' ? box : 0;
      },
    });
    try {
      const s = await start({ mode: 'desktop' });
      expect(has(s, 'twoLines')).toBe(true);
      // Still short of the 500 px more it needed: two lines.
      vi.stubGlobal('innerWidth', 1300);
      sync(() => window.dispatchEvent(new Event('resize')));
      expect(has(s, 'twoLines')).toBe(true);
      // As wide as it needed: one line again, measured again, and it holds.
      content = box;
      vi.stubGlobal('innerWidth', 1600);
      sync(() => window.dispatchEvent(new Event('resize')));
      expect(has(s, 'oneLine')).toBe(true);
    } finally {
      layout.mockRestore();
      Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
    }
  });

  it('TV keeps its two lines whatever the window', async () => {
    viewport(412, 915);
    const s = await start({ mode: 'tv' });
    expect(['oneLine', 'twoLines', 'touch'].some((name) => has(s, name))).toBe(false);
    expect(navLabels(s)).toHaveLength(5);
  });
});

describe('the Staging badge and the slide', () => {
  it('Staging sits beside the wordmark while the header shows, at the top edge otherwise', async () => {
    const s = await start({ staging: true });
    const count = () => (s.element.textContent ?? '').split('Staging').length - 1;
    expect(s.header()?.textContent).toContain('Staging');
    expect(count()).toBe(1);
    sync(() => s.shell.context.navigation.reset('/welcome'));
    await settle();
    expect(s.header()).toBeNull();
    expect(count()).toBe(1);
  });

  it('a list past its first line collapses the header until the focus goes back up to it', async () => {
    const s = await start();
    sync(() => void s.shell.context.navigation.navigate('/live'));
    await settle();
    s.press('right');
    expect(s.focused()).toBe('s/scroll');
    s.press('ok');
    expect(s.model.collapsed.get()).toBe(true);
    s.press('up');
    expect(s.focused()).toBe('header/tab.live');
    expect(s.model.collapsed.get()).toBe(false);
  });
});

describe('French (05 §7.6)', () => {
  it('the tabs and the expiry chip in French', async () => {
    const french = await createI18n({ deviceLanguage: 'fr-FR' });
    const s = await start({ overrides: { i18n: french } });
    expect([...s.element.querySelectorAll('nav button')].map((b) => b.textContent)).toEqual([
      'Accueil',
      'TV en direct',
      'Films',
      'Séries',
      'Réglages',
    ]);
    expect(plain(s.header()?.textContent)).toContain('Expire dans 5 h 12 min');
  });
});
