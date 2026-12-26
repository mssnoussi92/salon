// Settings (S17) and About (S19) (UI-08; 05 §4.12, §4.12.3, §4.16, §5.2 rows 6, 8, 9, §5.4) by keys,
// mouse and touch in the three UI modes. happy-dom, the real shell, focus engine, kit and UI mode
// (US-15); a stand-in Accounts manager, fakes for the Settings record, `/version.json` and the
// pages other items build.
import { afterEach, describe, expect, it, vi } from 'vitest';
// The support loads Settings' lazy chunk before the tests (CHORE-FLAKE-8, -9): the tests still open
// Settings through its route's import(), which answers from the module cache.
import {
  fakeAdult,
  fakeAutoplay,
  fakeStart,
  settle,
  startSettings,
  stopSettings,
  stubPage,
  sync,
  VERSION_BODY,
} from './test-support.tsx';

afterEach(stopSettings);

const sectionNames = (): string[] =>
  [...document.querySelectorAll('nav button')].map((b) => b.textContent ?? '');

/** The rows of the open sheet, and the one in use. */
const options = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] [role="radio"]'),
];

const paneTitle = (): string | undefined =>
  document.querySelector('section h2')?.textContent ?? undefined;

describe('Settings on TV: two panes (05 §4.12, §5.4)', () => {
  it('lists only what is built, and starts on the first section', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    expect(s.heading()).toBe('Accounts');
    expect(sectionNames()).toEqual(['Accounts', 'Display', 'About']);
    expect(s.focused()).toBe('section.accounts');
    expect(paneTitle()).toBe('Accounts');
    // No ‹ Back on TV: the Back key does it (05 §5.6 shows it in pointer mode only).
    expect(() => s.button('Back')).toThrow();
  });

  it('selects on focus: the pane follows Down at once, with the lamp’s dot; the wall says what is in it', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('down');
    expect(s.focused()).toBe('section.display');
    expect(paneTitle()).toBe('Display');
    expect(s.button('Display').getAttribute('aria-current')).toBe('true');
    expect(s.button('Accounts').getAttribute('aria-current')).toBeNull();
    expect(s.heading()).toBe('Display');
    expect(s.wall()).toBe('Interface language, Interface mode');
    // Selected under the focus, it keeps its ring.
    expect(s.button('Display').classList.contains('is-focused')).toBe(true);
    s.press('down');
    expect(paneTitle()).toBe('About');
    // No wrapping (05 §5.3 rule 3).
    s.press('down');
    expect(s.focused()).toBe('section.about');
  });

  it('Right goes into the pane, Left comes back on the selected section', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('row.interface-language');
    expect(s.active()?.textContent).toContain('Interface language');
    // The wall explains the row; the row has its name and its value (05 §4.12).
    expect(s.heading()).toBe('Interface language');
    expect(s.wall()).toBe('Automatic follows this device’s language.');
    expect(document.querySelector('main')?.textContent ?? '').not.toContain('follows this device');
    s.press('left');
    expect(s.focused()).toBe('section.display');
    expect(paneTitle()).toBe('Display');
  });

  it('Back from the pane returns to the sections, and Back from them goes to Home (§5.2 rows 6, 9)', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('down');
    s.press('right');
    expect(s.press('back')).toBe(true);
    expect(s.focused()).toBe('section.display');
    expect(s.heading()).toBe('Display');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Home');
  });

  it('About shows the version from /version.json; its pane has nothing to focus', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    expect(s.version).not.toHaveBeenCalled();
    s.press('down');
    s.press('down');
    await settle();
    expect(s.version).toHaveBeenCalledOnce();
    const text = s.host.textContent ?? '';
    expect(text).toContain('0.1.0');
    expect(text).toContain('20261211-1405-abc1234');
    expect(text).toContain('Fri 11 Dec 2026');
    expect(text).toContain(
      'Salon is a media player. It contains no channels, videos or playlists.',
    );
    expect(text).toContain(
      'Salon sends nothing to anyone except your provider and your home server.',
    );
    expect(text).not.toContain('Test build');
    s.press('right');
    expect(s.focused()).toBe('section.about');
    // Read once per page: coming back to About asks nothing more.
    s.press('up');
    s.press('down');
    await settle();
    expect(s.version).toHaveBeenCalledOnce();
  });

  it('remembers the section and the row across a page another item builds (Back restores them)', async () => {
    const tracks = stubPage('Audio and subtitles page');
    const s = await startSettings({ uiMode: 'tv', pages: { tracks } });
    expect(sectionNames()).toEqual(['Accounts', 'Playback', 'Display', 'About']);
    s.press('down');
    expect(paneTitle()).toBe('Playback');
    s.press('right');
    expect(s.focused()).toBe('row.tracks');
    s.press('ok');
    await settle();
    expect(tracks).toHaveBeenCalledOnce();
    expect(s.heading()).toBe('Audio and subtitles page');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Audio and subtitles');
    expect(paneTitle()).toBe('Playback');
    expect(s.focused()).toBe('row.tracks');
  });

  it('registers each contributed page at its route (03 §3.6)', async () => {
    const languages = stubPage('Content languages page');
    const diagnostics = stubPage('Diagnostics page');
    const s = await startSettings({ uiMode: 'tv', pages: { languages, diagnostics } });
    expect(sectionNames()).toEqual(['Accounts', 'Content', 'Display', 'Diagnostics', 'About']);
    await s.open('/settings/languages');
    expect(s.heading()).toBe('Content languages page');
    await s.open('/diagnostics');
    expect(s.heading()).toBe('Diagnostics page');
    // Not given: its address shows Settings, never a dead end (05 P6).
    await s.open('/settings/audio');
    expect(paneTitle()).toBe('Accounts');
  });
});

