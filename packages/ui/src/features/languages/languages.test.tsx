// "What does your family watch?" (US-63a; PRD US-63 AC1–AC12; 05 §4.17): the real shell, focus
// engine, virtualiser and screen over CORE-18b's ContentLanguageService and a library in memory,
// by keys, pointer and touch, in English and French. Placeholders only.
import {
  appError,
  fail,
  type AppError,
  type CatalogueKind,
  type Category,
} from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { componentsEn } from '../../components/messages.en.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor, wordsFor } from '../errors/test-support.ts';
import { languagesEn } from './messages.en.ts';
import { languagesFr } from './messages.fr.ts';
import { LISTS_LATE_MS, LOADING_LINE_MS, SAID_MS, TAB_SELECT_MS } from './languages-model.ts';
import {
  HOME_HEADING,
  LISTS,
  cached,
  category,
  fakeCatalogue,
  listsCatalogue,
  memoryLibrary,
  settle,
  startLanguages,
  stopLanguages,
  sync,
  type FakeCatalogue,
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

const ALL_ON = { fr: true, ar: true, en: true, sub: true };

/** The ticked state of a row: its tick box's `aria-checked`. */
const ticked = (row: HTMLElement): boolean => row.getAttribute('aria-checked') === 'true';

/** The provider answered with an error page (05 §4.14.2: "(503)" in the sentence). */
const DOWN: AppError = appError('PROVIDER_DOWN', 'load-categories', { httpStatus: 503 });

/** A catalogue whose `failing` sections reject with `error` and the others answer LISTS. */
function failingCatalogue(failing: readonly CatalogueKind[], error = DOWN): FakeCatalogue {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockImplementation((kind) =>
    failing.includes(kind)
      ? Promise.reject(fail(error.code, error.op, error))
      : Promise.resolve(cached([...LISTS[kind]])),
  );
  return catalogue;
}

/** Right from Save and continue: the review list's first row. */
function toList(s: Languages): void {
  s.press('right');
  expect(s.focused()).toBe('list-live');
}

describe('arrival and the way out (US-63 AC1, AC7)', () => {
  it('Save and continue has the focus; one OK stores the four switches and opens Home', async () => {
    const s = await startLanguages();
    expect(s.heading()).toBe(languagesEn['languages.title']);
    expect(s.focused()).toBe('save');
    expect(s.service.selection.get()).toBeNull();
    s.press('ok');
    await settle();
    expect(s.heading()).toBe(HOME_HEADING);
    expect(s.shell.context.navigation.depth.get()).toBe(1);
    expect(s.library.source()?.contentLanguages).toEqual(ALL_ON);
    expect(s.service.selection.get()).toEqual(ALL_ON);
  });

  it('Back does the same: it saves, then opens Home; the step never blocks the way', async () => {
    const s = await startLanguages();
    s.press('back');
    await settle();
    expect(s.heading()).toBe(HOME_HEADING);
    expect(s.library.source()?.contentLanguages).toEqual(ALL_ON);
  });

  it('a click on Save and continue saves too, once', async () => {
    const s = await startLanguages({ uiMode: 'desktop' });
    const save = s.button(languagesEn['languages.save']);
    sync(() => save.click());
    sync(() => save.click());
    await settle();
    expect(s.heading()).toBe(HOME_HEADING);
    expect(s.shell.context.navigation.depth.get()).toBe(1);
  });

  it('asks for the three category lists only, never an item list (AGENTS.md rule 5)', async () => {
    const s = await startLanguages();
    const kinds = s.catalogue.categories.mock.calls.map(([kind, o]) => [kind, o?.priority]);
    expect(kinds).toEqual([
      ['live', 'user'],
      ['movie', 'user'],
      ['series', 'user'],
    ]);
    expect(s.catalogue.items).not.toHaveBeenCalled();
  });
});

describe('the choice pane (US-63 AC2, AC6)', () => {
  it('four switches in order, all on, each language in its own words and lang', async () => {
    const s = await startLanguages();
    const switches = [...s.host.querySelectorAll('[role="switch"]')];
    expect(switches.map((each) => each.textContent)).toEqual([
      'FrançaisOn',
      'العربيةOn',
      'EnglishOn',
      'SubtitledOn',
    ]);
    expect(switches.map((each) => each.querySelector('[lang]')?.getAttribute('lang'))).toEqual([
      'fr',
      'ar',
      'en',
      undefined,
    ]);
    expect(s.status()).toBe(languagesEn['languages.status.all']);
  });

  it('Français off unticks the rows only it ticked, says how many for 4 s, and is stored', async () => {
    const s = await startLanguages();
    expect(s.tabs()).toEqual(['Live3/4', 'Movies3/3', 'Series1/2']);
    sync(() => s.switchOf('Français').click());
    await settle();
    expect(s.switchOf('Français').getAttribute('aria-checked')).toBe('false');
    // FR | News and FR | Films: one live, one film.
    expect(s.status()).toBe('⁨Français⁩ off · 2 categories unticked');
    expect(s.tabs()).toEqual(['Live2/4', 'Movies2/3', 'Series1/2']);
    expect(ticked(s.row('FR | News'))).toBe(false);
    // The group is the classifier's: the row stays under Your languages.
    expect(s.groups()[0]).toBe('Your languages · 2');
    expect(s.library.source()?.contentLanguages).toEqual({ ...ALL_ON, fr: false });
    s.clock.advance(SAID_MS);
    // Each name in its own isolate (FSI … PDI), so العربية keeps the comma after it.
    expect(s.status()).toBe(
      '⁨العربية⁩, ⁨English⁩ and ⁨Subtitled⁩ on: every category in these languages, plus the “Not sure” ones.',
    );
    sync(() => s.switchOf('Français').click());
    await settle();
    expect(s.status()).toBe('⁨Français⁩ on · 2 categories ticked');
    expect(s.tabs()[0]).toBe('Live3/4');
  });

  it('all four off is allowed and says what stays', async () => {
    const s = await startLanguages();
    for (const name of ['Français', 'العربية', 'English', 'Subtitled']) {
      sync(() => s.switchOf(name).click());
      await settle();
    }
    s.clock.advance(SAID_MS);
    expect(s.status()).toBe(languagesEn['languages.status.none']);
    expect(s.tabs()).toEqual(['Live1/4', 'Movies1/3', 'Series0/2']);
    s.press('ok');
    await settle();
    expect(s.library.source()?.contentLanguages).toEqual({
      fr: false,
      ar: false,
      en: false,
      sub: false,
    });
  });

  it('a switch the device can’t keep goes back and says so', async () => {
    const library = memoryLibrary();
    const s = await startLanguages({ library });
    library.failWrites(true);
    sync(() => s.switchOf('English').click());
    await settle();
    expect(s.switchOf('English').getAttribute('aria-checked')).toBe('true');
    expect(s.text()).toContain(languagesEn['languages.unsaved']);
    expect(s.tabs()[2]).toBe('Series1/2');
  });
});

describe('the review list (US-63 AC5, AC6)', () => {
  it('groups with counts, chips, the adult line at the end; empty groups aren’t shown', async () => {
    const s = await startLanguages();
    expect(s.selectedTab()).toBe('Live3/4');
    expect(s.groups()).toEqual(['Your languages · 2', 'Not sure · 1', 'Other languages · 1']);
    expect(s.rows().map((row) => row.textContent)).toEqual([
      'FR | NewsshownFRFrench',
      'Tunisia تونسshownARArabic',
      'Sportsshown',
      'DE | Newshidden',
    ]);
    expect(s.text()).toContain(languagesEn['languages.adult']);
    sync(() => s.button('Series1/2').click());
    expect(s.groups()).toEqual(['Your languages · 1', 'Other languages · 1']);
  });

  it('OK on a row unticks it and marks it; OK again is automatic once more', async () => {
    const s = await startLanguages();
    toList(s);
    expect(s.index()).toBe(1);
    s.press('ok');
    await settle();
    const news = s.row('FR | News');
    expect(ticked(news)).toBe(false);
    expect(news.textContent).toContain('Changed by you');
    expect(s.tabs()[0]).toBe('Live2/4');
    expect(s.library.overrides().get('live:101')).toBe('hide');
    // Ticking never moves a row: the focus stays put.
    expect(s.focused()).toBe('list-live');
    expect(s.index()).toBe(1);
    s.press('ok');
    await settle();
    expect(ticked(s.row('FR | News'))).toBe(true);
    expect(s.row('FR | News').textContent).not.toContain('Changed by you');
    expect(s.library.overrides().has('live:101')).toBe(false);
    expect(s.tabs()[0]).toBe('Live3/4');
  });

  it('a row changed by hand doesn’t follow the switches', async () => {
    const s = await startLanguages({ uiMode: 'desktop' });
    sync(() => s.row('Tunisia تونس').click());
    await settle();
    expect(ticked(s.row('Tunisia تونس'))).toBe(false);
    sync(() => s.switchOf('العربية').click());
    await settle();
    sync(() => s.switchOf('العربية').click());
    await settle();
    expect(ticked(s.row('Tunisia تونس'))).toBe(false);
    expect(s.row('Tunisia تونس').textContent).toContain('Changed by you');
  });

  it('a revalidated list with changes is read again; new categories take their group', async () => {
    const catalogue = listsCatalogue();
    const s = await startLanguages({ catalogue });
    catalogue.categories.mockResolvedValue(
      cached([...LISTS.live, category('live', '105', 'AR | Kids', ['ar'])]),
    );
    catalogue.revalidate({ ref: { store: 'categories', kind: 'live' }, changed: true });
    catalogue.revalidate({ ref: { store: 'categories', kind: 'movie' }, changed: false });
    await settle();
    expect(catalogue.categories).toHaveBeenCalledTimes(4);
    expect(s.groups()[0]).toBe('Your languages · 3');
    expect(s.tabs()[0]).toBe('Live4/5');
  });
});

describe('the focus map (05 §4.17, §5.3)', () => {
  it('Down steps over a group header; Up from the first row reaches the tabs; no wrapping', async () => {
    const s = await startLanguages();
    toList(s);
    s.press('down');
    expect(s.index()).toBe(2);
    // Index 3 is "Not sure · 1".
    s.press('down');
    expect(s.index()).toBe(4);
    s.press('down');
    expect(s.index()).toBe(6);
    // The last row: the closing line isn't a stop.
    s.press('down');
    expect(s.focused()).toBe('list-live');
    expect(s.index()).toBe(6);
    s.press('up');
    s.press('up');
    s.press('up');
    expect(s.index()).toBe(1);
    s.press('up');
    expect(s.focused()).toBe('tab-live');
    s.press('down');
    expect(s.focused()).toBe('list-live');
  });

  it('Left and Back from the review pane go back to the control the focus came from', async () => {
    const s = await startLanguages();
    s.press('up');
    expect(s.focused()).toBe('switch-sub');
    s.press('right');
    expect(s.focused()).toBe('list-live');
    s.press('left');
    expect(s.focused()).toBe('switch-sub');
    s.press('right');
    s.press('back');
    expect(s.focused()).toBe('switch-sub');
    expect(s.heading()).toBe(languagesEn['languages.title']);
    // Down from Subtitled: Save and continue.
    s.press('down');
    expect(s.focused()).toBe('save');
  });

  it('a tab is selected 350 ms after a key lands on it; the list keeps each section’s row', async () => {
    const s = await startLanguages();
    toList(s);
    s.press('down');
    s.press('up');
    s.press('up');
    expect(s.focused()).toBe('tab-live');
    s.press('right');
    expect(s.focused()).toBe('tab-movie');
    s.clock.advance(TAB_SELECT_MS - 1);
    expect(s.selectedTab()).toBe('Live3/4');
    s.clock.advance(1);
    expect(s.selectedTab()).toBe('Movies3/3');
    expect(s.rows()[0]?.textContent).toContain('FR | Films');
    // Moving on before 350 ms selects nothing.
    s.press('right');
    s.press('left');
    s.clock.advance(400);
    expect(s.selectedTab()).toBe('Movies3/3');
    s.press('down');
    expect(s.focused()).toBe('list-movie');
    expect(s.index()).toBe(1);
  });

  it('the pointer: a click on a tab selects at once, a click on a row toggles it', async () => {
    const s = await startLanguages({ uiMode: 'desktop' });
    sync(() => s.button('Movies3/3').click());
    expect(s.selectedTab()).toBe('Movies3/3');
    sync(() => s.row('Kids').click());
    await settle();
    expect(ticked(s.row('Kids'))).toBe(false);
    expect(s.tabs()[1]).toBe('Movies2/3');
  });
});

describe('states (05 §4.17, §4.14, §4.15)', () => {
  it('while the lists load: skeleton rows, “Loading categories…” after 500 ms, “–” counts; Save works', async () => {
    const s = await startLanguages({ catalogue: fakeCatalogue() });
    expect(s.tabs()).toEqual(['Live–', 'Movies–', 'Series–']);
    expect(s.rows()).toHaveLength(0);
    expect(s.host.querySelector('main ul [aria-hidden="true"], main ul li')).not.toBeNull();
    s.clock.advance(LOADING_LINE_MS - 1);
    expect(s.text()).not.toContain(languagesEn['languages.loading']);
    s.clock.advance(1);
    expect(s.text()).toContain(languagesEn['languages.loading']);
    expect(s.focused()).toBe('save');
    s.press('ok');
    await settle();
    expect(s.heading()).toBe(HOME_HEADING);
    expect(s.library.source()?.contentLanguages).toEqual(ALL_ON);
  });

  it('a section that failed: US-51a’s panel and Details, Try again reached with Right and from its tab', async () => {
    const catalogue = failingCatalogue(['live']);
    const s = await startLanguages({ catalogue });
    expect(s.tabs()).toEqual(['Live–', 'Movies3/3', 'Series1/2']);
    // The error table's words (US-51a), the section naming what failed: "(503)" in the sentence.
    const words = wordsFor(DOWN, {}, 'en', languagesEn['languages.failed.live']);
    expect(words.title).toBe(languagesEn['languages.failed.live']);
    expect(s.text()).toContain(words.title);
    expect(s.text()).toContain(words.sentence);
    expect(s.text()).toContain('(503)');
    expect(s.text()).not.toContain(languagesEn['languages.failed.late']);
    // One section failed: the status line keeps its words.
    expect(s.status()).toBe(languagesEn['languages.status.all']);
    // Right from the choice pane: Try again. Up: the tabs; Down from the tab: Try again.
    s.press('right');
    expect(s.focused()).toBe('retry');
    s.press('up');
    expect(s.focused()).toBe('tab-live');
    s.press('down');
    expect(s.focused()).toBe('retry');
    // Details: the code, the operation and the status, never an address (05 §4.14.1).
    s.press('right');
    expect(s.focused()).toBe('panel.details');
    s.press('ok');
    s.press('ok', 'up');
    expect(s.text()).toContain('PROVIDER_DOWN · load-categories · HTTP 503');
    expect(s.text()).not.toContain('provider.example');
    s.press('left');
    expect(s.focused()).toBe('retry');
    catalogue.categories.mockImplementation((kind) => Promise.resolve(cached([...LISTS[kind]])));
    s.press('ok');
    await settle();
    expect(s.tabs()[0]).toBe('Live3/4');
    expect(s.rows()).toHaveLength(4);
  });

  it('a refused account, in French: the table’s own title and sentence, and Try again alone', async () => {
    const refused = appError('AUTH_REFUSED', 'load-categories');
    const s = await startLanguages({
      catalogue: failingCatalogue(['live'], refused),
      locale: 'fr-FR',
    });
    // The account's title says more than the section's (US-51a: no subject for it).
    const words = wordsFor(refused, {}, 'fr', languagesFr['languages.failed.live']);
    expect(words.title).not.toBe(languagesFr['languages.failed.live']);
    expect(s.text()).toContain(words.title);
    expect(s.text()).toContain(words.sentence);
    // The step can only ask again: Replace, Switch account and Check the account are left out.
    expect(s.button(labelFor('retry', 'fr'))).toBeDefined();
    expect(() => s.button(labelFor('replace', 'fr'))).toThrow();
    expect(() => s.button(labelFor('check-account', 'fr'))).toThrow();
    s.press('right');
    expect(s.focused()).toBe('retry');
  });

  it('no list after 10 s: AC11’s line and the step’s own panel; Try again brings every failed one', async () => {
    // The three requests never answer.
    const catalogue = fakeCatalogue();
    const s = await startLanguages({ catalogue });
    s.clock.advance(LISTS_LATE_MS - 1);
    expect(s.status()).toBe(languagesEn['languages.status.all']);
    s.clock.advance(1);
    expect(s.status()).toBe(languagesEn['languages.status.failed']);
    expect(s.text()).toContain(languagesEn['languages.failed.live']);
    // No AppError: not the error table's words, and nothing behind Details.
    expect(s.text()).toContain(languagesEn['languages.failed.late']);
    expect(() => s.button(componentsEn['components.details'])).toThrow();
    s.press('right');
    expect(s.focused()).toBe('retry');
    s.press('up');
    expect(s.focused()).toBe('tab-live');
    s.press('down');
    expect(s.focused()).toBe('retry');
    catalogue.categories.mockImplementation((kind) => Promise.resolve(cached([...LISTS[kind]])));
    sync(() => s.button(languagesEn['languages.retry']).click());
    await settle();
    expect(catalogue.categories).toHaveBeenCalledTimes(6);
    expect(s.tabs()).toEqual(['Live3/4', 'Movies3/3', 'Series1/2']);
    expect(s.status()).toBe(languagesEn['languages.status.all']);
  });

  it('a late section, in French: the step’s own words and Réessayer', async () => {
    const s = await startLanguages({ catalogue: fakeCatalogue(), locale: 'fr-FR' });
    s.clock.advance(LISTS_LATE_MS);
    expect(s.text()).toContain(languagesFr['languages.failed.live']);
    expect(s.text()).toContain(languagesFr['languages.failed.late']);
    expect(s.button(languagesFr['languages.retry'])).toBeDefined();
  });

  it('every list failed at once: AC11’s line straight away', async () => {
    const s = await startLanguages({ catalogue: failingCatalogue(['live', 'movie', 'series']) });
    expect(s.status()).toBe(languagesEn['languages.status.failed']);
    expect(s.text()).toContain(languagesEn['languages.failed.live']);
  });

  it('a section the provider has no categories in says so, with 0/0', async () => {
    const empty: Record<CatalogueKind, readonly Category[]> = { ...LISTS, series: [] };
    const s = await startLanguages({ catalogue: listsCatalogue(empty) });
    expect(s.tabs()[2]).toBe('Series0/0');
    sync(() => s.button('Series0/0').click());
    expect(s.text()).toContain(languagesEn['languages.empty.series']);
    expect(s.text()).not.toContain(languagesEn['languages.adult']);
  });
});

describe('touch and French', () => {
  it('the phone: one column, Save and continue in the bar, a tap toggles a row, Back saves', async () => {
    const s = await startLanguages({ uiMode: 'touch' });
    expect(s.host.querySelector('[role="tablist"]')).not.toBeNull();
    sync(() => s.row('Sports').click());
    await settle();
    expect(ticked(s.row('Sports'))).toBe(false);
    // Back from the review list is Save and continue on the phone.
    sync(() => s.row('Sports').focus());
    s.press('back');
    await settle();
    expect(s.heading()).toBe(HOME_HEADING);
    expect(s.library.source()?.contentLanguages).toEqual(ALL_ON);
    expect(s.library.overrides().get('live:103')).toBe('hide');
  });

  it('speaks French: the title, the switches, the tabs and the groups', async () => {
    const s = await startLanguages({ locale: 'fr-FR' });
    expect(s.heading()).toBe(languagesFr['languages.title']);
    expect(s.tabs()).toEqual(['TV en direct3/4', 'Films3/3', 'Séries1/2']);
    expect(s.switchOf('Sous-titré').textContent).toBe('Sous-titréActivé');
    expect(s.groups()[0]).toBe('Vos langues · 2');
    expect(s.button(languagesFr['languages.save'])).toBeDefined();
    sync(() => s.switchOf('Français').click());
    await settle();
    expect(s.status()).toBe('⁨Français⁩ désactivé · 2 catégories décochées');
  });
});
