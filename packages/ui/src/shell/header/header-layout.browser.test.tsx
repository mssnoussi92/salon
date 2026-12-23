// The desktop header's lines in a real Chromium with the real stylesheets (UI-06a review): the
// shell keeps 7.5 rem for the narrow window's two lines, so the strip must never wrap onto a third
// over the screen, as it did under about 450 px with the default nickname (a phone switched to
// Desktop: a tap meant for the screen's first button landed on a header tab). happy-dom lays
// nothing out, so header.test.tsx checks the strip's contents and this file its boxes.
// Placeholders only: a nickname on `.example`, no provider.
import type { Countdown } from '@salon/core/app';
import { writable, type Clock, type UiMode } from '@salon/core/ports';
import { createFocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { Button } from '../../components/button.tsx';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { createShell, type Shell } from '../create-shell.ts';
import { FocusZone } from '../focus/index.ts';
import { engineFocusKeeper } from '../focus-keeper.ts';
import { defineScreen } from '../screen.ts';
import type { FeatureModule, HeaderAccountView, ScreenModel } from '../types.ts';
import { bindUiModeRoot, createUiMode } from '../ui-mode.ts';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import styles from './header.module.css';

/** The default nickname is the server's host and the date (US-04 AC1): long on a real server. */
const NICKNAME = 'a-household-provider-with-a-long-name.example 2026-12-11';
const NOW = new Date(2026, 11, 11, 21, 40, 30).getTime();
const WARNING: Countdown = { band: 'warning', minutesLeft: 312 };
/** "23 h 41 min": the longest the expiry chip says. */
const LONGEST: Countdown = { band: 'week', minutesLeft: 23 * 60 + 41 };
/** An account's last minute: "less than a minute", and "< 1 min" where the strip is a phone's. */
const LAST: Countdown = { band: 'danger', minutesLeft: 0 };

const sync = (fn: () => void): void => void act(fn);

const clock: Clock = {
  now: () => NOW,
  monotonic: () => NOW,
  after: () => () => undefined,
};

const model = (): ScreenModel => ({ dispose: () => undefined });

/** A browse screen's first line: the button a tap under the header must reach. */
const features: FeatureModule[] = [
  {
    id: 'layout',
    routes: [
      {
        pattern: '/home',
        topLevel: true,
        section: 'movies',
        load: () =>
          Promise.resolve(
            defineScreen({
              createModel: model,
              View: () => (
                <section>
                  <FocusZone id="row" layout="row">
                    <Button id="category" label="Category" />
                  </FocusZone>
                </section>
              ),
            }),
          ),
      },
      {
        // A film's page: no header, ‹ Back at the top start (05 §4.8).
        pattern: '/page',
        load: () =>
          Promise.resolve(
            defineScreen({
              createModel: model,
              View: () => (
                <section>
                  <FocusZone id="top" layout="row">
                    <Button id="back" label="Back" icon="back" />
                  </FocusZone>
                </section>
              ),
            }),
          ),
      },
    ],
  },
];

let i18n: I18n;
let french: I18n;
let shell: Shell | undefined;
let unbind: (() => void) | undefined;
beforeAll(async () => {
  i18n = await createI18n({ deviceLanguage: 'en-GB' });
  french = await createI18n({ deviceLanguage: 'fr-FR' });
  // The global stylesheet (`@salon/ui/styles.css`, its four parts in its order), ahead of the
  // CSS Modules as the composition root has it; Vite injects the modules themselves.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  sync(() => shell?.unmount());
  shell = undefined;
  unbind?.();
  unbind = undefined;
  document.body.replaceChildren();
});

const frames = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
};

async function start(
  staging: boolean,
  countdown: Countdown,
  mode: UiMode = 'desktop',
  root = '/home',
  /** Two or more saved accounts: the view the chip names (US-69). */
  several: 'all' | 'one' | null = null,
  words: I18n = i18n,
): Promise<HTMLElement> {
  const element = document.createElement('div');
  document.body.append(element);
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const ui = createUiMode({ detected: mode });
  unbind = bindUiModeRoot(ui.state, document.documentElement);
  const account: HeaderAccountView = {
    nickname: NICKNAME,
    maskedHost: 'http://a-h•••:8080',
    status: { state: 'active', expiresAt: NOW + 312 * 60_000, checkedAt: 0 },
    countdown,
    checking: false,
  };
  const created = createShell({
    env: { staging },
    clock,
    i18n: words,
    ui,
    features,
    root,
    header: {
      account: {
        active: writable(account),
        ...(several === null
          ? {}
          : {
              several: writable({
                view: several,
                expiry: several === 'all' ? { nickname: NICKNAME, countdown } : null,
              }),
            }),
      },
    },
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
  });
  shell = created;
  sync(() => created.mount(element));
  await frames();
  return element;
}

