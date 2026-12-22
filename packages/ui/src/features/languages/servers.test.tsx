// Settings → Content languages' chooser of servers (US-68; PRD US-68 AC1–AC3; 05 §4.17, §5.4): the
// page at `#/settings/languages` over CORE-19d's own LibraryLanguages, by keys, pointer and touch,
// in English and French. Placeholders only.
import { fail } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spokenText } from '../../components/test-support.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { SAID_MS } from './languages-model.ts';
import { languagesEn } from './messages.en.ts';
import { languagesFr } from './messages.fr.ts';
import {
  LIBRARY,
  REPLACE_HEADING,
  SECOND,
  SECOND_LISTS,
  THIRD,
  fakeCatalogue,
  listsCatalogue,
  settle,
  startLanguages,
  stopLanguages,
  sync,
  type FakeCatalogue,
  type Languages,
  type LanguagesOptions,
  type SavedStandIn,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom(1920, 1080);
});
afterEach(() => {
  stopLanguages();
  dom.restore();
});

/** Trial Monday (in use) and Backup on one server, Spare on another. */
const saved = (spare: FakeCatalogue = listsCatalogue(SECOND_LISTS)): readonly SavedStandIn[] => [
  { nickname: 'Trial Monday', libraryKey: LIBRARY, catalogue: listsCatalogue() },
  { nickname: 'Spare', libraryKey: SECOND, catalogue: spare },
  { nickname: 'Backup', libraryKey: LIBRARY, catalogue: listsCatalogue() },
];

const start = (options: LanguagesOptions = {}): Promise<Languages> =>
  startLanguages({ settings: true, saved: saved(), ...options });

/** Bidi isolates are for the eye only. */
const plain = (text: string): string => text.replace(/[\u2066-\u2069]/g, '');
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const options = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
];
const optionNames = (): string[] => options().map((each) => plain(each.textContent ?? ''));
const chooser = (s: Languages): HTMLButtonElement | null =>
  s.host.querySelector<HTMLButtonElement>('main [aria-haspopup="menu"]');
const chooserName = (s: Languages): string | undefined => {
  const found = chooser(s);
  return found === null ? undefined : plain(spokenText(found));
};

