// Settings and About in a real Chromium with the real stylesheets (UI-19; 05 §4.12): the two panes under the
// wall (TV, laptop), a pane on each page of the Fold, one page at a time on the phone, in both languages and
// 35 % longer; and the focused row stays on screen in a window shorter than the page (05 §3.2: a TV
// browser's toolbar, a laptop window; §5.3 rule 4): on TV the document never scrolls and the page moves up
// by one transform; with keys on the desktop the window scrolls.
// happy-dom lays nothing out, so settings.test.tsx and licences.test.tsx check the contents and
// this file the boxes. Made-up packages and pages only.
import { writable, type UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page as browser } from 'vitest/browser';
import { onScreen, placeOn, swipe, wheelOver } from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import {
  fakeAdult,
  fakeAutoplay,
  fakeStart,
  fakeData,
  fakeLiveTogether,
  fakeOtherSources,
  LICENCES_BODY,
  startSettings,
  stopSettings,
  stubPage,
  sync,
  VERSION_BODY,
  type SettingsHarness,
} from './test-support.tsx';

beforeAll(() => {
  // The global stylesheet (`@salon/ui/styles.css`, its four parts in its order), ahead of the CSS
  // Modules as the composition root has it; Vite injects the modules themselves.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopSettings();
  window.scrollTo(0, 0);
});

const HINT = {
  'en-GB': 'The open-source packages inside Salon, and their licences.',
  'fr-FR': 'Les paquets open source utilisés par Salon, et leurs licences.',
} as const;

type Locale = keyof typeof HINT;
/** `pseudo`: English, every message 35 % longer (US-61 AC1). */
type Words = Locale | 'pseudo';

/**
 * Every section the app shows (05 §4.12's seven), so the section list is as long as the app's, and
 * About as tall as it gets: a test build's, with its badge (`pnpm build:test`, `--test-build`).
 */
async function start(mode: UiMode, words: Words, width: number, height: number, open?: string) {
  await browser.viewport(width, height);
  const s = await startSettings({
    uiMode: mode,
    ...(words === 'pseudo' ? { pseudo: true } : { locale: words }),
    version: () => Promise.resolve<unknown>({ ...VERSION_BODY, mode: 'test' }),
    licences: vi.fn(() => Promise.resolve<unknown>(LICENCES_BODY)),
    pages: {
      tracks: stubPage('Audio and subtitles'),
      languages: stubPage('Content languages'),
      diagnostics: stubPage('Diagnostics'),
    },
    adult: fakeAdult(),
    // When a stream fails (US-66): two saved accounts, so Playback has its group.
    otherSources: fakeOtherSources(),
    liveTogether: fakeLiveTogether(),
    start: fakeStart(),
    autoplay: fakeAutoplay(),
    data: fakeData(),
    // The header, fixed over the screen's top (no account chip: it changes nothing in its height).
    header: { account: { active: writable(null) } },
    ...(open === undefined ? {} : { open }),
  });
  await atRest();
  return s;
}

/** Presses `action` until the focus is on `id`, at most `limit` times. */
async function pressTo(s: SettingsHarness, action: 'down' | 'up', id: string, limit = 12) {
  for (let i = 0; i < limit && s.focused() !== id; i += 1) s.press(action);
  await atRest();
  expect(s.focused()).toBe(id);
}

function focusedBox(): DOMRect {
  const element = document.activeElement;
  if (element === null || element === document.body) throw new Error('nothing focused');
  return element.getBoundingClientRect();
}

function hintBox(locale: Locale): DOMRect {
  const hint = [...document.querySelectorAll('main p')].find((p) => p.textContent === HINT[locale]);
  if (hint === undefined) throw new Error('no licences hint');
  return hint.getBoundingClientRect();
}

/** What the header covers at the top: its fixed box (TV, desktop); slid away on TV, nothing. */
function headerBottom(): number {
  return document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
}

