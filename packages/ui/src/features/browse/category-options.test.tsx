// Movies' and Series' category options (US-63b; US-48 AC1–AC3; 05 §4.7, §4.16, §5.8): the group
// that the TV's accounts' sheet has, ⋯ after Sort ▾ on the laptop, the Hide row of the title line's ⋯ on touch, a right click on a rail
// category, a long press in the phone's whole list; Hide this category writes
// the override through CORE-18b's ContentLanguageService and selects the next category; with every
// category hidden, Content languages leads to Settings (05 §4.15.2). The real shell, focus engine
// and virtualiser; placeholders only.
import { createContentLanguageService, type ContentLanguageService } from '@salon/core/app';
import type { Category } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { LONG_PRESS_MS } from '../home/long-press.ts';
import { languagesEn } from '../languages/messages.en.ts';
import { LIBRARY, memoryLibrary, type MemoryLibrary } from '../languages/test-support.tsx';
import { manualClock } from '../player/test-support.tsx';
import { liveEn } from '../live/messages.en.ts';
import { SERIES } from './index.ts';
import { browseEn } from './messages.en.ts';
import { browseFr } from './messages.fr.ts';
import {
  LANGUAGES_HEADING,
  cached,
  categories,
  fakeCatalogue,
  films,
  settle,
  startBrowse,
  stopBrowses,
  sync,
  type Browse,
  type BrowseOptions,
  type FakeCatalogue,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  dom.restore();
});

const LOG = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function lists(cats: readonly Category[] = categories(3)): FakeCatalogue {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached([...cats]));
  catalogue.items.mockResolvedValue(cached(films(4)));
  return catalogue;
}

const names = (b: Browse): string[] => b.rows().map((row) => row.textContent ?? '');
const selected = (b: Browse): string | undefined =>
  b.host.querySelector('main nav [aria-current="true"]')?.textContent ?? undefined;
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const menuTitle = (): string | undefined =>
  document.querySelector('[role="dialog"] h2')?.textContent ?? undefined;
const menuItems = (): string[] =>
  [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent ?? '');
const menuItem = (text: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === text,
  );
  if (found === undefined) throw new Error(`no "${text}" in the menu`);
  return found;
};
const options = (b: Browse): HTMLButtonElement | null =>
  b.host.querySelector<HTMLButtonElement>(
    `button[aria-label="${languagesEn['languages.options']}"]`,
  );

/** A finger on `target` (touch), as the browser sends it. */
function touch(type: string, target: Element): void {
  sync(() =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerType: 'touch',
        isPrimary: true,
        pointerId: 7,
        button: 0,
        clientX: 20,
        clientY: 20,
      }),
    ),
  );
}

interface Setup {
  readonly b: Browse;
  readonly languages: ContentLanguageService;
  readonly prefs: MemoryLibrary;
}

async function start(options: BrowseOptions = {}): Promise<Setup> {
  const prefs = memoryLibrary();
  const languages = createContentLanguageService({
    active: writable({ libraryKey: LIBRARY }),
    library: prefs,
    catalogue: fakeCatalogue(),
    clock: manualClock(),
    log: LOG,
  });
  await languages.ready();
  const b = await startBrowse({ catalogue: lists(), languages, ...options });
  return { b, languages, prefs };
}

describe('the TV: in the accounts’ sheet (J3; 05 §4.4, §4.7)', () => {
  it('Hide this category hides the open one, selects the next, says so', async () => {
    const { b, prefs } = await start({ uiMode: 'tv' });
    expect(options(b)).toBeNull();
    expect(b.choices()?.heading).toContain('Category 1');
    expect(b.choices()?.rows.map(({ id, label }) => [id, label])).toEqual([
      ['sort', browseEn['browse.sort.title']],
      ['hide', languagesEn['languages.options.hide']],
    ]);
    await b.pick('hide');
    expect(prefs.overrides().get('movie:100')).toBe('hide');
    expect(names(b)).toEqual(['Category 2', 'Category 3']);
    expect(selected(b)).toBe('Category 2');
    expect(b.choices()?.heading).toContain('Category 2');
    expect(b.catalogue.items).toHaveBeenLastCalledWith('movie', '101', expect.anything());
    expect(b.text()).toContain(languagesEn['languages.options.hidden']('Category 1'));
    expect(b.host.contains(document.activeElement)).toBe(true);
  });
});