it('OK on a section goes into its rows, and Back comes back (05 §5.4)', async () => {
  const s = await startSettings({ uiMode: 'tv' });
  s.press('down');
  s.press('ok');
  s.press('ok', 'up');
  expect(s.focused()).toBe('row.interface-language');
  expect(s.i18n.choice.get()).toBe('auto');
  s.press('back');
  expect(s.focused()).toBe('section.display');
});

it('opens on the section open last (05 §4.12)', async () => {
  const s = await startSettings({ uiMode: 'tv' });
  s.press('down');
  s.press('back');
  await settle();
  expect(s.heading()).toBe('Home');
  await s.open('/settings');
  expect(s.focused()).toBe('section.display');
  expect(paneTitle()).toBe('Display');
});

describe('Settings on desktop: two panes, the mouse', () => {
  it('the wall speaks of what the mouse is over, until the next key', async () => {
    const s = await startSettings({ uiMode: 'desktop' });
    const over = (text: string): void =>
      sync(() => void s.button(text).dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    over('Manage accounts');
    expect(s.heading()).toBe('Manage accounts');
    expect(s.focused()).toBe('section.accounts');
    over('Display');
    // Only the words: the pane waits for a click.
    expect(s.heading()).toBe('Display');
    expect(paneTitle()).toBe('Accounts');
    s.press('right');
    expect(s.heading()).toBe('Manage accounts');
  });

  it('a click on a section selects it', async () => {
    const s = await startSettings({ uiMode: 'desktop' });
    sync(() => s.button('About').click());
    await settle();
    expect(paneTitle()).toBe('About');
  });
});

describe('Settings on the phone: a list of sections, a page each (05 §4.12)', () => {
  it('lists the sections; one opens its own page, and Back comes back to it', async () => {
    const s = await startSettings({ uiMode: 'touch' });
    expect(s.heading()).toBe('Settings');
    expect(sectionNames()).toEqual(['Accounts', 'Display', 'About']);
    expect(s.focused()).toBe('section.accounts');
    sync(() => s.button('Display').click());
    await settle();
    expect(s.shell.context.navigation.path.get()).toBe('/settings/display');
    expect(s.heading()).toBe('Display');
    expect(document.querySelector('nav')).toBeNull();
    // No wall here: the row explains itself.
    expect(s.host.textContent).toContain('Automatic follows this device’s language.');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Settings');
    expect(s.focused()).toBe('section.display');
  });

  it('a section whose only row opens a page opens that page at once', async () => {
    const s = await startSettings({
      uiMode: 'touch',
      pages: { diagnostics: stubPage('Diagnostics page') },
    });
    sync(() => s.button('Diagnostics').click());
    await settle();
    expect(s.heading()).toBe('Diagnostics page');
    s.press('back');
    await settle();
    expect(s.focused()).toBe('section.diagnostics');
    sync(() => s.button('Accounts').click());
    await settle();
    expect(s.heading()).toBe('Accounts manager');
  });

  it('Interface language opens the kit’s sheet, entered on the chosen option (UI-06a)', async () => {
    const s = await startSettings({ uiMode: 'touch', open: '/settings/display' });
    sync(() => s.button('Interface language').click());
    await settle();
    expect(options()).toHaveLength(3);
    expect(s.focused()).toBe('row.interface-language.options.auto');
    sync(() => s.button('Close').click());
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(s.focused()).toBe('row.interface-language');
  });

  it('About opens on its own screen (S19)', async () => {
    const s = await startSettings({ uiMode: 'touch' });
    sync(() => s.button('About').click());
    await settle();
    expect(s.heading()).toBe('About');
    expect(s.host.textContent).toContain('20261211-1405-abc1234');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Settings');
  });
});

describe('Interface language (05 §4.12.3)', () => {
  it('on TV OK takes the next one on the spot (J12): Automatic, English, Français, and round', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('down');
    s.press('right');
    expect(s.active()?.textContent).toBe('Interface languageAutomatic (English)');
    s.press('ok');
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('en'));
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(s.toasts()).toEqual(['Interface language: English']);
    s.press('ok');
    // The French catalogue is a lazy chunk (04 §3.1).
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('fr'));
    await settle();
    // At once, without a reload, the focus still on the row, announced in French.
    expect(s.heading()).toBe('Langue de l’interface');
    expect(paneTitle()).toBe('Affichage');
    expect(s.focused()).toBe('row.interface-language');
    expect(s.active()?.textContent).toContain('Français');
    expect(s.toasts()).toContain('Langue de l’interface : Français');
    // Stored on this device (UI-09).
    expect(s.saveLanguage.mock.calls).toEqual([['en'], ['fr']]);
    s.press('ok');
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('auto'));
  });

  it('on the laptop a sheet has the three, each in its own language, a tick on the one in use', async () => {
    const s = await startSettings({ uiMode: 'desktop' });
    s.press('down');
    s.press('right');
    s.press('ok');
    expect(options().map((o) => o.textContent)).toEqual([
      'Automatic (English)',
      'English',
      'Français',
    ]);
    expect(options().map((o) => o.querySelector('[lang]')?.getAttribute('lang') ?? null)).toEqual([
      null,
      'en',
      'fr',
    ]);
    // The focus starts on the chosen option (05 §8.2).
    expect(options()[0]?.getAttribute('aria-checked')).toBe('true');
    expect(s.focused()).toBe('row.interface-language.options.auto');
    s.press('back');
    expect(options()).toHaveLength(0);
    expect(s.focused()).toBe('row.interface-language');
    expect(s.i18n.choice.get()).toBe('auto');
    s.press('ok');
    s.press('down');
    s.press('down');
    s.press('ok');
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('fr'));
    await settle();
    expect(s.focused()).toBe('row.interface-language');
    s.press('ok');
    expect(s.focused()).toBe('row.interface-language.options.fr');
  });

  it('applies but says so when this device doesn’t keep the choice (UI-09)', async () => {
    const s = await startSettings({ uiMode: 'desktop', library: false });
    s.press('down');
    s.press('right');
    s.press('ok');
    s.press('down');
    s.press('down');
    s.press('ok');
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('fr'));
    await settle();
    expect(s.focused()).toBe('row.interface-language');
    expect(s.toasts()).toEqual([
      'La langue de l’interface a changé pour l’instant, mais cet appareil n’a pas enregistré ce choix.',
    ]);
  });

  it('Automatic follows the device and is announced as what it gives (05 §4.12.3)', async () => {
    const s = await startSettings({ uiMode: 'tv', locale: 'fr-FR' });
    s.press('down');
    s.press('right');
    expect(s.active()?.textContent).toContain('Automatique (Français)');
    s.press('ok');
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('en'));
    await settle();
    expect(s.heading()).toBe('Interface language');
    s.press('ok');
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('fr'));
    await settle();
    s.press('ok');
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('auto'));
    await settle();
    expect(s.toasts()).toContain('Langue de l’interface : Automatique (Français)');
    expect(s.saveLanguage.mock.calls).toEqual([['en'], ['fr'], ['auto']]);
  });

  it('says so when the language doesn’t load', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    vi.spyOn(s.i18n, 'choose').mockRejectedValueOnce(new Error('chunk'));
    s.press('down');
    s.press('right');
    s.press('ok');
    await settle();
    expect(s.toasts()).toEqual(['That language didn’t load. Check the connection and try again.']);
  });
});