/**
 * The box shows whole: under the header, above the window's bottom, and on TV inside the bottom
 * safe area (05 §3.2: 54 TV px; 1 TV px is the window's width ÷ 1,920).
 */
function expectShown(box: DOMRect, mode: UiMode): void {
  const safe = mode === 'tv' ? (54 * window.innerWidth) / 1920 : 0;
  expect(box.top).toBeGreaterThanOrEqual(headerBottom() - 0.5);
  expect(box.bottom).toBeLessThanOrEqual(window.innerHeight - safe + 0.5);
}

/** The first of the sections shows: the page is back at its top. */
function expectTopShown(mode: UiMode): void {
  expectShown(boxOf('section.accounts'), mode);
}

function boxOf(id: string): DOMRect {
  const element = document.querySelector(`[data-focus-id$="/${id}"]`);
  if (element === null) throw new Error(`no ${id}`);
  return element.getBoundingClientRect();
}

/** The page's own shift (TV), none off TV: the screen's elements' transforms. */
const pageShift = (): string =>
  [...document.querySelectorAll<HTMLElement>('main *')].map((e) => e.style.transform).join('');

describe('TV: About’s Open-source licences row in Settings’ pane stays on screen', () => {
  for (const [locale, width, height] of [
    ['fr-FR', 1920, 960],
    ['en-GB', 1366, 650],
    ['fr-FR', 1366, 650],
    ['en-GB', 1920, 1080],
  ] as const) {
    it(`${locale} ${String(width)}×${String(height)}: the row shows, after Right and after Back from its page`, async () => {
      const s = await start('tv', locale, width, height);
      await pressTo(s, 'down', 'section.about');
      expectShown(focusedBox(), 'tv');
      s.press('right');
      await atRest();
      expect(s.focused()).toBe('about.licences');
      expectShown(focusedBox(), 'tv');
      // Back to the section list: the selected section shows, and so does the page's title.
      s.press('back');
      await atRest();
      expect(s.focused()).toBe('section.about');
      expectShown(focusedBox(), 'tv');
      expectTopShown('tv');
      // Into the licences page and Back: the row has the focus again, on screen.
      s.press('right');
      s.press('ok');
      await atRest();
      expect(s.focused()).toBe('licence.0');
      s.press('back');
      await atRest();
      expect(s.focused()).toBe('about.licences');
      expectShown(focusedBox(), 'tv');
    });
  }

  for (const section of ['accounts', 'playback', 'content', 'display', 'data', 'diagnostics']) {
    it(`fr-FR 1366×650, ${section}: every row of its pane shows, the page back at its top on the list`, async () => {
      const s = await start('tv', 'fr-FR', 1366, 650);
      await pressTo(s, 'down', `section.${section}`);
      s.press('right');
      await atRest();
      // Down through the pane's rows, each on screen; then back to the list.
      let last = s.focused();
      for (let i = 0; i < 6; i += 1) {
        expectShown(focusedBox(), 'tv');
        s.press('down');
        await atRest();
        if (s.focused() === last) break;
        last = s.focused();
      }
      s.press('back');
      await atRest();
      expect(s.focused()).toBe(`section.${section}`);
      expectShown(focusedBox(), 'tv');
      expectTopShown('tv');
    });
  }

  it('the top line stays where it is, for the rows and for the list (05 §3.2)', async () => {
    const s = await start('tv', 'fr-FR', 1366, 520);
    await pressTo(s, 'down', 'section.about');
    const line = headerBottom();
    expect(line).toBeGreaterThan(0);
    // The last section is under the window's bottom: the page has moved for it.
    expect(pageShift()).not.toBe('');
    s.press('right');
    await atRest();
    expect(headerBottom()).toBe(line);
    s.press('back');
    await pressTo(s, 'up', 'section.accounts');
    expect(headerBottom()).toBe(line);
    expectTopShown('tv');
    expect(pageShift()).toBe('');
  });

  it('a switch to Desktop while the page is moved leaves no shift', async () => {
    const s = await start('tv', 'en-GB', 1366, 500);
    await pressTo(s, 'down', 'section.about');
    s.press('right');
    await atRest();
    expect(pageShift()).not.toBe('');
    sync(() => void s.ui.choose('desktop'));
    document.documentElement.setAttribute('data-ui', 'desktop');
    await atRest();
    expect(pageShift()).toBe('');
  });
});