interface Boxes {
  readonly header: DOMRect;
  readonly brand: DOMRect;
  readonly staging: DOMRect;
  readonly status: DOMRect;
  readonly nav: DOMRect;
  readonly chip: DOMRect;
  readonly category: DOMRect;
  /** What a tap at the top edge of the screen's first button hits. */
  readonly hit: Element | null;
}

function boxes(element: HTMLElement): Boxes {
  const box = (selector: string): DOMRect => {
    const found = element.querySelector(selector);
    if (found === null) throw new Error(`no ${selector}`);
    return found.getBoundingClientRect();
  };
  const category = box('main button');
  return {
    header: box('header'),
    brand: box(`header .${styles['brand'] ?? 'none'}`),
    staging: box(`header .${styles['staging'] ?? 'none'}`),
    status: box(`header .${styles['status'] ?? 'none'}`),
    nav: box('header nav'),
    chip: box('header [aria-haspopup="dialog"]'),
    category,
    hit: document.elementFromPoint(category.left + category.width / 2, category.top + 1),
  };
}

/** The strip on one line and the header within its room at `width` (see the file's comment). */
async function expectStripHolds(
  width: number,
  several: 'all' | 'one' | null = null,
): Promise<void> {
  await page.viewport(width, 800);
  const element = await start(true, WARNING, 'desktop', '/home', several);
  const at = boxes(element);
  // The strip is one line: the chips beside the wordmark, the tabs right under them.
  expect(Math.round(at.status.top)).toBe(Math.round(at.brand.top));
  expect(at.nav.top).toBeGreaterThanOrEqual(at.status.bottom - 1);
  expect(at.chip.bottom).toBeLessThanOrEqual(at.nav.top + 1);
  // Two lines of 56 px and the edge: within the 7.5 rem (120 px) the shell keeps for them.
  expect(at.header.height).toBeLessThanOrEqual(120);
  // The screen starts below the header, and a tap there reaches it, not a tab.
  expect(at.category.top).toBeGreaterThanOrEqual(at.header.bottom);
  expect(element.querySelector('main')?.contains(at.hit)).toBe(true);
  // The account chip stays whole and inside the window.
  expect(at.chip.right).toBeLessThanOrEqual(width);
  expect(at.chip.left).toBeGreaterThanOrEqual(at.brand.left);
  // The Staging badge shows whole beside the wordmark, or not at all: never cut in half.
  const shown = at.staging.right <= at.brand.right + 0.5 && at.staging.bottom <= at.brand.bottom;
  expect(shown || at.staging.top >= at.brand.bottom).toBe(true);
}

describe('the narrow desktop header keeps two lines (UI-06a)', () => {
  // From the widest window that gets two lines to the narrowest phone, with Staging and the
  // expiry chip, the longest the strip gets.
  for (const width of [1023, 800, 700, 600, 599, 460, 440, 412, 360, 320]) {
    it(`${width} px: the strip on one line, the tabs under it, the screen below both`, async () => {
      await expectStripHolds(width);
    });
  }

  // Two or more saved accounts (US-69): under 600 px the chip has words too.
  for (const width of [1023, 600, 599, 412, 360, 320]) {
    it(`${width} px with several accounts: the same, whichever view the chip names`, async () => {
      await expectStripHolds(width, 'all');
      sync(() => shell?.unmount());
      document.body.replaceChildren();
      await expectStripHolds(width, 'one');
    });
  }

  // The system font differs by device (CI's Linux font is wider than a phone's): the same with
  // every letter of the header 15 % of an em further apart.
  for (const width of [600, 412, 360, 320]) {
    it(`${width} px in a wide font: the same`, async () => {
      const wide = document.createElement('style');
      wide.textContent = 'header { letter-spacing: 0.15em; }';
      document.head.append(wide);
      try {
        await expectStripHolds(width);
      } finally {
        wide.remove();
      }
    });
  }

  it('600 px and wider: the nickname cut to the room left; under 600, the account icon', async () => {
    await page.viewport(700, 800);
    let element = await start(false, { band: 'later', minutesLeft: 20_000 });
    const name = element.querySelector<HTMLElement>(`.${styles['chipName'] ?? 'none'}`);
    expect(name?.textContent).toBe(NICKNAME);
    expect((name?.scrollWidth ?? 0) > (name?.clientWidth ?? 0)).toBe(true);
    sync(() => shell?.unmount());
    document.body.replaceChildren();
    await page.viewport(412, 800);
    element = await start(false, { band: 'later', minutesLeft: 20_000 });
    const chip = element.querySelector('header [aria-haspopup="dialog"]');
    expect(chip?.getAttribute('aria-label')).toBe(`Account: ${NICKNAME}`);
    expect(Math.round(chip?.getBoundingClientRect().width ?? 0)).toBe(40);
  });
});

