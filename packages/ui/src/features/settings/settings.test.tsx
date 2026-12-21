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

const paneTitle = (): string | undefined =>
  document.querySelector('section h2')?.textContent ?? undefined;

describe('Settings on TV: two panes (05 §4.12, §5.4)', () => {
  it('lists only what is built, and starts on the first section', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    expect(s.heading()).toBe('Settings');
    expect(sectionNames()).toEqual(['Accounts', 'Display', 'About']);
    expect(s.focused()).toBe('section.accounts');
    expect(paneTitle()).toBe('Accounts');
    // No ‹ Back on TV: the Back key does it (05 §5.6 shows it in pointer mode only).
    expect(() => s.button('Back')).toThrow();
  });

  it('selects on focus: the pane follows Down at once, with the accent bar', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('down');
    expect(s.focused()).toBe('section.display');
    expect(paneTitle()).toBe('Display');
    expect(s.button('Display').getAttribute('aria-current')).toBe('true');
    expect(s.button('Accounts').getAttribute('aria-current')).toBeNull();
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
    expect(s.heading()).toBe('Settings');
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
    expect(s.heading()).toBe('Settings');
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
    // Not given: no route (it would be a dead end, 05 P6).
    expect(s.shell.context.navigation.navigate('/settings/audio')).toBe(false);
  });
});

describe('Settings on desktop: two panes, ‹ Back, the mouse', () => {
  it('Up from the sections reaches ‹ Back; a click on it goes to Home', async () => {
    const s = await startSettings({ uiMode: 'desktop' });
    expect(s.focused()).toBe('section.accounts');
    s.press('up');
    expect(s.focused()).toBe('back');
    s.press('down');
    expect(s.focused()).toBe('section.accounts');
    sync(() => s.button('Back').click());
    await settle();
    expect(s.heading()).toBe('Home');
  });

  it('a click on a section selects it', async () => {
    const s = await startSettings({ uiMode: 'desktop' });
    sync(() => s.button('About').click());
    await settle();
    expect(paneTitle()).toBe('About');
  });
});