describe('TV, by keys', () => {
  it('starts on Français and the account in use’s server; Up reaches the chooser, OK its list', async () => {
    const s = await start();
    expect(s.focused()).toBe('switch-fr');
    expect(chooserName(s)).toBe('Choices for: Trial Monday · Backup');
    expect(s.text()).toContain(languagesEn['languages.servers.shared']);
    // The chooser is in the sentence's place (CHORE-LIVE-15).
    expect(s.text()).not.toContain(languagesEn['languages.settings.intro']);
    s.press('up');
    expect(s.focused()).toBe('servers');
    s.press('ok');
    await settle();
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Choices for');
    expect(optionNames()).toEqual(['Trial Monday · Backup', 'Spare']);
    expect(options().map((each) => each.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(document.activeElement).toBe(options()[0]);
    expect(chooser(s)?.getAttribute('aria-expanded')).toBe('true');
    // Back closes it and changes nothing.
    s.press('back');
    await settle();
    expect(dialog()).toBeNull();
    expect(s.focused()).toBe('servers');
    expect(s.tabs()).toEqual(['Live3/4', 'Movies3/3', 'Series1/2']);
  });

  it('another server: its counts, rows and choices; the focus stays on the chooser', async () => {
    const s = await start();
    s.press('right');
    s.press('down');
    expect(s.index()).toBe(2);
    s.press('left');
    s.press('up');
    s.press('ok');
    await settle();
    s.press('down');
    s.press('ok');
    await settle();
    expect(dialog()).toBeNull();
    expect(s.focused()).toBe('servers');
    expect(chooserName(s)).toBe('Choices for: Spare');
    expect(s.text()).not.toContain(languagesEn['languages.servers.shared']);
    expect(s.tabs()).toEqual(['Live3/3', 'Movies1/1', 'Series0/0']);
    expect(plain(s.status())).toBe('Showing the choices for “Spare”.');
    sync(() => s.clock.advance(SAID_MS));
    expect(s.status()).toBe(languagesEn['languages.status.all']);
    // Its list starts at its own first row, not where the other server's was left.
    s.press('right');
    expect(s.focused()).toBe('list-live.1');
    expect(s.index()).toBe(1);
    s.press('ok');
    await settle();
    expect(s.library.overrides(SECOND)).toEqual(new Map([['live:101', 'hide']]));
    expect(s.library.overrides().size).toBe(0);
    s.press('left');
    s.press('back');
    await settle();
    expect(s.heading()).toBe('Settings');
  });

  it('an entry never shows or holds its server’s address (US-68 AC1)', async () => {
    const s = await start();
    s.press('up');
    s.press('ok');
    await settle();
    expect(document.documentElement.outerHTML).not.toContain('.example');
  });

  it('a list another account’s provider refuses: its own Replace details, not the account in use’s', async () => {
    const refused = fakeCatalogue();
    refused.categories.mockRejectedValue(fail('AUTH_REFUSED', 'load-categories'));
    const s = await start({ uiMode: 'desktop', saved: saved(refused) });
    sync(() => chooser(s)?.click());
    await settle();
    sync(() => options()[1]?.click());
    await settle();
    sync(() => s.button('Replace details').click());
    await settle();
    expect(s.heading()).toBe(REPLACE_HEADING);
    expect(s.shell.context.navigation.path.get()).toBe(
      `/accounts/${s.accounts?.id('Spare') ?? ''}/replace`,
    );
  });
});

describe('pointer, touch and French', () => {
  it('the desktop: a click opens the list and chooses; ‹ Back is above the chooser', async () => {
    const s = await start({ uiMode: 'desktop' });
    expect(s.focused()).toBe('switch-fr');
    s.press('up');
    expect(s.focused()).toBe('servers');
    s.press('up');
    expect(s.focused()).toBe('back');
    sync(() => chooser(s)?.click());
    await settle();
    sync(() => options()[1]?.click());
    await settle();
    expect(chooserName(s)).toBe('Choices for: Spare');
    sync(() => chooser(s)?.click());
    await settle();
    expect(document.activeElement).toBe(options()[1]);
  });

  it('the phone, in French: a sheet with its ✕, the words and the line under the chooser', async () => {
    const s = await start({ uiMode: 'touch', locale: 'fr-FR' });
    expect(chooserName(s)?.replace(/\s/gu, ' ')).toBe('Choix pour : Trial Monday · Backup');
    expect(s.text()).toContain(languagesFr['languages.servers.shared']);
    expect(s.text()).not.toContain(languagesFr['languages.settings.intro']);
    // The first row of the column (05 §4.17 phone frame).
    const first = s.switchOf('Français');
    expect(
      chooser(s)!.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    sync(() => chooser(s)?.click());
    await settle();
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Choix pour');
    expect(s.button('Fermer')).toBeDefined();
    sync(() => options()[1]?.click());
    await settle();
    expect(dialog()).toBeNull();
    expect(plain(s.status()).replace(/\s/gu, ' ')).toBe('Choix de « Spare » affichés.');
  });
});

describe('no chooser (US-68 AC3)', () => {
  const one = saved().filter(({ libraryKey }) => libraryKey === LIBRARY);

  it('two accounts of one server: the page is as with one, Up from Français stays', async () => {
    const s = await start({ saved: one });
    expect(chooser(s)).toBeNull();
    expect(s.text()).not.toContain(languagesEn['languages.servers.shared']);
    expect(s.text()).toContain(languagesEn['languages.settings.intro']);
    s.press('up');
    expect(s.focused()).toBe('switch-fr');
  });

  it('the first-run step, whatever is saved', async () => {
    const s = await start({ settings: false });
    expect(s.heading()).toBe(languagesEn['languages.title']);
    expect(chooser(s)).toBeNull();
  });

  it('a second server saved while the page shows: the chooser joins above the switches', async () => {
    const third: SavedStandIn = {
      nickname: 'Old trial',
      libraryKey: THIRD,
      catalogue: listsCatalogue(),
    };
    const s = await start({ saved: [...one, third] });
    const views = s.accounts?.views;
    if (views === undefined) throw new Error('no accounts');
    const all = views.get();
    sync(() => views.set(all.slice(0, 2)));
    expect(chooser(s)).toBeNull();
    sync(() => views.set(all));
    expect(s.focused()).toBe('switch-fr');
    s.press('up');
    expect(s.focused()).toBe('servers');
  });
});