describe('Interface mode (US-15 AC2, AC4)', () => {
  it('shows Automatic (Desktop) and forces TV at once, keeping the screen', async () => {
    const s = await startSettings({ uiMode: 'desktop' });
    sync(() => s.button('Display').click());
    expect(s.button('Interface mode').textContent).toContain('Automatic (Desktop)');
    sync(() => s.button('Interface mode').click());
    expect(options().map((o) => o.textContent)).toEqual([
      'Automatic (Desktop)',
      'TV',
      'Touch',
      'Desktop',
    ]);
    expect(s.focused()).toBe('row.interface-mode.options.auto');
    sync(() => options()[1]?.click());
    await settle();
    expect(s.ui.mode.get()).toBe('tv');
    expect(s.save).toHaveBeenCalledWith('tv');
    expect(paneTitle()).toBe('Display');
    expect(s.button('Interface mode').textContent).toContain('TV');
    expect(s.toasts()).toEqual(['Interface mode: TV']);
  });

  it('on TV its four values open a sheet (05 §4.12)', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('down');
    s.press('right');
    s.press('down');
    s.press('ok');
    expect(options()).toHaveLength(4);
    expect(s.focused()).toBe('row.interface-mode.options.auto');
    s.press('back');
    expect(s.focused()).toBe('row.interface-mode');
  });

  it('a switch to the phone’s layout lands on the open section, and back', async () => {
    const s = await startSettings({ uiMode: 'desktop', width: 730 });
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('row.interface-language');
    sync(() => void s.ui.choose('touch'));
    expect(s.heading()).toBe('Settings');
    expect(s.focused()).toBe('section.display');
    sync(() => void s.ui.choose('auto'));
    expect(paneTitle()).toBe('Display');
    expect(s.focused()).toBe('section.display');
  });

  it('a section’s own page becomes two panes, the focus still on the row, by keys', async () => {
    const s = await startSettings({ uiMode: 'touch', open: '/settings/display' });
    expect(s.focused()).toBe('row.interface-language');
    s.press('down');
    s.press('ok');
    s.press('down');
    expect(s.focused()).toBe('row.interface-mode.options.tv');
    s.press('ok');
    await settle();
    expect(sectionNames()).toEqual(['Accounts', 'Display', 'About']);
    expect(paneTitle()).toBe('Display');
    expect(s.button('Display').getAttribute('aria-current')).toBe('true');
    expect(s.focused()).toBe('row.interface-mode');
    s.press('left');
    expect(s.focused()).toBe('section.display');
  });
});