describe('About on its own screen (Welcome’s), TV, in a short window', () => {
  it('fr-FR 1366×500: the row, its first focus, shows with its hint', async () => {
    const s = await start('tv', 'fr-FR', 1366, 500, '/about');
    expect(s.focused()).toBe('about.licences');
    expectShown(focusedBox(), 'tv');
    expectShown(hintBox('fr-FR'), 'tv');
  });
});

describe('desktop by keys in a short window: the window scrolls to the focused row', () => {
  it('two panes, en-GB 1366×650: Right on About reaches the row, whole', async () => {
    const s = await start('desktop', 'en-GB', 1366, 650);
    await pressTo(s, 'down', 'section.about');
    s.press('right');
    await atRest();
    expect(s.focused()).toBe('about.licences');
    expectShown(focusedBox(), 'desktop');
    expect(pageShift()).toBe('');
  });

  for (const locale of ['en-GB', 'fr-FR'] as const) {
    it(`two panes, ${locale} 1366×650: Back from the licences page lands on the row, whole`, async () => {
      const s = await start('desktop', locale, 1366, 650);
      await pressTo(s, 'down', 'section.about');
      s.press('right');
      s.press('ok');
      await atRest();
      expect(s.focused()).toBe('licence.0');
      // Settings comes back at the window's top, where the restored row sat under its bottom.
      s.press('back');
      await atRest();
      expect(s.focused()).toBe('about.licences');
      expectShown(focusedBox(), 'desktop');
      expect(pageShift()).toBe('');
    });
  }

  // Whatever the font: with a shorter page, a row that just showed left its hint under the window's
  // bottom (UI-13b, on CI's machine).
  for (const [locale, width] of [
    ['en-GB', 1366],
    ['fr-FR', 760],
  ] as const) {
    it(`About’s own page, ${locale} ${String(width)} wide: the hint shows in the shortest window that shows its row`, async () => {
      const s = await start('desktop', locale, width, 1200, '/about');
      await pressTo(s, 'down', 'about.licences');
      expect(window.pageYOffset).toBe(0);
      const row = focusedBox().bottom;
      const hint = hintBox(locale).bottom;
      stopSettings();
      for (const height of [Math.ceil(row) + 1, Math.floor(hint) - 1, Math.ceil(hint)]) {
        const again = await start('desktop', locale, width, height, '/about');
        await pressTo(again, 'down', 'about.licences');
        expectShown(focusedBox(), 'desktop');
        expectShown(hintBox(locale), 'desktop');
        stopSettings();
      }
    });
  }

  it('the list of sections, fr-FR 600×400: Down to About, last, whole', async () => {
    const s = await start('desktop', 'fr-FR', 600, 400);
    await pressTo(s, 'down', 'section.about', 20);
    expectShown(focusedBox(), 'desktop');
  });
});

describe('touch on the Fold 4 folded (UI-06b): a row’s value never squeezes its label', () => {
  for (const [locale, width, height] of [
    ['fr-FR', 344, 882],
    ['en-GB', 344, 882],
    ['fr-FR', 412, 915],
  ] as const) {
    it(`${locale} ${String(width)}×${String(height)}: every label on at most two lines, its value too`, async () => {
      await start('touch', locale, width, height, '/settings/display');
      const rows = [...document.querySelectorAll<HTMLElement>('main button')].filter(
        (row) => row.querySelector('bdi') !== null,
      );
      expect(rows.length).toBeGreaterThan(0);
      const lines = (element: Element): number =>
        element.getBoundingClientRect().height /
        Number.parseFloat(getComputedStyle(element).lineHeight);
      for (const row of rows) {
        // Before, "Automatique (Français)" kept its one line and "Langue de l’interface" went
        // one word a line in what was left.
        const label = row.querySelector('span > span');
        const value = row.querySelector('bdi');
        if (label === null || value === null) throw new Error('no label or value');
        expect(lines(label)).toBeLessThanOrEqual(2.05);
        expect(lines(value)).toBeLessThanOrEqual(2.05);
        expect(label.getBoundingClientRect().width).toBeGreaterThanOrEqual(
          row.getBoundingClientRect().width / 3,
        );
        expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(width + 0.5);
      }
    });
  }
});