describe('Settings on touch: a grouped list (05 §4.12 phone)', () => {
  it('shows every section as a group of rows under its name, with ‹ Back', async () => {
    const s = await startSettings({ uiMode: 'touch' });
    expect(document.querySelector('nav')).toBeNull();
    const groups = [...document.querySelectorAll('section h2')].map((h) => h.textContent);
    expect(groups).toEqual(['Accounts', 'Display', 'About']);
    expect(s.button('Manage accounts')).toBeDefined();
    expect(s.button('Interface language')).toBeDefined();
    expect(s.button('Back')).toBeDefined();
  });

  it('Interface language opens the kit’s sheet, entered on the chosen option (UI-06a)', async () => {
    const s = await startSettings({ uiMode: 'touch' });
    sync(() => s.button('Interface language').click());
    await settle();
    const sheet = document.querySelector('[role="dialog"]');
    expect(sheet?.querySelector('[role="menu"]')).not.toBeNull();
    expect(sheet?.querySelector('button[aria-label="Close"]')).not.toBeNull();
    expect(s.focused()).toBe('settings-language.auto');
    sync(() => sheet?.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click());
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('About opens on its own screen with ‹ Back (S19)', async () => {
    const s = await startSettings({ uiMode: 'touch' });
    sync(() => s.button('About Salon').click());
    await settle();
    expect(s.heading()).toBe('About');
    expect(s.host.textContent).toContain('20261211-1405-abc1234');
    sync(() => s.button('Back').click());
    await settle();
    expect(s.heading()).toBe('Settings');
  });
});

describe('Interface language (05 §4.12.3)', () => {
  it('offers Automatic (English), English and Français, each name in its own language', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('down');
    s.press('right');
    expect(s.active()?.textContent).toContain('Automatic (English)');
    s.press('ok');
    const options = [...document.querySelectorAll('[role="menuitemradio"]')];
    expect(options.map((o) => o.textContent)).toEqual([
      'Automatic (English)',
      'English',
      'Français',
    ]);
    expect(options.map((o) => o.querySelector('[lang]')?.getAttribute('lang') ?? null)).toEqual([
      null,
      'en',
      'fr',
    ]);
    // The focus starts on the chosen option (05 §8.2).
    expect(options[0]?.getAttribute('aria-checked')).toBe('true');
    expect(s.focused()).toBe('settings-language.auto');
  });

  it('applies at once without a reload, keeps the focus on the row, and announces it in French', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('down');
    s.press('right');
    s.press('ok');
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('settings-language.fr');
    s.press('ok');
    // The French catalogue is a lazy chunk (04 §3.1).
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('fr'));
    await settle();
    expect(s.heading()).toBe('Réglages');
    expect(paneTitle()).toBe('Affichage');
    expect(s.focused()).toBe('row.interface-language');
    expect(s.active()?.textContent).toContain('Français');
    expect(s.toasts()).toEqual(['Langue de l’interface : Français']);
    // Stored on this device (UI-09).
    expect(s.saveLanguage.mock.calls).toEqual([['fr']]);
    // Opened again, the menu starts on the language chosen now.
    s.press('ok');
    expect(s.focused()).toBe('settings-language.fr');
    expect(s.active()?.textContent).toBe('Français');
  });

  it('Back closes the menu and changes nothing', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('down');
    s.press('right');
    s.press('ok');
    s.press('back');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(s.focused()).toBe('row.interface-language');
    expect(s.i18n.choice.get()).toBe('auto');
  });

  it('applies but says so when this device doesn’t keep the choice (UI-09)', async () => {
    const s = await startSettings({ uiMode: 'tv', library: false });
    s.press('down');
    s.press('right');
    s.press('ok');
    s.press('down');
    s.press('down');
    s.press('ok');
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('fr'));
    await settle();
    expect(s.heading()).toBe('Réglages');
    expect(s.focused()).toBe('row.interface-language');
    expect(s.toasts()).toEqual([
      'Langue de l’interface : Français',
      'La langue de l’interface a changé pour l’instant, mais cet appareil n’a pas enregistré ce choix.',
    ]);
  });

  it('Automatic follows the device and is announced as what it gives (05 §4.12.3)', async () => {
    const s = await startSettings({ uiMode: 'tv', locale: 'fr-FR' });
    expect(s.heading()).toBe('Réglages');
    s.press('down');
    s.press('right');
    expect(s.active()?.textContent).toContain('Automatique (Français)');
    s.press('ok');
    s.press('down');
    s.press('ok');
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('en'));
    await settle();
    expect(s.heading()).toBe('Settings');
    expect(s.focused()).toBe('row.interface-language');
    // In English now, Automatic still names what it gives here, in its own language.
    expect(s.active()?.textContent).toContain('English');
    s.press('ok');
    expect(s.focused()).toBe('settings-language.en');
    s.press('up');
    expect(s.active()?.textContent).toBe('Automatic (Français)');
    s.press('ok');
    await vi.waitFor(() => expect(s.i18n.choice.get()).toBe('auto'));
    await settle();
    expect(s.heading()).toBe('Réglages');
    expect(s.toasts()).toContain('Langue de l’interface : Automatique (Français)');
    expect(s.saveLanguage.mock.calls).toEqual([['en'], ['auto']]);
  });

  it('says so when the language doesn’t load', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    vi.spyOn(s.i18n, 'choose').mockRejectedValueOnce(new Error('chunk'));
    s.press('down');
    s.press('right');
    s.press('ok');
    s.press('down');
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
    const options = [...document.querySelectorAll('[role="menuitemradio"]')];
    expect(options.map((o) => o.textContent)).toEqual([
      'Automatic (Desktop)',
      'TV',
      'Touch',
      'Desktop',
    ]);
    expect(s.focused()).toBe('settings-mode.auto');
    sync(() => (options[1] as HTMLButtonElement).click());
    await settle();
    expect(s.ui.mode.get()).toBe('tv');
    expect(s.save).toHaveBeenCalledWith('tv');
    expect(s.heading()).toBe('Settings');
    expect(paneTitle()).toBe('Display');
    // TV: no ‹ Back; the row says the forced mode.
    expect(() => s.button('Back')).toThrow();
    expect(s.button('Interface mode').textContent).toContain('TV');
    expect(s.toasts()).toEqual(['Interface mode: TV']);
  });

  it('follows a switch to touch with the grouped list, and back', async () => {
    const s = await startSettings({ uiMode: 'desktop' });
    expect(document.querySelector('nav')).not.toBeNull();
    s.press('down');
    expect(s.focused()).toBe('section.display');
    sync(() => void s.ui.choose('touch'));
    expect(document.querySelector('nav')).toBeNull();
    expect([...document.querySelectorAll('section h2')].map((h) => h.textContent)).toContain(
      'Display',
    );
    // The focused section's group takes the focus.
    expect(s.focused()).toBe('row.interface-language');
    sync(() => void s.ui.choose('auto'));
    expect(sectionNames()).toEqual(['Accounts', 'Display', 'About']);
    expect(paneTitle()).toBe('Display');
    expect(s.focused()).toBe('row.interface-language');
    // About's row is the phone's: two panes focus its section instead.
    sync(() => void s.ui.choose('touch'));
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('row.about');
    sync(() => void s.ui.choose('auto'));
    expect(paneTitle()).toBe('About');
    expect(s.focused()).toBe('section.about');
  });

  it('keeps the focus on the row across the switch, by keys', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('down');
    s.press('right');
    s.press('down');
    s.press('ok');
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('settings-mode.touch');
    s.press('ok');
    await settle();
    expect(document.querySelector('nav')).toBeNull();
    expect(s.focused()).toBe('row.interface-mode');
    expect(s.active()?.textContent).toContain('Touch');
  });

  it.each([
    ['tv', 'TV', 1],
    ['desktop', 'Desktop', 3],
  ] as const)(
    'keeps the focus on the row across the switch from touch to %s, by keys',
    async (mode, name, downs) => {
      const s = await startSettings({ uiMode: 'touch' });
      expect(s.focused()).toBe('row.accounts');
      s.press('down');
      s.press('down');
      expect(s.focused()).toBe('row.interface-mode');
      s.press('ok');
      for (let i = 0; i < downs; i += 1) s.press('down');
      expect(s.focused()).toBe(`settings-mode.${mode}`);
      s.press('ok');
      await settle();
      // Two panes, on the row's section, the focus still on the row.
      expect(sectionNames()).toEqual(['Accounts', 'Display', 'About']);
      expect(paneTitle()).toBe('Display');
      expect(s.button('Display').getAttribute('aria-current')).toBe('true');
      expect(s.focused()).toBe('row.interface-mode');
      expect(s.active()?.textContent).toContain(name);
      // Left reaches the row's section; Back from the pane does too (05 §5.2 row 6).
      s.press('left');
      expect(s.focused()).toBe('section.display');
    },
  );

  it('doesn’t wait for ‹ Back on TV, which has none', async () => {
    const s = await startSettings({ uiMode: 'touch' });
    s.press('up');
    expect(s.focused()).toBe('back');
    sync(() => void s.ui.choose('tv'));
    expect(s.focused()).not.toBe('back');
    // Back on desktop doesn't take the focus back by itself.
    const before = s.focused();
    sync(() => void s.ui.choose('desktop'));
    expect(s.button('Back')).toBeDefined();
    expect(s.focused()).toBe(before);
  });

  it('opens the panes on the row’s section after a switch from touch by taps', async () => {
    // A tap may not focus the row (Safari): using it selects its section all the same.
    const s = await startSettings({ uiMode: 'touch' });
    sync(() => s.button('Interface mode').click());
    sync(() =>
      (document.querySelectorAll('[role="menuitemradio"]')[3] as HTMLButtonElement).click(),
    );
    await settle();
    expect(s.ui.mode.get()).toBe('desktop');
    expect(paneTitle()).toBe('Display');
    expect(s.button('Interface mode').textContent).toContain('Desktop');
  });
});