describe('the laptop’s ⋯ (05 §4.7)', () => {
  it('Series writes its own section’s override', async () => {
    const { b, prefs } = await start({
      uiMode: 'desktop',
      sections: [SERIES],
      catalogue: lists(categories(2, 'series')),
    });
    sync(() => options(b)?.click());
    await settle();
    sync(() => menuItem(languagesEn['languages.options.hide']).click());
    await settle();
    expect(prefs.overrides().get('series:100')).toBe('hide');
    expect(names(b)).toEqual(['Category 2']);
  });
});

describe('the mouse (05 §4.16)', () => {
  it('a right click on a rail category opens its options; the selection stays', async () => {
    const { b, prefs } = await start();
    const row = b.rows()[2];
    if (row === undefined) throw new Error('no third category');
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    sync(() => void row.dispatchEvent(event));
    await settle();
    expect(event.defaultPrevented).toBe(true);
    expect(menuTitle()).toBe('Category 3');
    sync(() => menuItem(languagesEn['languages.options.hide']).click());
    await settle();
    expect(prefs.overrides().get('movie:102')).toBe('hide');
    expect(names(b)).toEqual(['Category 1', 'Category 2']);
    expect(selected(b)).toBe('Category 1');
  });

  it('the last category hidden: the previous one is selected', async () => {
    const { b } = await start({ catalogue: lists(categories(2)) });
    sync(() => b.rows()[1]?.click());
    await settle();
    expect(selected(b)).toBe('Category 2');
    sync(() => options(b)?.click());
    await settle();
    sync(() => menuItem(languagesEn['languages.options.hide']).click());
    await settle();
    expect(names(b)).toEqual(['Category 1']);
    expect(selected(b)).toBe('Category 1');
  });
});

describe('touch (05 §5.8)', () => {
  it('⋯ hides the open category; the next one opens', async () => {
    const { b, prefs } = await start({ uiMode: 'touch' });
    await b.more(languagesEn['languages.options.hide']);
    await settle();
    expect(dialog()).toBeNull();
    expect(prefs.overrides().get('movie:100')).toBe('hide');
    expect(b.heading()).toContain('Category 2');
  });

  it('a long press in the whole list opens a category’s options', async () => {
    const { b, prefs } = await start({ uiMode: 'touch' });
    sync(() => b.button(liveEn['live.category.all']).click());
    await settle();
    const row = b.rows()[1];
    if (row === undefined) throw new Error('no second category in the sheet');
    touch('pointerdown', row);
    sync(() => b.clock.advance(LONG_PRESS_MS));
    await settle();
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(menuTitle()).toBe('Category 2');
    expect(menuItems()).toEqual([languagesEn['languages.options.hide']]);
    touch('pointerup', row);
    sync(() => document.body.click());
    const hide = menuItem(languagesEn['languages.options.hide']);
    touch('pointerdown', hide);
    sync(() => hide.click());
    await settle();
    expect(prefs.overrides().get('movie:101')).toBe('hide');
  });
});

describe('every category hidden (05 §4.15.2)', () => {
  it('says so, with one action: Content languages, which opens Settings → Content languages', async () => {
    const { b, languages } = await start({ catalogue: lists(categories(1)) });
    await languages.setShown('movie', categories(1)[0]!, false);
    await settle();
    expect(b.text()).toContain(browseEn['browse.hidden']);
    expect(options(b)).toBeNull();
    sync(() => b.button(browseEn['browse.hidden.action']).click());
    await settle();
    expect(b.host.querySelector('main h1')?.textContent).toBe(LANGUAGES_HEADING);
  });

  it('in French', async () => {
    const { b, languages } = await start({ catalogue: lists(categories(1)), locale: 'fr-FR' });
    await languages.setShown('movie', categories(1)[0]!, false);
    await settle();
    expect(b.button(browseFr['browse.hidden.action'])).toBeDefined();
  });
});