/** When a stream fails' three rows: inside the page, never cut, each help line under its name. */
function expectChoicesWhole(width: number): void {
  const radios = [...document.querySelectorAll<HTMLElement>('[role="radio"]')];
  expect(radios).toHaveLength(3);
  const byId = (id: string | null): DOMRect => {
    const element = id === null ? null : document.getElementById(id);
    if (element === null) throw new Error(`no #${String(id)}`);
    return element.getBoundingClientRect();
  };
  for (const radio of radios) {
    const box = radio.getBoundingClientRect();
    const name = byId(radio.getAttribute('aria-labelledby'));
    const help = byId(radio.getAttribute('aria-describedby'));
    // Inside the page, never cut: the help line wraps within its row.
    expect(box.left).toBeGreaterThanOrEqual(-0.5);
    expect(box.right).toBeLessThanOrEqual(width + 0.5);
    expect(help.right).toBeLessThanOrEqual(box.right + 0.5);
    expect(help.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
    // A tick at the end of the one in use, clear of its name; the help under the name, lined up with it.
    const tick = radio.querySelector('svg')?.getBoundingClientRect();
    expect(tick !== undefined).toBe(radio.getAttribute('aria-checked') === 'true');
    if (tick !== undefined) expect(tick.left).toBeGreaterThanOrEqual(name.right - 0.5);
    expect(Math.abs(help.left - name.left)).toBeLessThan(0.5);
    expect(help.top).toBeGreaterThanOrEqual(name.bottom - 0.5);
  }
}

describe('When a stream fails by touch (US-66; 05 §4.12.4): each choice whole, its help under its name', () => {
  for (const [width, height] of [
    [344, 882],
    [412, 915],
    [884, 1104],
  ] as const) {
    it(`fr-FR ${String(width)}×${String(height)}`, async () => {
      await start('touch', 'fr-FR', width, height, '/settings/playback');
      expectChoicesWhole(width);
    });
  }
});

/** A row inside the window, its words inside the row, none cut. */
function expectRowWhole(id: string): void {
  const row = document.querySelector<HTMLElement>(`[data-focus-id$="/${id}"]`);
  if (row === null) throw new Error(`no ${id}`);
  const box = row.getBoundingClientRect();
  for (const words of row.querySelectorAll<HTMLElement>('span:not([aria-hidden]), bdi')) {
    if (words.textContent === '') continue;
    const at = words.getBoundingClientRect();
    const what = `${id}: ${words.textContent ?? ''}`;
    expect(at.right, what).toBeLessThanOrEqual(box.right + 0.5);
    expect(at.bottom, what).toBeLessThanOrEqual(box.bottom + 0.5);
    if (getComputedStyle(words).overflowX === 'hidden')
      expect(words.scrollWidth, what).toBeLessThanOrEqual(words.clientWidth + 1);
  }
  expect(box.left).toBeGreaterThanOrEqual(-0.5);
  expect(box.right).toBeLessThanOrEqual(window.innerWidth + 0.5);
}

const idsOf = (start: string): string[] =>
  [...document.querySelectorAll('main [data-focus-id]')]
    .map((each) => each.getAttribute('data-focus-id')?.replace(/^.*\//, '') ?? '')
    .filter((id) => id.startsWith(start));

const SECTIONS = ['accounts', 'playback', 'content', 'display', 'data', 'diagnostics', 'about'];

describe('the Fold, opened and folded', () => {
  it('keeps the focus: on the row, then on its section where the phone has the list only', async () => {
    const s = await start('touch', 'fr-FR', 884, 1104);
    await pressTo(s, 'down', 'section.display');
    s.press('right');
    await atRest();
    expect(s.focused()).toBe('row.interface-language');
    await browser.viewport(412, 915);
    await atRest();
    expect(idsOf('row.')).toEqual([]);
    expect(s.focused()).toBe('section.display');
    await browser.viewport(884, 1104);
    await atRest();
    expect(idsOf('row.')).toContain('row.interface-language');
    expect(s.focused()).toBe('section.display');
  });
});

describe('two panes under the wall (05 §4.12)', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['tv', 1366, 768],
    ['desktop', 1366, 768],
    ['desktop', 1280, 720],
    ['desktop', 960, 700],
  ] as const) {
    for (const words of ['fr-FR', 'en-GB', 'pseudo'] as const) {
      it(`${mode} ${words} ${String(width)}×${String(height)}: the sections and every row whole, side by side`, async () => {
        const s = await start(mode, words, width, height);
        expect(idsOf('section.')).toEqual(SECTIONS.map((id) => `section.${id}`));
        // On the TV none of the seven slides under the table's edge.
        if (mode === 'tv') for (const id of SECTIONS) expectShown(boxOf(`section.${id}`), mode);
        for (const section of SECTIONS) {
          await pressTo(s, 'down', `section.${section}`);
          // Its name has one line, which may end in an ellipsis when it is 35 % longer.
          if (words !== 'pseudo') expectRowWhole(`section.${section}`);
          for (const row of idsOf('row.')) {
            expectRowWhole(row);
            expect(boxOf(row).left).toBeGreaterThan(boxOf(`section.${section}`).right);
          }
        }
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      });
    }
  }
});