describe('the phone’s strip with several accounts (US-69; 05 §4.4, §4.5)', () => {
  const inside = (outer: DOMRect, inner: DOMRect): boolean =>
    inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5;

  /** The view's words cut to an ellipsis: a long nickname may be, "All" and "Tous" never. */
  const cut = (element: HTMLElement): boolean => {
    const name = element.querySelector(`header .${styles['chipName'] ?? 'none'}`);
    if (name === null) throw new Error('no view on the chip');
    return name.scrollWidth > name.clientWidth;
  };

  const LANGUAGES = [
    ['English', 'All', 'Settings', () => i18n],
    ['French', 'Tous', 'Réglages', () => french],
  ] as const;

  /** Liberation Sans is as wide as Arial, and about as wide as a phone's Roboto. */
  const inPhoneFont = (): void =>
    document.documentElement.style.setProperty(
      '--font-family-base',
      "'Roboto', 'Liberation Sans', 'Arial', sans-serif",
    );
  afterEach(() => document.documentElement.style.removeProperty('--font-family-base'));

  for (const [language, all, settingsLabel, i18nOf] of LANGUAGES) {
    for (const width of [412, 375, 360, 344, 320]) {
      it(`${width} px in ${language}, with Staging and the expiry chip: one line, nothing over another`, async () => {
        // From 360 px in this machine's font (CI's is wider than a phone's); a folded phone's
        // 344 px hold "Tous" beside "23 h 41 min" in a phone's.
        if (width < 360) inPhoneFont();
        await page.viewport(width, 800);
        for (const countdown of [WARNING, LONGEST, LAST]) {
          for (const view of ['all', 'one'] as const) {
            const element = await start(true, countdown, 'touch', '/home', view, i18nOf());
            const box = (selector: string): DOMRect => {
              const found = element.querySelector(selector);
              if (found === null) throw new Error(`no ${selector}`);
              return found.getBoundingClientRect();
            };
            const chip = box('header [aria-haspopup="dialog"]');
            const name = box(`header .${styles['chipName'] ?? 'none'}`);
            const brand = box(`header .${styles['brand'] ?? 'none'}`);
            const place = box(`header .${styles['brand'] ?? 'none'} > :first-child`);
            const expiry = box(`header .${styles['expiry'] ?? 'none'}`);
            const settings = box(`header [aria-label="${settingsLabel}"]`);
            expect(box('header').height).toBe(56);
            expect(settings.right).toBeLessThanOrEqual(width - 16 + 0.5);
            expect(chip.right).toBeLessThanOrEqual(settings.left);
            expect(expiry.right).toBeLessThanOrEqual(chip.left);
            expect(brand.right).toBeLessThanOrEqual(expiry.left + 0.5);
            // The section's name and the view's words within their boxes, a target of 44 px at least.
            expect(inside(brand, place)).toBe(true);
            expect(inside(chip, name)).toBe(true);
            expect(chip.width).toBeGreaterThanOrEqual(44);
            // The view's word is whole on every phone; 320 px is narrower than any.
            const words = view === 'all' ? all : NICKNAME;
            expect(element.querySelector('[aria-haspopup="dialog"]')?.textContent).toBe(words);
            expect(cut(element) && view === 'all' && width >= 344).toBe(false);
            sync(() => shell?.unmount());
            document.body.replaceChildren();
          }
        }
      });
    }

    // The same phone switched to Desktop: no ⚙ in its strip, but wider margins.
    it(`a narrow desktop window in ${language}: "${all}" whole from 360 px`, async () => {
      inPhoneFont();
      for (const width of [412, 375, 360]) {
        await page.viewport(width, 800);
        for (const countdown of [WARNING, LONGEST, LAST]) {
          const element = await start(true, countdown, 'desktop', '/home', 'all', i18nOf());
          expect(element.querySelector('[aria-haspopup="dialog"]')?.textContent).toBe(all);
          expect(cut(element)).toBe(false);
          sync(() => shell?.unmount());
          document.body.replaceChildren();
        }
      }
    });
  }
});

