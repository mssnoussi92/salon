// Movies' and Series' category options (US-63b; US-48 AC1–AC3; 05 §4.7, §4.16, §5.8): ⋯ after
// Sort ▾ in the toolbar (keys, the mouse) and at the end of the phone's Category ▾ line, a right
// click on a rail category, a long press in the phone's category sheet; Hide this category writes
// the override through CORE-18b's ContentLanguageService and selects the next category; with every
// category hidden, Content languages leads to Settings (05 §4.15.2). The real shell, focus engine
// and virtualiser; placeholders only. The phone header's boxes: browse-layout.browser.test.tsx.
import { createContentLanguageService, type ContentLanguageService } from '@salon/core/app';
import type { Category } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { LONG_PRESS_MS } from '../home/long-press.ts';
import { languagesEn } from '../languages/messages.en.ts';
import { LIBRARY, memoryLibrary, type MemoryLibrary } from '../languages/test-support.tsx';
import { manualClock } from '../player/test-support.tsx';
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
    `main button[aria-label="${languagesEn['languages.options']}"]`,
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

describe('keys: ⋯ after Sort ▾ (05 §4.7, §5.4)', () => {
  it('from the grid, Up then Right; Hide this category hides it and selects the next', async () => {
    const { b, prefs } = await start({ uiMode: 'tv' });
    b.press('ok');
    await settle();
    expect(b.focused()).toBe('grid-100-provider');
    b.press('up');
    b.press('right');
    expect(b.focused()).toBe('options');
    b.press('ok');
    await settle();
    expect(menuTitle()).toBe('Category 1');
    expect(menuItems()).toEqual([
      languagesEn['languages.options.hide'],
      languagesEn['languages.options.cancel'],
    ]);
    b.press('ok');
    await settle();
    expect(dialog()).toBeNull();
    expect(prefs.overrides().get('movie:100')).toBe('hide');
    expect(names(b)).toEqual(['Category 2', 'Category 3']);
    expect(selected(b)).toBe('Category 2');
    expect(b.catalogue.items).toHaveBeenLastCalledWith('movie', '101', expect.anything());
    expect(b.text()).toContain(languagesEn['languages.options.hidden']('Category 1'));
  });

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
    sync(() => options(b)?.click());
    await settle();
    sync(() => menuItem(languagesEn['languages.options.hide']).click());
    await settle();
    expect(names(b)).toEqual(['Category 1']);
    expect(selected(b)).toBe('Category 1');
  });
});

describe('touch (05 §5.8)', () => {
  it('⋯ at the end of the Category ▾ line; a long press in the sheet opens a category’s options', async () => {
    const { b, prefs } = await start({ uiMode: 'touch' });
    expect(options(b)).not.toBeNull();
    // On Category ▾'s line, not the count's (US-63b review: there it cut the count and Sort ▾).
    const line = options(b)?.parentElement?.parentElement;
    expect(line?.textContent).toContain(browseEn['browse.category']);
    expect(line?.textContent).not.toContain(browseEn['browse.sort']);
    const category = [...b.host.querySelectorAll('main button[aria-haspopup="menu"]')][0];
    sync(() => (category as HTMLButtonElement).click());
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

  it('keys on the two-line header (a narrow window): Right from Category ▾ to ⋯, Down to Sort ▾', async () => {
    const { b } = await start({ uiMode: 'touch' });
    // The screen's scope, from what has the focus on arrival.
    const scope = b.engine.focused.get()?.id.split('/')[0] ?? '';
    sync(() => b.engine.focus(`${scope}/category`));
    expect(b.focused()).toBe('category');
    b.press('right');
    expect(b.focused()).toBe('options');
    b.press('down');
    expect(b.focused()).toBe('sort');
    // Up comes back to the line's last focus.
    b.press('up');
    expect(b.focused()).toBe('options');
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