describe('by touch (05 §3.5, §4.12)', () => {
  for (const [width, height] of [
    [412, 915],
    [344, 882],
    [915, 412],
  ] as const) {
    for (const words of ['fr-FR', 'pseudo'] as const) {
      it(`${words} ${String(width)}×${String(height)}: the sections, then a section’s rows, whole`, async () => {
        const s = await start('touch', words, width, height);
        expect(idsOf('section.')).toHaveLength(SECTIONS.length);
        expect(idsOf('row.')).toEqual([]);
        for (const id of idsOf('section.')) expectRowWhole(id);
        for (const section of ['accounts', 'playback', 'content', 'display', 'data']) {
          await s.open(`/settings/${section}`);
          await atRest();
          expect(idsOf('section.')).toEqual([]);
          const rows = idsOf('row.');
          expect(rows.length).toBeGreaterThan(0);
          for (const row of rows) {
            expectRowWhole(row);
            // A finger's size (05 §3.4).
            expect(boxOf(row).height).toBeGreaterThanOrEqual(47.5);
          }
        }
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      });
    }
  }

  for (const words of ['fr-FR', 'pseudo'] as const) {
    it(`${words}, the Fold open: the sections on one page, the rows on the other`, async () => {
      const s = await start('touch', words, 884, 1104);
      for (const section of SECTIONS) {
        const tab = s.host.querySelector<HTMLElement>(`[data-focus-id$="/section.${section}"]`);
        sync(() => tab?.click());
        await atRest();
        expect(boxOf(`section.${section}`).right).toBeLessThanOrEqual(442);
        for (const row of idsOf('row.')) {
          expectRowWhole(row);
          // Its words are on the second page; its shape goes 16 px out of them.
          expect(boxOf(row).left + 16).toBeGreaterThanOrEqual(441.5);
        }
      }
    });
  }
});

