// Movies with adult categories (US-49 AC1; PAR-02 lite) in the real shell, focus engine and
// virtualiser, over the real ContentLanguageService (CORE-18b) in a page session: hidden by
// default, shown by the switch, hidden again at once; a film opened from an adult category goes on
// marked adult. Placeholders only.
import {
  adultCategoryRule,
  createContentLanguageService,
  type ContentLanguageService,
} from '@salon/core/app';
import type { Category, ItemSummary } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'preact/test-utils';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import {
  ACCOUNT,
  cached,
  categories,
  fakeCatalogue,
  film,
  settle,
  startBrowse,
  stopBrowses,
  sync,
  type Browse,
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

/** CORE-18b's service for ACCOUNT's host, with the root's adult rule (keywords and the flag). */
function languages(): ContentLanguageService {
  return createContentLanguageService({
    active: writable(ACCOUNT),
    catalogue: { categories: () => Promise.reject(new Error('not asked')) },
    clock: { now: () => 0, monotonic: () => 0, after: () => () => undefined },
    log: LOG,
    isAdult: adultCategoryRule(),
  });
}

/** Category 1, an adult one by its name's keyword, one by the panel's flag, then Category 4. */
const CATEGORIES: readonly Category[] = (() => {
  const [first, second, third, fourth] = categories(4);
  if (first === undefined || second === undefined || third === undefined || fourth === undefined) {
    throw new Error('four categories');
  }
  return [first, { ...second, name: 'Example Adult' }, { ...third, adult: true }, fourth];
})();

/** Category 1 holds a film the panel marks adult (`is_adult = 1`) between two others. */
const FILMS: Readonly<Record<string, readonly ItemSummary[]>> = {
  '100': [film('1'), film('2', { adult: true }), film('3')],
  '101': [film('11', { categoryIds: ['101'] }), film('12', { categoryIds: ['101'] })],
};

async function start(
  service: ContentLanguageService,
  details?: { open: (nav: unknown, item: ItemSummary) => boolean },
): Promise<Browse> {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached([...CATEGORIES]));
  catalogue.items.mockImplementation((_kind, id) =>
    Promise.resolve(cached([...(FILMS[id] ?? [])])),
  );
  return startBrowse({
    catalogue,
    languages: service,
    ...(details === undefined ? {} : { details }),
  });
}

const names = (b: Browse): string[] => b.rows().map((row) => row.textContent ?? '');

const titles = (b: Browse): string[] =>
  b.posters().map((poster) => poster.querySelector('[dir="auto"]')?.textContent ?? '');

/** The switch, as Settings flips it (the LibraryService's `setShowAdult` is this call). */
async function showAdult(service: ContentLanguageService, on: boolean): Promise<void> {
  await act(() => service.setShowAdult(on));
  await settle();
}

describe('adult categories in Movies (US-49 AC1)', () => {
  it('are hidden by default, with the film the panel marks adult', async () => {
    const b = await start(languages());
    expect(names(b)).toEqual(['Category 1', 'Category 4']);
    expect(titles(b)).toEqual(['Film 1', 'Film 3']);
    expect(b.text()).toContain('Category 1 · 2 films');
  });

  it('show with the switch, and hide again at once when it is turned off', async () => {
    const service = languages();
    const b = await start(service);
    await showAdult(service, true);
    expect(names(b)).toEqual(['Category 1', 'Example Adult', 'Category 3', 'Category 4']);
    expect(titles(b)).toEqual(['Film 1', 'Film 2', 'Film 3']);
    // An adult category opened while they are shown…
    sync(() => b.rows()[1]?.click());
    await settle();
    expect(titles(b)).toEqual(['Film 11', 'Film 12']);
    // …gives way to the first category the moment they are hidden again, with no request for it.
    await showAdult(service, false);
    expect(names(b)).toEqual(['Category 1', 'Category 4']);
    expect(b.rows()[0]?.getAttribute('aria-current')).toBe('true');
    expect(titles(b)).toEqual(['Film 1', 'Film 3']);
  });

  it('a film opened from an adult category goes on marked adult, so what keeps it stays hidden', async () => {
    const service = languages();
    const details = { open: vi.fn<(nav: unknown, item: ItemSummary) => boolean>(() => true) };
    const b = await start(service, details);
    await showAdult(service, true);
    sync(() => b.posters()[0]?.click());
    expect(details.open.mock.calls[0]?.[1].adult).toBeUndefined();
    sync(() => b.rows()[1]?.click());
    await settle();
    sync(() => b.posters()[0]?.click());
    expect(details.open.mock.calls[1]?.[1]).toMatchObject({ id: '11', adult: true });
  });
});