describe('Settings in desktop mode in a narrow window (a phone switched to Desktop)', () => {
  it('shows the list with ‹ Back below 720 px, and two panes from 720 px', async () => {
    const s = await startSettings({ uiMode: 'desktop', width: 412 });
    expect(s.button('Back')).toBeDefined();
    expect(paneTitle()).toBeUndefined();
    s.resize(719);
    expect(paneTitle()).toBeUndefined();
    s.resize(720);
    expect(paneTitle()).toBe('Accounts');
    expect(() => s.button('Back')).toThrow();
    s.resize(600);
    expect(paneTitle()).toBeUndefined();
    sync(() => s.button('Back').click());
    await settle();
    expect(s.heading()).toBe('Home');
  });

  it('keeps the section’s page and the focus when the window widens, and back', async () => {
    const s = await startSettings({ uiMode: 'desktop', width: 412, open: '/settings/display' });
    expect(s.focused()).toBe('row.interface-language');
    s.resize(1024);
    expect(paneTitle()).toBe('Display');
    expect(s.focused()).toBe('row.interface-language');
    s.resize(412);
    expect(s.heading()).toBe('Display');
    expect(s.focused()).toBe('row.interface-language');
  });

  it('says the mode ?ui= forces for this tab; a choice replaces it', async () => {
    const s = await startSettings({ uiMode: 'desktop', session: 'tv' });
    s.press('down');
    s.press('right');
    s.press('down');
    expect(s.focused()).toBe('row.interface-mode');
    expect(s.active()?.textContent).toContain('TV');
    s.press('ok');
    expect(s.focused()).toBe('row.interface-mode.options.tv');
    s.press('up');
    s.press('ok');
    await settle();
    expect(s.ui.state.get()).toMatchObject({ mode: 'desktop', source: 'auto', setting: 'auto' });
    expect(s.button('Interface mode').textContent).toContain('Automatic (Desktop)');
  });

  it('says when the device didn’t keep the choice', async () => {
    const s = await startSettings({ uiMode: 'desktop', library: false });
    sync(() => s.button('Display').click());
    sync(() => s.button('Interface mode').click());
    sync(() => options()[2]?.click());
    await settle();
    expect(s.ui.mode.get()).toBe('touch');
    expect(s.toasts()).toEqual([
      'The interface mode changed for now, but this device didn’t keep the choice.',
    ]);
  });
});

