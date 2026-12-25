// The Staging badge in a real Chromium with the real stylesheets (CHORE-UI-8): in the TV's header
// while it shows, a tag at the top edge everywhere else. Placeholders only: a nickname on `.example`,
// no provider.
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
import { settle } from '../test-support.tsx';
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

const sync = (fn: () => void): void => void act(fn);

const clock: Clock = {
  now: () => NOW,
  monotonic: () => NOW,
  after: () => () => undefined,
};

const model = (): ScreenModel => ({ dispose: () => undefined });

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
        // A film's page: no sections, ‹ Back at the top start (05 §4.8).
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
let shell: Shell | undefined;
let unbind: (() => void) | undefined;
beforeAll(async () => {
  i18n = await createI18n({ deviceLanguage: 'en-GB' });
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

async function start(mode: UiMode, root = '/home'): Promise<HTMLElement> {
  const element = document.createElement('div');
  document.body.append(element);
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const ui = createUiMode({ detected: mode });
  unbind = bindUiModeRoot(ui.state, document.documentElement);
  const account: HeaderAccountView = {
    nickname: NICKNAME,
    maskedHost: 'http://a-h•••:8080',
    status: { state: 'active', expiresAt: NOW + 312 * 60_000, checkedAt: 0 },
    countdown: WARNING,
    checking: false,
  };
  const created = createShell({
    env: { staging: true },
    clock,
    i18n,
    ui,
    features,
    root,
    header: { account: { active: writable(account) } },
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
  });
  shell = created;
  sync(() => created.mount(element));
  await frames();
  return element;
}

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
  ['desktop', 1366, 768],
  ['tv', 1920, 1080],
] as const;

describe('the Staging badge one level down (CHORE-UI-8)', () => {
  async function badgeOn(mode: UiMode, width: number, height: number) {
    await page.viewport(width, height);
    const element = await start(mode, '/page');
    const badge = [...element.querySelectorAll('p')].find((p) => p.textContent === 'Staging');
    if (badge === undefined) throw new Error('no badge');
    expectBadgeType(badge, mode);
    expect(getComputedStyle(badge.parentElement ?? badge).pointerEvents).toBe('none');
    return { box: badge.getBoundingClientRect(), back: element.querySelector('main button') };
  }

  // A small tab at the top, in the middle: inside the band above every screen's first control
  // (16 px on the laptop, whose line's keys start at 22, the TV's 54 px safe area), never over ‹ Back. On the desktop it hangs
  // from the edge; on TV it sits 16 TV px down, out of the strip a TV that crops its edges would
  // hide.
  for (const [mode, width, height] of MODES) {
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

describe('the Staging badge in a section', () => {
  it('TV: a badge’s type beside the wordmark', async () => {
    await page.viewport(1920, 1080);
    const element = await start('tv');
    const badge = element.querySelector(`header .${styles['staging'] ?? 'none'}`);
    if (badge === null) throw new Error('no badge');
    expect(badge.textContent).toBe('Staging');
    expectBadgeType(badge, 'tv');
  });

  it('the laptop: the same tag as elsewhere, over the line’s keys', async () => {
    await page.viewport(1366, 768);
    const element = await start('desktop');
    await settle();
    expect(element.querySelector('header')?.textContent).not.toContain('Staging');
    const badge = [...element.querySelectorAll('p')].find((p) => p.textContent === 'Staging');
    const keys = [...element.querySelectorAll('header button')].map(
      (key) => key.getBoundingClientRect().top,
    );
    expect(keys).toHaveLength(6);
    expect(badge?.getBoundingClientRect().bottom).toBeLessThanOrEqual(Math.min(...keys));
  });
});