describe('Settings in desktop mode in a narrow window (a phone switched to Desktop)', () => {
  it('shows the grouped list with ‹ Back below 720 px, and two panes from 720 px', async () => {
    const s = await startSettings({ uiMode: 'desktop', width: 412 });
    expect(document.querySelector('nav')).toBeNull();
    expect([...document.querySelectorAll('section h2')].map((h) => h.textContent)).toEqual([
      'Accounts',
      'Display',
      'About',
    ]);
    expect(s.button('Back')).toBeDefined();
    expect(s.button('Interface mode').textContent).toContain('Automatic (Desktop)');
    s.resize(719);
    expect(document.querySelector('nav')).toBeNull();
    s.resize(720);
    expect(sectionNames()).toEqual(['Accounts', 'Display', 'About']);
    s.resize(600);
    expect(document.querySelector('nav')).toBeNull();
  });

  it('switches back to touch from the grouped list, by taps', async () => {
    const s = await startSettings({ uiMode: 'touch', width: 412 });
    sync(() => void s.ui.choose('desktop'));
    expect(document.querySelector('nav')).toBeNull();
    sync(() => s.button('Interface mode').click());
    const options = [...document.querySelectorAll('[role="menuitemradio"]')];
    expect(options.map((o) => o.textContent)).toEqual([
      'Automatic (Touch)',
      'TV',
      'Touch',
      'Desktop',
    ]);
    sync(() => (options[0] as HTMLButtonElement).click());
    await settle();
    expect(s.ui.state.get()).toMatchObject({ mode: 'touch', setting: 'auto' });
    expect(s.button('Interface mode').textContent).toContain('Automatic (Touch)');
  });

  it('keeps the row’s section and the focus when the window widens to two panes, by keys', async () => {
    const s = await startSettings({ uiMode: 'desktop', width: 412 });
    expect(s.focused()).toBe('row.accounts');
    s.press('down');
    expect(s.focused()).toBe('row.interface-language');
    s.resize(1024);
    expect(paneTitle()).toBe('Display');
    expect(s.focused()).toBe('row.interface-language');
    expect(s.active()?.textContent).toContain('Interface language');
    // And back: the grouped list, the focus still on the row.
    s.resize(412);
    expect(document.querySelector('nav')).toBeNull();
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
    expect(s.focused()).toBe('settings-mode.tv');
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
    sync(() =>
      (document.querySelectorAll('[role="menuitemradio"]')[2] as HTMLButtonElement).click(),
    );
    await settle();
    expect(s.ui.mode.get()).toBe('touch');
    expect(s.toasts()).toEqual([
      'Interface mode: Touch',
      'The interface mode changed for now, but this device didn’t keep the choice.',
    ]);
  });
});