describe('Accounts → Manage accounts (05 §4.12: opens the Accounts manager, US-06)', () => {
  it('TV: OK on the row opens the manager, and Back comes back to the row', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('right');
    expect(s.focused()).toBe('row.accounts');
    expect(s.wall()).toBe('Switch, rename, delete or add the accounts saved on this device.');
    s.press('ok');
    await settle();
    expect(s.heading()).toBe('Accounts manager');
    s.press('back');
    await settle();
    expect(s.focused()).toBe('row.accounts');
  });

  it('touch: a tap on the row opens it, in French too', async () => {
    const s = await startSettings({ uiMode: 'touch', locale: 'fr-FR' });
    sync(() => s.button('Comptes').click());
    await settle();
    expect(s.heading()).toBe('Accounts manager');
  });

  it('is hidden without the manager', async () => {
    await startSettings({ uiMode: 'tv', accounts: null });
    expect(sectionNames()).toEqual(['Display', 'About']);
  });
});

describe('About: loading and failure (05 §4.15.1, P6)', () => {
  it('shows text bars while the version loads, then the values', async () => {
    let answer: (body: unknown) => void = () => undefined;
    const s = await startSettings({
      uiMode: 'touch',
      open: '/about',
      version: () => new Promise((resolve) => (answer = resolve)),
    });
    expect(s.host.querySelector('dl[aria-busy="true"]')).not.toBeNull();
    expect(s.host.textContent).not.toContain('undefined');
    answer({ ...VERSION_BODY, mode: 'test' });
    await settle();
    expect(s.host.querySelector('dl[aria-busy]')).toBeNull();
    expect(s.host.textContent).toContain('Test build');
  });

  it('says when the version can’t be read, and Try again reads it again', async () => {
    const version = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ nonsense: true })
      .mockResolvedValue(VERSION_BODY);
    const s = await startSettings({ uiMode: 'tv', open: '/about', version });
    expect(s.host.textContent).toContain('Salon couldn’t read its version just now.');
    expect(s.focused()).toBe('about.retry');
    s.press('ok');
    // The button stays while it reads, busy, with the focus (05 §8.1 Button loading).
    expect(s.button('Try again').getAttribute('aria-busy')).toBe('true');
    expect(s.focused()).toBe('about.retry');
    await settle();
    // An answer that isn't a version.json is unavailable too.
    expect(s.host.textContent).toContain('Salon couldn’t read its version just now.');
    expect(s.button('Try again').getAttribute('aria-busy')).toBeNull();
    s.press('ok');
    await settle();
    expect(s.host.textContent).toContain('0.1.0');
    expect(version).toHaveBeenCalledTimes(3);
  });

  it('is in French with a French interface', async () => {
    const s = await startSettings({ uiMode: 'tv', locale: 'fr-FR', open: '/about' });
    const text = s.host.textContent ?? '';
    expect(s.heading()).toBe('À propos');
    expect(text).toContain('ven. 11 déc. 2026 à');
    expect(text).toContain('Salon est un lecteur multimédia.');
  });
});

