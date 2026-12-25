// Live TV's category options (US-63b; US-48 AC1–AC3; 05 §4.6, §4.16, §5.8): ⋯ Category options in
// the TV's toolbar, on a category's row on the laptop and in the phone's title line, a right click on
// a rail category, a long press in the phone's category sheet; Hide this category writes the override through
// CORE-18b's ContentLanguageService, selects the next category and says where it comes back.
// Favourites has none. The real shell, focus engine and virtualiser; placeholders only.
import { createContentLanguageService, type ContentLanguageService } from '@salon/core/app';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { LONG_PRESS_MS } from '../home/long-press.ts';
import { headerEn } from '../../shell/header/messages.en.ts';
import { languagesEn } from '../languages/messages.en.ts';
import { languagesFr } from '../languages/messages.fr.ts';
import { LIBRARY, memoryLibrary, type MemoryLibrary } from '../languages/test-support.tsx';
import { manualClock } from '../player/test-support.tsx';
import { liveEn } from './messages.en.ts';
import {
  cached,
  categories,
  channels,
  fakeCatalogue,
  fakeLibraryStore,
  favourite,
  settle,
  startLive,
  stopLive,
  sync,
  type FakeCatalogue,
  type Live,
  type LiveOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopLive();
  dom.restore();
});

const LOG = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Three categories, five channels in each. */
function standard(catalogue: FakeCatalogue): void {
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(cached(channels(5)));
}

const railRows = (l: Live): string[] =>
  [...l.host.querySelectorAll<HTMLElement>('main nav [data-focus-index]')].map(
    (row) => row.textContent ?? '',
  );
