// Settings → Content languages (US-63b; PRD US-63 AC10; 05 §4.12.1, §4.16, §4.17): the step's
// screen in its Settings variant at `#/settings/languages`, opened from a stand-in Settings, over
// CORE-18b's ContentLanguageService and a library in memory; by keys, pointer and touch, in English
// and French. Placeholders only.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { SAID_MS } from './languages-model.ts';
import { languagesEn } from './messages.en.ts';
import { languagesFr } from './messages.fr.ts';
import {
  LISTS,
  SETTINGS_HEADING,
  memoryLibrary,
  settle,
  startLanguages,
  stopLanguages,
  sync,
  type Languages,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom(1920, 1080);
});
afterEach(() => {
  stopLanguages();
  dom.restore();
});

const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');

/** The reset button's state: `aria-disabled` keeps it focusable (05 §2.8). */
const disabled = (button: HTMLElement): boolean => button.getAttribute('aria-disabled') === 'true';

/** Down from Français to Reset to automatic, under the status line. */
function toReset(s: Languages): void {
  for (let i = 0; i < 4; i += 1) s.press('down');
  expect(s.focused()).toBe('reset');
}

describe('arrival (US-63 AC10; 05 §4.17 Settings)', () => {
  it('opens on Français under its title; no Save, no ‹ Back on TV; nothing to reset', async () => {
    const s = await startLanguages({ settings: true });
    expect(s.heading()).toBe(languagesEn['languages.settings.title']);
    expect(s.text()).toContain(languagesEn['languages.settings.intro']);
    expect(s.text()).not.toContain(languagesEn['languages.title']);
    expect(s.focused()).toBe('switch-fr');
    expect(() => s.button(languagesEn['languages.save'])).toThrow();
    expect(() => s.button(languagesEn['languages.back'])).toThrow();
    const reset = s.button(languagesEn['languages.reset']);
    expect(disabled(reset)).toBe(true);
    expect(s.text()).toContain(languagesEn['languages.reset.none']);
    expect(s.tabs()).toEqual(['Live3/4', 'Movies3/3', 'Series1/2']);
  });

  it('a switch applies at once and is stored; nothing else is written on the way out', async () => {
    const s = await startLanguages({ settings: true });
    s.press('ok');
    await settle();
    expect(s.service.selection.get()).toEqual({ fr: false, ar: true, en: true, sub: true });
    expect(s.library.source()?.contentLanguages).toEqual({
      fr: false,
      ar: true,
      en: true,
      sub: true,
    });
    s.press('back');
    await settle();
    expect(s.heading()).toBe(SETTINGS_HEADING);
  });
});

describe('Back (05 §5.2 rows 6 and 8)', () => {
  it('from the review list to the choice pane, then to Settings; no switch is recorded', async () => {
    const s = await startLanguages({ settings: true });
    s.press('right');
    expect(s.focused()).toBe('list-live');
    s.press('back');
    expect(s.focused()).toBe('switch-fr');
    s.press('back');
    await settle();
    expect(s.heading()).toBe(SETTINGS_HEADING);
    expect(s.library.source()).toBeUndefined();
  });

  it('the pointer: ‹ Back above the title, reached with Up from Français, opens Settings', async () => {
    const s = await startLanguages({ settings: true, uiMode: 'desktop' });
    s.press('up');
    expect(s.focused()).toBe('back');
    s.press('down');
    expect(s.focused()).toBe('switch-fr');
    sync(() => s.button(languagesEn['languages.back']).click());
    await settle();
    expect(s.heading()).toBe(SETTINGS_HEADING);
  });
});