describe('Show adult categories (US-49; 05 §4.12 Content)', () => {
  const adultSwitch = (): HTMLButtonElement => {
    const found = document.querySelector<HTMLButtonElement>('button[role="switch"]');
    if (found === null) throw new Error('no switch');
    return found;
  };

  it('on TV: Content holds the switch, off, with the PIN line; OK turns it on and says so', async () => {
    const adult = fakeAdult();
    const s = await startSettings({ uiMode: 'tv', adult });
    expect(sectionNames()).toEqual(['Accounts', 'Content', 'Display', 'About']);
    s.press('down');
    expect(paneTitle()).toBe('Content');
    s.press('right');
    expect(s.focused()).toBe('row.adult');
    // Off by default (AC2), in words as well as the track (05 §7.3).
    expect(adultSwitch().getAttribute('aria-checked')).toBe('false');
    expect(adultSwitch().textContent).toBe('Show adult categoriesOff');
    expect(s.wall()).toBe('A PIN to protect this setting comes in a later version.');
    s.press('ok');
    await settle();
    expect(adult.calls).toHaveBeenCalledWith(true);
    expect(adultSwitch().getAttribute('aria-checked')).toBe('true');
    expect(adultSwitch().textContent).toBe('Show adult categoriesOn');
    expect(s.toasts()).toEqual(['Adult categories are shown.']);
    // The focus stays on the switch; OK again hides them, and the new toast replaces the old.
    expect(s.focused()).toBe('row.adult');
    s.press('ok');
    await settle();
    expect(adult.calls).toHaveBeenLastCalledWith(false);
    expect(adultSwitch().getAttribute('aria-checked')).toBe('false');
    expect(s.toasts()).toEqual(['Adult categories are hidden.']);
  });

  it('shows the household’s choice for this host when it is on', async () => {
    const s = await startSettings({ uiMode: 'tv', adult: fakeAdult(true) });
    s.press('down');
    expect(adultSwitch().getAttribute('aria-checked')).toBe('true');
    expect(s.toasts()).toEqual([]);
  });

  it('on desktop: a click on Content, then on the switch', async () => {
    const adult = fakeAdult();
    const s = await startSettings({ uiMode: 'desktop', adult });
    sync(() => s.button('Content').click());
    sync(() => adultSwitch().click());
    await settle();
    expect(adult.showAdult.get()).toBe(true);
    expect(s.toasts()).toEqual(['Adult categories are shown.']);
  });

  it('on touch: a tap on Content’s page', async () => {
    const adult = fakeAdult();
    const s = await startSettings({ uiMode: 'touch', adult, open: '/settings/content' });
    sync(() => adultSwitch().click());
    await settle();
    expect(adultSwitch().getAttribute('aria-checked')).toBe('true');
    // A switch to two panes stays on Content.
    sync(() => void s.ui.choose('desktop'));
    expect(s.heading()).toBe('Content');
  });

  it('a write that fails puts it back off and says so', async () => {
    const adult = fakeAdult();
    adult.failing = true;
    const s = await startSettings({ uiMode: 'tv', adult });
    s.press('down');
    s.press('right');
    s.press('ok');
    await settle();
    expect(adult.calls).toHaveBeenCalledWith(true);
    expect(adultSwitch().getAttribute('aria-checked')).toBe('false');
    expect(s.toasts()).toEqual([
      'That didn’t change: this device couldn’t keep the choice. Try again.',
    ]);
  });

  it('is in French with a French interface', async () => {
    const s = await startSettings({ uiMode: 'tv', locale: 'fr-FR', adult: fakeAdult() });
    s.press('down');
    expect(paneTitle()).toBe('Contenu');
    expect(adultSwitch().textContent).toBe('Afficher les catégories pour adultesDésactivé');
    s.press('right');
    s.press('ok');
    await settle();
    expect(s.toasts()).toEqual(['Les catégories pour adultes sont affichées.']);
  });
});