const selectedCategory = (l: Live): string | undefined =>
  l.host.querySelector('main nav [aria-current="true"]')?.textContent ?? undefined;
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
const options = (l: Live): HTMLButtonElement | null =>
  l.host.querySelector<HTMLButtonElement>(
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

/** A mouse's right click on `target`: the browser's `contextmenu`, cancellable. */
function rightClick(target: Element): MouseEvent {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
  sync(() => void target.dispatchEvent(event));
  return event;
}

interface Setup {
  readonly l: Live;
  readonly languages: ContentLanguageService;
  readonly prefs: MemoryLibrary;
}

/** Live TV over the real ContentLanguageService (a library in memory). */
async function start(options: LiveOptions = {}): Promise<Setup> {
  const prefs = memoryLibrary();
  const languages = createContentLanguageService({
    active: writable({ libraryKey: LIBRARY }),
    library: prefs,
    catalogue: fakeCatalogue(),
    clock: manualClock(),
    log: LOG,
  });
  await languages.ready();
  const l = await startLive({ setup: standard, languages, ...options });
  return { l, languages, prefs };
}

describe('keys: ⋯ in the toolbar (05 §4.6, §5.4)', () => {
  it('Up from the first row reaches ⋯; Hide this category hides it, selects the next, says so', async () => {
    const { l, prefs } = await start({ uiMode: 'tv' });
    expect(l.focused()).toBe('channels-100');
    l.press('up');
    expect(l.focused()).toBe('options');
    l.press('ok');
    await settle();
    expect(menuTitle()).toBe('Category 1');
    expect(menuItems()).toEqual([
      languagesEn['languages.options.hide'],
      languagesEn['languages.options.cancel'],
    ]);
    expect(l.focused()).toBe('category-options.hide');
    l.press('ok');
    await settle();
    expect(dialog()).toBeNull();
    expect(prefs.overrides().get('live:100')).toBe('hide');
    expect(railRows(l)).toEqual(['Category 2', 'Category 3']);
    expect(selectedCategory(l)).toBe('Category 2');
    expect(l.heading()).toBe('Category 2 · 5 channels');
    expect(document.body.textContent).toContain(
      languagesEn['languages.options.hidden']('Category 1'),
    );
  });

  it('Up again from ⋯ reaches the header’s tabs; Back closes the menu and hides nothing', async () => {
    const { l, prefs } = await start({ uiMode: 'tv' });
    l.press('up');
    l.press('ok');
    await settle();
    l.press('back');
    await settle();
    expect(dialog()).toBeNull();
    expect(l.focused()).toBe('options');
    expect(prefs.overrides().size).toBe(0);
    expect(railRows(l)).toEqual(['Category 1', 'Category 2', 'Category 3']);
    l.press('up');
    expect(l.engine.focused.get()?.id).toBe('header/tab.live');
  });

  it('a write the device refuses puts the category back and says so', async () => {
    const { l, prefs } = await start({ uiMode: 'tv' });
    prefs.failWrites(true);
    l.press('up');
    l.press('ok');
    await settle();
    l.press('ok');
    await settle();
    expect(railRows(l)).toEqual(['Category 1', 'Category 2', 'Category 3']);
    expect(document.body.textContent).toContain(languagesEn['languages.options.unsaved']);
  });

  it('Favourites is the household’s, not the provider’s: no ⋯', async () => {
    const library = fakeLibraryStore([favourite(channels(1)[0]!, 1)]);
    const { l } = await start({ uiMode: 'tv', library });
    expect(selectedCategory(l)).toBe(liveEn['live.favourites']);
    expect(options(l)).toBeNull();
  });

  it('without the ContentLanguageService there is no ⋯', async () => {
    const l = await startLive({ uiMode: 'tv', setup: standard });
    expect(options(l)).toBeNull();
  });
});

describe('the mouse (05 §4.16)', () => {
  it('a right click on a rail category opens its options; the selection stays', async () => {
    const { l, prefs } = await start({ uiMode: 'desktop' });
    const event = rightClick(l.row('Category 3'));
    await settle();
    expect(event.defaultPrevented).toBe(true);
    expect(menuTitle()).toBe('Category 3');
    sync(() => menuItem(languagesEn['languages.options.hide']).click());
    await settle();
    expect(prefs.overrides().get('live:102')).toBe('hide');
    expect(railRows(l)).toEqual(['Category 1', 'Category 2']);
    expect(selectedCategory(l)).toBe('Category 1');
  });

  it('a click on ⋯, then Cancel, hides nothing', async () => {
    const { l, prefs } = await start({ uiMode: 'desktop' });
    sync(() => options(l)?.click());
    await settle();
    expect(menuTitle()).toBe('Category 1');
    sync(() => menuItem(languagesEn['languages.options.cancel']).click());
    await settle();
    expect(dialog()).toBeNull();
    expect(prefs.overrides().size).toBe(0);
  });
});

describe('touch (05 §5.8)', () => {
  it('⋯ in the title line opens the sheet: how many channels, and Hide; a tap hides the category', async () => {
    const { l, prefs } = await start({ uiMode: 'touch' });
    const more = [...l.host.querySelectorAll<HTMLButtonElement>('header button')].find(
      (each) => each.getAttribute('aria-label') === headerEn['header.more'],
    );
    sync(() => more?.click());
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Category 1'));
    expect(dialog()?.textContent).toContain('5 channels');
    sync(() => l.button(languagesEn['languages.options.hide']).click());
    await settle();
    expect(dialog()).toBeNull();
    expect(prefs.overrides().get('live:100')).toBe('hide');
    expect(l.heading()).toBe('Category 2 · 5 channels');
  });

  it('a long press on a category in the sheet closes it and opens that category’s options', async () => {
    const { l, prefs } = await start({ uiMode: 'touch' });
    sync(() => l.button(liveEn['live.category.all']).click());
    await settle();
    const row = [...(dialog()?.querySelectorAll('[data-focus-index]') ?? [])].find(
      (each) => each.textContent === 'Category 2',
    );
    if (row === undefined) throw new Error('no Category 2 in the sheet');
    touch('pointerdown', row);
    sync(() => l.clock.advance(LONG_PRESS_MS));
    await settle();
    expect(menuTitle()).toBe('Category 2');
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    // The finger's own click when it lifts is swallowed: the menu stays.
    touch('pointerup', row);
    sync(() => document.body.click());
    await settle();
    expect(menuTitle()).toBe('Category 2');
    // The next tap is the menu's.
    const hide = menuItem(languagesEn['languages.options.hide']);
    touch('pointerdown', hide);
    touch('pointerup', hide);
    sync(() => hide.click());
    await settle();
    expect(prefs.overrides().get('live:101')).toBe('hide');
    // Not the selected one: Category 1 stays open.
    expect(l.heading()).toContain('Category 1');
  });
});

describe('French', () => {
  it('Masquer cette catégorie, and where it comes back', async () => {
    const { l } = await start({ uiMode: 'tv', locale: 'fr-FR' });
    l.press('up');
    expect(options(l)).toBeNull();
    expect(
      l.host.querySelector(`main button[aria-label="${languagesFr['languages.options']}"]`),
    ).not.toBeNull();
    l.press('ok');
    await settle();
    expect(menuItems()[0]).toBe(languagesFr['languages.options.hide']);
    l.press('ok');
    await settle();
    expect(document.body.textContent).toContain(
      languagesFr['languages.options.hidden']('Category 1'),
    );
  });
});