describe('Reset to automatic (US-63 AC10; 05 §4.16)', () => {
  it('counts the hand choices; the dialog opens on Cancel, which keeps them', async () => {
    const s = await startLanguages({ settings: true });
    s.press('right');
    // Live's first row: FR | News, ticked by Français.
    s.press('ok');
    await settle();
    expect(s.library.overrides().get('live:101')).toBe('hide');
    s.press('left');
    toReset(s);
    const reset = s.button(languagesEn['languages.reset']);
    expect(disabled(reset)).toBe(false);
    expect(s.text()).toContain('1 category changed by you');
    expect(s.text()).not.toContain(languagesEn['languages.reset.none']);
    s.press('ok');
    await settle();
    expect(dialog()?.querySelector('h2')?.textContent).toBe(languagesEn['languages.reset.title']);
    expect(dialog()?.textContent).toContain(languagesEn['languages.reset.sentence'](1));
    expect(s.focused()).toBe('languages-reset.cancel');
    s.press('ok');
    await settle();
    expect(dialog()).toBeNull();
    expect(s.focused()).toBe('reset');
    expect(s.library.overrides().get('live:101')).toBe('hide');
  });

  it('confirmed: the rows follow the switches again, the switches stay, the status says how many', async () => {
    const s = await startLanguages({ settings: true });
    await s.service.setSelection({ fr: true, ar: false, en: true, sub: true });
    await s.service.setShown('live', LISTS.live[2]!, false);
    await s.service.setShown('movie', LISTS.movie[1]!, false);
    await settle();
    expect(s.text()).toContain('2 categories changed by you');
    toReset(s);
    s.press('ok');
    await settle();
    s.press('right');
    expect(s.focused()).toBe('languages-reset.confirm');
    s.press('ok');
    await settle();
    expect(dialog()).toBeNull();
    expect(s.library.overrides().size).toBe(0);
    expect(s.service.selection.get()).toEqual({ fr: true, ar: false, en: true, sub: true });
    expect(s.status()).toBe('2 categories back to automatic');
    expect(s.focused()).toBe('reset');
    expect(disabled(s.button(languagesEn['languages.reset']))).toBe(true);
    sync(() => s.clock.advance(SAID_MS));
    expect(s.status()).not.toContain('back to automatic');
  });

  it('a reset the device can’t keep: the hand choices come back and a toast says so', async () => {
    const library = memoryLibrary();
    const s = await startLanguages({ settings: true, uiMode: 'desktop', library });
    await s.service.setShown('series', LISTS.series[0]!, false);
    await settle();
    library.failWrites(true);
    sync(() => s.button(languagesEn['languages.reset']).click());
    await settle();
    sync(() => s.button(languagesEn['languages.reset.confirm']).click());
    await settle();
    expect(s.text()).toContain('1 category changed by you');
    expect(document.body.textContent).toContain(languagesEn['languages.unsaved']);
  });

  it('a click on the disabled button opens nothing', async () => {
    const s = await startLanguages({ settings: true, uiMode: 'desktop' });
    sync(() => s.button(languagesEn['languages.reset']).click());
    await settle();
    expect(dialog()).toBeNull();
  });
});

describe('touch and French', () => {
  it('the phone: ‹ Back and the title, Reset after the list, Back from the list opens Settings', async () => {
    const s = await startLanguages({ settings: true, uiMode: 'touch' });
    expect(s.heading()).toBe(languagesEn['languages.settings.title']);
    const back = s.button(languagesEn['languages.back']);
    const reset = s.button(languagesEn['languages.reset']);
    const list = s.host.querySelector('[role="tablist"]');
    expect(list).not.toBeNull();
    // After the review list, in document order.
    expect(list!.compareDocumentPosition(reset) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(back.compareDocumentPosition(list!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    sync(() => s.row('Sports').focus());
    s.press('back');
    await settle();
    expect(s.heading()).toBe(SETTINGS_HEADING);
  });

  it('speaks French: the title, Reset and its hint, the dialog', async () => {
    const s = await startLanguages({ settings: true, locale: 'fr-FR' });
    expect(s.heading()).toBe(languagesFr['languages.settings.title']);
    expect(s.text()).toContain(languagesFr['languages.reset.none']);
    await s.service.setShown('live', LISTS.live[0]!, false);
    await settle();
    expect(s.text()).toContain('1 catégorie modifiée par vous');
    toReset(s);
    s.press('ok');
    await settle();
    expect(dialog()?.querySelector('h2')?.textContent).toBe(languagesFr['languages.reset.title']);
    expect(s.button(languagesFr['languages.reset.confirm'])).toBeDefined();
  });
});
