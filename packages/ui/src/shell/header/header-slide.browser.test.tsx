// The TV header's slide (05 §3.2) over Home, in a real Chromium with the real stylesheets
// (CHORE-SHELL-15). The header takes 176 TV px from what is under it, and a page that got them back once
// had nothing to scroll any more, so the header came back, and so on in every frame. happy-dom lays
// nothing out: this file counts how often the header comes and goes, with each key and while the focus is
// still. Over Live TV, Movies and Series the top line stays (UI-21). Placeholders only: made-up names, no
// provider.
import { writable, type InputAction, type InputEvent } from '@salon/core/ports';
import { createFocusEngine } from '@salon/focus';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { homeFeature } from '../../features/home/index.ts';
import * as home from '../../features/home/test-support.tsx';
import { manualClock } from '../../features/player/test-support.tsx';
import { createI18n } from '../../i18n/create-i18n.ts';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { createShell, type Shell } from '../create-shell.ts';
import { engineFocusKeeper } from '../focus-keeper.ts';
import { settle } from '../test-support.tsx';
import { createUiMode } from '../ui-mode.ts';
import type { HeaderModel } from './header-model.ts';

const { sync } = home;

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  // Every move at once: the slide is a transform, which changes no box, and this file waits less.
  const still = document.createElement('style');
  still.textContent = ':root[data-ui] { --motion-base: 0ms; }';
  document.head.append(still);
});

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  document.documentElement.removeAttribute('data-ui');
});

const frames = async (count: number): Promise<void> => {
  for (let i = 0; i < count; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
};
/** The header's slide, the list's new measure in the next frame, and one to spare. */
const SLIDE = 4;
/** With the focus still: the loop made a change in every frame. */
const STILL = 4;

interface Watched {
  press(action: InputAction, phase?: InputEvent['phase']): void;
  /** How often the header left or came back since the last call. */
  slides(): number;
  /** The header is out of view, on the page as in its model. */
  away(): boolean;
}

async function watch(shell: Shell): Promise<Watched> {
  const { collapsed } = shell.context.header as HeaderModel;
  let seen = 0;
  stops.push(collapsed.subscribe(() => void (seen += 1)));
  await frames(SLIDE);
  seen = 0;
  return {
    press: (action, phase = 'down') =>
      sync(() => void shell.handle({ action, phase, heldMs: 0, at: 0, source: 'keys' })),
    slides() {
      const count = seen;
      seen = 0;
      return count;
    },
    away() {
      const header = document.querySelector('header');
      const away = header !== null && header.getBoundingClientRect().top < -1;
      expect(away).toBe(collapsed.get());
      return away;
    },
  };
}

/**
 * One key at a time: the header leaves or comes back with a key once at most, and never while the
 * focus is still. Returns whether it was away after each key.
 */
async function walk(at: Watched, keys: readonly InputAction[]): Promise<boolean[]> {
  const away: boolean[] = [];
  for (const key of keys) {
    at.press(key);
    await frames(SLIDE);
    expect(at.slides()).toBeLessThanOrEqual(1);
    await frames(STILL);
    expect(at.slides()).toBe(0);
    away.push(at.away());
  }
  return away;
}

const DOWN: InputAction = 'down';
const UP: InputAction = 'up';

async function tv(width: number, height: number): Promise<void> {
  await page.viewport(width, height);
  document.documentElement.setAttribute('data-ui', 'tv');
}

/** Home with its rows of cards, the focus on the first; its own harness stands in for the layout. */
async function rows() {
  const many = (kind: 'live' | 'movie' | 'series') =>
    Array.from({ length: 12 }, (_, i) => home.favourite(kind, String(i + 1)));
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const shell = createShell({
    env: { staging: false },
    clock: manualClock(),
    i18n: await createI18n({ deviceLanguage: 'en-GB' }),
    ui: createUiMode({ detected: 'tv' }),
    features: [
      homeFeature({
        account: writable(home.ACCOUNT),
        player: home.fakePlayer(),
        details: home.fakeDetails(),
      }),
    ],
    root: '/home',
    header: { account: { active: writable(null) } },
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
    services: {
      catalogue: home.fakeCatalogue().service,
      library: home.fakeLibrary({
        continueWatching: [home.inProgress('movie', '50')],
        live: many('live'),
        movie: many('movie'),
        series: many('series'),
      }).service,
    },
  });
  const host = document.createElement('div');
  document.body.append(host);
  stops.push(() => {
    sync(() => shell.unmount());
    host.remove();
  });
  sync(() => shell.mount(host));
  await settle();
  const at = await watch(shell);
  expect(engine.focused.get()?.id).toContain('/row.continue');
  expect(at.away()).toBe(false);
  return at;
}

for (const [width, height] of [
  [1920, 1080],
  [1280, 720],
] as const) {
  describe(`the header at ${String(width)} × ${String(height)}: gone with the first line, back with it (05 §3.2)`, () => {
    it('Home, row by row', async () => {
      await tv(width, height);
      const at = await rows();
      expect(await walk(at, [DOWN, DOWN, DOWN, DOWN])).toEqual([true, true, true, true]);
      expect(await walk(at, [UP, UP, UP, UP])).toEqual([true, true, true, false]);
    });
  });
}