// From the owner's test (CHORE-SCREEN-20): their TV's browser moves a cursor or sends touches, no
// arrow reaches the page, and a pane longer than the screen couldn't be moved.
describe('TV: a page longer than the screen moves without an arrow', () => {
  /** Where the first section is: how far the pane has gone up. */
  const paneTop = (): number => boxOf('section.accounts').top;

  for (const [width, height] of [
    [1920, 720],
    [960, 360],
  ] as const) {
    /** The page at its top, under the top line, the last sections under the window's bottom. */
    const atTop = async (): Promise<SettingsHarness> => {
      const s = await start('tv', 'fr-FR', width, height);
      expect(headerBottom()).toBeGreaterThan(0);
      expect(boxOf('section.about').bottom).toBeGreaterThan(window.innerHeight);
      return s;
    };

    it(`${String(width)}×${String(height)}: by a finger, and back; the top line stays`, async () => {
      const s = await atTop();
      const top = paneTop();
      const header = headerBottom();
      // From a section of the list: the lift that ends a drag doesn't press it.
      const section = document.querySelector('[data-focus-id$="/section.playback"]');
      if (section === null) throw new Error('no Playback section');
      const from = placeOn(section);
      await swipe(from, onScreen(0.1, 0.02));
      await swipe(onScreen(0.95, 0.9), onScreen(0.95, 0.1));
      expect(headerBottom()).toBe(header);
      expectShown(boxOf('section.about'), 'tv');
      expect(s.focused()).toBe('section.accounts');
      for (let i = 0; i < 2; i += 1) await swipe(onScreen(0.95, 0.1), onScreen(0.95, 0.9));
      expect(paneTop()).toBeCloseTo(top, 0);
      expect(headerBottom()).toBe(header);
    });

    it(`${String(width)}×${String(height)}: by the wheel, with the focus in the top line`, async () => {
      const s = await atTop();
      s.engine.focus('header/tab.settings', { source: 'pointer' });
      expect(s.focused()).toBe('tab.settings');
      await wheelOver(onScreen(0.95, 0.6), 400);
      await atRest();
      // The focus left the line for the page that moves: the next arrow starts from there.
      expect(s.focused()).toBe('section.accounts');
      expectShown(boxOf('section.about'), 'tv');
      // The next arrow shows where it goes.
      s.press('down');
      await atRest();
      expect(s.focused()).toBe('section.playback');
      expectShown(focusedBox(), 'tv');
    });
  }
});

describe('About’s Film database card: TMDB’s logo (CMP-06, US-73 AC6)', () => {
  for (const [mode, locale, width, height] of [
    ['touch', 'fr-FR', 360, 740],
    ['touch', 'en-GB', 884, 1000],
    ['desktop', 'fr-FR', 1366, 768],
    ['tv', 'fr-FR', 1920, 1080],
    ['tv', 'en-GB', 1366, 650],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}: whole, at the end of the title’s line, smaller than Salon’s mark`, async () => {
      await browser.viewport(width, height);
      await startSettings({
        uiMode: mode,
        locale,
        open: '/about',
        licences: () => Promise.resolve<unknown>(LICENCES_BODY),
        health: () => Promise.resolve<unknown>({ tmdbKey: 'present' }),
      });
      await atRest();
      const logo = document.querySelector<HTMLImageElement>('main img[alt="TMDB"]');
      const card = logo?.closest('section');
      const title = logo?.previousElementSibling;
      const mark = [...document.querySelectorAll('main p')].find((p) => p.textContent === 'Salon');
      if (!logo || !card || !title || !mark) throw new Error('no card, logo or mark');
      await logo.decode();
      const box = logo.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(mark);
      const word = text.getBoundingClientRect();
      // The wordmark's letters are about 0.7 of its type size high; its box is a whole line.
      const letters = 0.7 * Number.parseFloat(getComputedStyle(mark).fontSize);
      expect(box.width).toBeLessThan(word.width);
      expect(box.height).toBeLessThan(letters);
      expect(box.width / box.height).toBeCloseTo(logo.naturalWidth / logo.naturalHeight, 0);
      const line = title.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(line.right);
      expect(box.top + box.height / 2).toBeCloseTo(line.top + line.height / 2, 0);
      expect(box.right).toBeLessThan(card.getBoundingClientRect().right);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    });
  }
});