describe('the wide desktop header keeps one line (CHORE-UI-8)', () => {
  const header = (element: HTMLElement): HTMLElement => {
    const found = element.querySelector('header');
    if (found === null) throw new Error('no header');
    return found;
  };

  afterEach(() => document.documentElement.removeAttribute('data-input'));

  it('1366 px with the keyboard in use: one line, though the focus ring reaches past Settings', async () => {
    // The keyboard draws every control's ring, unseen until focused, 6 px around it
    // (focus-ring.css): at Settings, the nav's last tab, it runs past the nav. Counting it took
    // the header to two lines at the first key press that changed the section, for good.
    document.documentElement.setAttribute('data-input', 'keys');
    await page.viewport(1366, 768);
    const element = await start(false, { band: 'later', minutesLeft: 20_000 });
    const nav = header(element).querySelector('nav');
    expect(header(element).classList.contains(styles['oneLine'] ?? 'none')).toBe(true);
    expect((nav?.scrollWidth ?? 0) > (nav?.clientWidth ?? 0)).toBe(true);
    // The account chip keeps to the page's margin.
    const chip = element.querySelector('header [aria-haspopup="dialog"]');
    expect(chip?.getBoundingClientRect().right).toBeLessThanOrEqual(1366 - 48 + 0.5);
  });

  it('a line too narrow for its tabs still takes two (the expiry chip, Staging, a long nickname)', async () => {
    document.documentElement.setAttribute('data-input', 'keys');
    await page.viewport(1100, 768);
    const element = await start(true, WARNING);
    await frames();
    expect(header(element).classList.contains(styles['twoLines'] ?? 'none')).toBe(true);
  });
});

/**
 * 05 §2.4's least type for a badge, the label tokens': 13 px semibold on the phone and the desktop,
 * nothing under 20 TV px on TV (1 TV px is 1 px at 1920 px wide), in sentence case.
 */
function expectBadgeType(badge: Element, mode: UiMode): void {
  const style = getComputedStyle(badge);
  expect(Number.parseFloat(style.fontSize)).toBeGreaterThanOrEqual(mode === 'tv' ? 20 : 13);
  expect(Number(style.fontWeight)).toBeGreaterThanOrEqual(600);
  expect(style.textTransform).toBe('none');
}

const MODES = [
  ['touch', 412, 915],
  ['desktop', 1366, 768],
  ['tv', 1920, 1080],
] as const;

describe('the Staging badge on a screen without the header (CHORE-UI-8)', () => {
  async function badgeOn(mode: UiMode, width: number, height: number) {
    await page.viewport(width, height);
    const element = await start(true, WARNING, mode, '/page');
    expect(element.querySelector('header')).toBeNull();
    const badge = [...element.querySelectorAll('p')].find((p) => p.textContent === 'Staging');
    if (badge === undefined) throw new Error('no badge');
    expectBadgeType(badge, mode);
    expect(getComputedStyle(badge.parentElement ?? badge).pointerEvents).toBe('none');
    return { box: badge.getBoundingClientRect(), back: element.querySelector('main button') };
  }

  // A small tab at the top, in the middle: inside the band above every screen's first control
  // (16 px on the desktop, the TV's 54 px safe area), never over ‹ Back. On the desktop it hangs
  // from the edge; on TV it sits 16 TV px down, out of the strip a TV that crops its edges would
  // hide.
  for (const [mode, width, height] of MODES) {
    if (mode === 'touch') continue;
    const [top, band] = mode === 'tv' ? [16, 54] : [0, 16];
    it(`${mode} ${String(width)} px: a badge's type, centred, above ‹ Back, and clicks go through it`, async () => {
      const { box, back } = await badgeOn(mode, width, height);
      expect(box.top).toBe(top);
      expect(box.bottom).toBeLessThanOrEqual(band);
      expect(Math.abs((box.left + box.right) / 2 - width / 2)).toBeLessThanOrEqual(1);
      const button = back?.getBoundingClientRect();
      expect(button === undefined || button.top >= box.bottom || button.right <= box.left).toBe(
        true,
      );
    });
  }

  // The phone and the tablet (CHORE-PLAYER-15): their titles and buttons start in that band, or
  // scroll through it. The tab is turned and stands on the end edge, in the page's 16 px margin,
  // under a top bar's 48 px buttons and their 16 px.
  for (const [width, height] of [
    [344, 882],
    [412, 915],
    [884, 1104],
    [882, 344],
  ] as const) {
    it(`touch ${String(width)} px: a badge's type, turned in the end margin, under the top bar`, async () => {
      const { box } = await badgeOn('touch', width, height);
      expect(box.right).toBe(width);
      expect(box.left).toBeGreaterThanOrEqual(width - 16);
      expect(box.top).toBeGreaterThanOrEqual(64);
      expect(box.bottom).toBeLessThanOrEqual(height);
      expect(box.height).toBeGreaterThan(box.width);
    });
  }
});

describe('the Staging badge in the header (CHORE-UI-8)', () => {
  for (const [mode, width, height] of MODES) {
    it(`${mode} ${String(width)} px: a badge's type beside the wordmark`, async () => {
      await page.viewport(width, height);
      const element = await start(true, WARNING, mode);
      const badge = element.querySelector(`header .${styles['staging'] ?? 'none'}`);
      if (badge === null) throw new Error('no badge');
      expect(badge.textContent).toBe('Staging');
      expectBadgeType(badge, mode);
    });
  }
});
