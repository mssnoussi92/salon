// About → Open-source licences (US-54 AC1; 04 §8; 05 §4.12 About, §4.14, §4.15, §5.4) by keys,
// mouse and touch in the three UI modes: the row in About (Settings' pane, its own screen), the
// page with the build's list (a fake of tools/licences.ts's file, made-up packages), its loading,
// failure and empty states, and Back. happy-dom, the real shell, focus engine and kit.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseLicenceList } from './licences.ts';
import {
  LICENCES_BODY,
  settle,
  startSettings,
  stopSettings,
  sync,
  type SettingsOptions,
} from './test-support.tsx';

// Settings' lazy chunk (the licences page is in it), loaded once before the tests (CHORE-FLAKE-8).
beforeAll(async () => {
  await import('./settings-screen.tsx');
});

afterEach(stopSettings);

const list = (): Promise<unknown> => Promise.resolve(LICENCES_BODY);

const start = (options: SettingsOptions = {}) =>
  startSettings({ licences: vi.fn(list), ...options });

/** Each card's lines; the first line's name and version apart. */
const cards = (): string[] =>
  [...document.querySelectorAll('main li')].map((li) =>
    [...li.querySelectorAll('p > span, p:not(:first-child)')]
      .map((line) => line.textContent ?? '')
      .join(' | '),
  );

describe('parseLicenceList', () => {
  it('reads the packages in the file’s order', () => {
    expect(parseLicenceList(LICENCES_BODY)).toEqual(LICENCES_BODY.packages);
  });

  it('drops empty copyright lines and trims the fields', () => {
    const body = {
      packages: [{ name: ' a ', version: '1', license: 'MIT', copyright: ['', 'c'] }],
    };
    expect(parseLicenceList(body)).toEqual([
      { name: 'a', version: '1', license: 'MIT', copyright: ['c'] },
    ]);
  });

  it.each([
    ['nothing', null],
    ['a list', []],
    ['no packages', {}],
    ['packages that are not a list', { packages: {} }],
    ['an entry that is not an object', { packages: ['alpha-lib'] }],
    ['an entry without a licence', { packages: [{ name: 'a', version: '1', copyright: [] }] }],
    [
      'an empty version',
      { packages: [{ name: 'a', version: ' ', license: 'MIT', copyright: [] }] },
    ],
    ['no copyright list', { packages: [{ name: 'a', version: '1', license: 'MIT' }] }],
    [
      'copyright lines that are not text',
      { packages: [{ name: 'a', version: '1', license: 'MIT', copyright: [1] }] },
    ],
  ])('none for %s: one bad entry spoils the list', (_name, body) => {
    expect(parseLicenceList(body)).toBeNull();
  });
});

describe('Open-source licences on TV (05 §5.4)', () => {
  it('About’s pane in Settings: Right reaches the row, OK opens the list, Back comes back to it', async () => {
    const licences = vi.fn(list);
    const s = await start({ uiMode: 'tv', licences });
    s.press('down');
    s.press('down');
    await settle();
    expect(s.host.textContent).toContain('A player for your own IPTV account.');
    expect(licences).not.toHaveBeenCalled();
    s.press('right');
    expect(s.focused()).toBe('about.licences');
    expect(s.host.textContent).toContain(
      'The open-source packages inside Salon, and their licences.',
    );
    s.press('ok');
    await settle();
    expect(s.heading()).toBe('Open-source licences');
    expect(licences).toHaveBeenCalledOnce();
    expect(cards()).toEqual([
      'alpha-lib | Version 1.2.3 | Licence: MIT | Copyright (c) 2020 A. Author',
      'beta-player | Version 4.5.6 | Licence: Apache-2.0 | Copyright (c) 2017 Some Company | Copyright (c) 2013 Other Company',
      'gamma-store | Version 7.8.9 | Licence: ISC',
    ]);
    expect(s.host.textContent).toContain(
      'Salon is built with these open-source packages. Each one keeps its own licence.',
    );
    expect(s.host.textContent).toContain(
      'This list was made when this version of Salon was built.',
    );
    // The first card has the focus; the keys go through the list, and OK does nothing.
    expect(s.focused()).toBe('licence.0');
    expect(s.active()?.textContent).toContain('alpha-lib');
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('licence.2');
    s.press('down');
    expect(s.focused()).toBe('licence.2');
    s.press('ok');
    expect(s.heading()).toBe('Open-source licences');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Settings');
    expect(s.focused()).toBe('about.licences');
    // The list is the build's: opening it again reads nothing more.
    s.press('ok');
    await settle();
    expect(s.focused()).toBe('licence.0');
    expect(licences).toHaveBeenCalledOnce();
  });

  it('About on its own screen (Welcome’s) starts on the row, its first (05 §5.4)', async () => {
    const s = await start({ uiMode: 'tv', open: '/about' });
    expect(s.heading()).toBe('About');
    expect(s.focused()).toBe('about.licences');
    s.press('ok');
    await settle();
    expect(s.focused()).toBe('licence.0');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('About');
    expect(s.focused()).toBe('about.licences');
  });

  it('shows text bars while the list loads, then focuses the first card', async () => {
    let answer: (body: unknown) => void = () => undefined;
    const s = await start({
      uiMode: 'tv',
      open: '/about/licences',
      licences: () => new Promise((resolve) => (answer = resolve)),
    });
    expect(s.host.querySelector('main [aria-busy="true"]')).not.toBeNull();
    expect(cards()).toEqual([]);
    expect(s.host.textContent).not.toContain('This list was made');
    answer(LICENCES_BODY);
    await settle();
    expect(s.host.querySelector('main [aria-busy="true"]')).toBeNull();
    expect(cards()).toHaveLength(3);
    expect(s.focused()).toBe('licence.0');
  });

  it('says when the list can’t be read, and Try again reads it again', async () => {
    const licences = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('HTTP 404'))
      .mockResolvedValueOnce({ packages: [{ name: 'alpha-lib' }] })
      .mockResolvedValue(LICENCES_BODY);
    const s = await start({ uiMode: 'tv', open: '/about/licences', licences });
    expect(s.host.textContent).toContain('Salon couldn’t read its licence list just now.');
    expect(s.focused()).toBe('licences.retry');
    s.press('ok');
    expect(s.button('Try again').getAttribute('aria-busy')).toBe('true');
    expect(s.focused()).toBe('licences.retry');
    await settle();
    // An answer that isn't a whole licence list is unavailable too: no package is left out.
    expect(s.host.textContent).toContain('Salon couldn’t read its licence list just now.');
    expect(cards()).toEqual([]);
    s.press('ok');
    await settle();
    expect(cards()).toHaveLength(3);
    expect(s.focused()).toBe('licence.0');
    expect(licences).toHaveBeenCalledTimes(3);
  });

  it('says so when the build ships no package', async () => {
    const s = await start({
      uiMode: 'tv',
      open: '/about/licences',
      licences: () => Promise.resolve({ packages: [] }),
    });
    expect(s.host.textContent).toContain('This version of Salon includes no open-source package.');
    expect(cards()).toEqual([]);
  });

  it('keeps the focus on About’s row across a switch to touch, by keys', async () => {
    const s = await start({ uiMode: 'tv' });
    s.press('down');
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('about.licences');
    sync(() => void s.ui.choose('touch'));
    expect(s.focused()).toBe('row.about');
    sync(() => void s.ui.choose('tv'));
    expect(s.focused()).toBe('section.about');
  });
});