describe('When Salon opens (PERS-05, J14; 05 §4.12 Playback)', () => {
  const row = (): HTMLElement | null => document.querySelector('[data-focus-id$="row.start"]');

  it('on TV: Playback’s first row says Home; OK takes the last channel, then Home again', async () => {
    const start = fakeStart();
    const s = await startSettings({ uiMode: 'tv', start, autoplay: fakeAutoplay() });
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('row.start');
    expect(row()?.textContent).toBe('When Salon opensHome');
    expect(s.wall()).toBe(
      'Home, or the channel watched last: it plays at once, and Back goes to Home.',
    );
    s.press('ok');
    await settle();
    expect(row()?.textContent).toBe('When Salon opensThe last channel');
    expect(s.toasts()).toEqual(['When Salon opens: The last channel']);
    expect(s.focused()).toBe('row.start');
    s.press('ok');
    await settle();
    expect(start.calls.mock.calls).toEqual([['last-channel'], ['home']]);
    s.press('back');
    expect(s.focused()).toBe('section.playback');
  });

  it('a write that fails keeps Home and says so', async () => {
    const s = await startSettings({ uiMode: 'tv', start: fakeStart(true) });
    s.press('down');
    s.press('right');
    s.press('ok');
    await settle();
    expect(row()?.textContent).toBe('When Salon opensHome');
    expect(s.toasts()).toEqual([
      'That didn’t change: this device couldn’t keep the choice. Try again.',
    ]);
  });

  it('on touch, in French: a sheet with a tick on the one in use', async () => {
    const start = fakeStart();
    const s = await startSettings({
      uiMode: 'touch',
      locale: 'fr-FR',
      start,
      open: '/settings/playback',
    });
    sync(() => row()?.click());
    await settle();
    sync(() => s.button('La dernière chaîne').click());
    await settle();
    expect(start.value.get()).toBe('last-channel');
    expect(s.toasts()).toEqual(['À l’ouverture de Salon\u202F: La dernière chaîne']);
  });
});

describe('Autoplay next episode (US-35 AC2; 05 §4.12 Playback)', () => {
  const autoplaySwitch = (): HTMLButtonElement => {
    const found = document.querySelector<HTMLButtonElement>('button[role="switch"]');
    if (found === null) throw new Error('no switch');
    return found;
  };

  it('on TV: Playback holds the switch, on, with the "still watching?" line; OK turns it off', async () => {
    const autoplay = fakeAutoplay();
    const s = await startSettings({ uiMode: 'tv', autoplay });
    expect(sectionNames()).toEqual(['Accounts', 'Playback', 'Display', 'About']);
    s.press('down');
    expect(paneTitle()).toBe('Playback');
    s.press('right');
    expect(s.focused()).toBe('row.autoplay');
    expect(autoplaySwitch().getAttribute('aria-checked')).toBe('true');
    expect(autoplaySwitch().textContent).toBe('Autoplay next episodeOn');
    expect(s.wall()).toBe('After 3 episodes with no input, Salon asks if you’re still watching.');
    s.press('ok');
    await settle();
    expect(autoplay.calls).toHaveBeenCalledWith(false);
    expect(autoplaySwitch().textContent).toBe('Autoplay next episodeOff');
    expect(s.toasts()).toEqual(['Autoplay next episode, off']);
    expect(s.focused()).toBe('row.autoplay');
    s.press('ok');
    await settle();
    expect(autoplay.on.get()).toBe(true);
    expect(s.toasts()).toEqual(['Autoplay next episode, on']);
  });

  it('on touch: a tap; a write that fails puts it back on and says so', async () => {
    const autoplay = fakeAutoplay();
    autoplay.failing = true;
    const s = await startSettings({ uiMode: 'touch', autoplay, open: '/settings/playback' });
    sync(() => autoplaySwitch().click());
    await settle();
    expect(autoplaySwitch().getAttribute('aria-checked')).toBe('true');
    expect(s.toasts()).toEqual([
      'That didn’t change: this device couldn’t keep the choice. Try again.',
    ]);
  });

  it('is in French with a French interface', async () => {
    const s = await startSettings({ uiMode: 'desktop', locale: 'fr-FR', autoplay: fakeAutoplay() });
    sync(() => s.button('Lecture').click());
    expect(autoplaySwitch().textContent).toBe('Épisode suivant automatiqueActivé');
    sync(() => autoplaySwitch().click());
    await settle();
    expect(s.toasts()).toEqual(['Épisode suivant automatique\u202F: désactivé']);
  });
});