describe('Accounts → Manage accounts (05 §4.12: opens the Accounts manager, US-06)', () => {
  it('TV: OK on the row opens the manager, and Back comes back to the row', async () => {
    const s = await startSettings({ uiMode: 'tv' });
    s.press('right');
    expect(s.focused()).toBe('row.accounts');
    expect(document.body.textContent).toContain(
      'Switch, rename, delete or add the accounts saved on this device.',
    );
    s.press('ok');
    await settle();
    expect(s.heading()).toBe('Accounts manager');
    s.press('back');
    await settle();
    expect(s.focused()).toBe('row.accounts');
  });

  it('touch: a tap on the row opens it, in French too', async () => {
    const s = await startSettings({ uiMode: 'touch', locale: 'fr-FR' });
    sync(() => s.button('Gérer les comptes').click());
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
    expect(s.host.textContent).toContain('A PIN to protect this setting comes in a later version.');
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

  it('on touch: the Content group, and a tap on the switch', async () => {
    const adult = fakeAdult();
    const s = await startSettings({ uiMode: 'touch', adult });
    const groups = [...document.querySelectorAll('section h2')].map((h) => h.textContent);
    expect(groups).toEqual(['Accounts', 'Content', 'Display', 'About']);
    sync(() => adultSwitch().click());
    await settle();
    expect(adultSwitch().getAttribute('aria-checked')).toBe('true');
    // A switch to two panes opens on Content, the row it was used on.
    sync(() => void s.ui.choose('desktop'));
    expect(paneTitle()).toBe('Content');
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
    expect(s.host.textContent).toContain(
      'After 3 episodes with no input, Salon asks if you’re still watching.',
    );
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
    const s = await startSettings({ uiMode: 'touch', autoplay });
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