describe('Open-source licences on the desktop, by keys', () => {
  it('‹ Back holds the focus while the list loads, then the first card takes it', async () => {
    let answer: (body: unknown) => void = () => undefined;
    const s = await start({
      uiMode: 'desktop',
      open: '/about/licences',
      licences: () => new Promise((resolve) => (answer = resolve)),
    });
    expect(s.focused()).toBe('back');
    answer(LICENCES_BODY);
    await settle();
    expect(s.focused()).toBe('licence.0');
    s.press('up');
    expect(s.focused()).toBe('back');
  });

  it('a key that moves nothing while the list loads does not keep the focus on ‹ Back', async () => {
    let answer: (body: unknown) => void = () => undefined;
    const s = await start({
      uiMode: 'desktop',
      open: '/about/licences',
      licences: () => new Promise((resolve) => (answer = resolve)),
    });
    s.press('down');
    expect(s.focused()).toBe('back');
    answer(LICENCES_BODY);
    await settle();
    expect(s.focused()).toBe('licence.0');
  });
});

describe('Open-source licences with the mouse and on touch', () => {
  it('desktop: a click on the row opens the list; ‹ Back comes back to About', async () => {
    const s = await start({ uiMode: 'desktop', open: '/about' });
    sync(() => s.button('Open-source licences').click());
    await settle();
    expect(s.heading()).toBe('Open-source licences');
    expect(cards()).toHaveLength(3);
    sync(() => s.button('Back').click());
    await settle();
    expect(s.heading()).toBe('About');
  });

  it('touch: Settings → About Salon → Open-source licences, then ‹ Back twice', async () => {
    const s = await start({ uiMode: 'touch' });
    sync(() => s.button('About Salon').click());
    await settle();
    sync(() => s.button('Open-source licences').click());
    await settle();
    expect(s.heading()).toBe('Open-source licences');
    expect(cards()).toHaveLength(3);
    sync(() => s.button('Back').click());
    await settle();
    expect(s.heading()).toBe('About');
    sync(() => s.button('Back').click());
    await settle();
    expect(s.heading()).toBe('Settings');
  });

  it('is hidden without the build’s list (05 P6)', async () => {
    const s = await startSettings({ uiMode: 'touch', open: '/about' });
    expect(() => s.button('Open-source licences')).toThrow();
    expect(s.host.textContent).toContain('A player for your own IPTV account.');
  });

  it('is in French with a French interface; the packages keep their own words', async () => {
    const s = await start({ uiMode: 'touch', locale: 'fr-FR', open: '/about' });
    expect(s.host.textContent).toContain('Un lecteur pour votre propre compte IPTV.');
    sync(() => s.button('Licences open source').click());
    await settle();
    expect(s.heading()).toBe('Licences open source');
    expect(cards()[0]).toBe(
      'alpha-lib | Version 1.2.3 | Licence : MIT | Copyright (c) 2020 A. Author',
    );
    expect(s.host.textContent).toContain(
      'Salon est construit avec ces paquets open source. Chacun garde sa propre licence.',
    );
  });
});
