// Settings → Content → Content languages' summary (US-63b; 05 §4.12): "Français, العربية, English,
// Subtitled · 7 of 9 shown" from CORE-18b's ContentLanguageService over a library in memory and the
// three category lists (the language step's placeholders: Live 3/4, Movies 3/3, Series 1/2), on
// TV, desktop and the phone, in English and French. Placeholders only.
import { createContentLanguageService, type ContentLanguageService } from '@salon/core/app';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import { manualClock } from '../player/test-support.tsx';
import {
  LIBRARY,
  LISTS,
  fakeCatalogue,
  listsCatalogue,
  memoryLibrary,
  type FakeCatalogue,
} from '../languages/test-support.tsx';
import type { AppContext } from '../../shell/types.ts';
import { createLanguagesSummary } from './languages-summary.ts';
// The support loads Settings' lazy chunk before the tests (CHORE-FLAKE-8, -9).
import {
  settle,
  startSettings,
  stopSettings,
  stubPage,
  sync,
  type SettingsHarness,
} from './test-support.tsx';

afterEach(stopSettings);

const LOG = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const FSI = '⁨';
const PDI = '⁩';
const names = (...each: string[]): string => each.map((n) => `${FSI}${n}${PDI}`).join(', ');

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function languagesService(catalogue: FakeCatalogue): Promise<ContentLanguageService> {
  const service = createContentLanguageService({
    active: writable({ libraryKey: LIBRARY }),
    library: memoryLibrary(),
    catalogue,
    clock: manualClock(),
    log: LOG,
  });
  await service.ready();
  return service;
}

interface RowSetup {
  readonly service: ContentLanguageService;
  readonly catalogue: FakeCatalogue;
  readonly row: () => HTMLButtonElement;
  readonly s: SettingsHarness;
}

/** Settings with the Content languages row, on the Content section. */
async function startRow(
  options: { uiMode?: 'tv' | 'desktop' | 'touch'; locale?: 'en-GB' | 'fr-FR' } = {},
): Promise<RowSetup> {
  const catalogue = listsCatalogue();
  const service = await languagesService(catalogue);
  const s = await startSettings({
    uiMode: options.uiMode ?? 'tv',
    ...(options.uiMode === 'touch' ? { width: 412, open: '/settings/content' } : {}),
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    pages: { languages: stubPage('Content languages page') },
    services: { catalogue, languages: service },
  });
  if (options.uiMode !== 'touch') {
    s.press('down');
    s.press('right');
    await settle();
  }
  const row = (): HTMLButtonElement => {
    const found = document.querySelector<HTMLButtonElement>('[data-focus-id$="row.languages"]');
    if (found !== null) return found;
    const label = options.locale === 'fr-FR' ? 'Langues des contenus' : 'Content languages';
    return s.button(label);
  };
  return { service, catalogue, row, s };
}

describe('the Content languages row (05 §4.12)', () => {
  it('TV: shown over listed at its end, the three sections together; the wall says the languages on', async () => {
    const { row, s } = await startRow();
    expect(row().textContent).toBe('Content languages7 of 9 categories shown');
    expect(s.wall()).toBe(names('Français', 'العربية', 'English', 'Subtitled'));
  });

  it('follows the choices at once: a switch off, a category hidden by hand', async () => {
    const { service, row, s } = await startRow({ uiMode: 'desktop' });
    await service.setSelection({ fr: false, ar: true, en: true, sub: true });
    await service.setShown('series', LISTS.series[0]!, false);
    await settle();
    // FR | News and FR | Films go with Français; EN | Series by hand.
    expect(row().textContent).toContain('4 of 9 categories shown');
    expect(s.wall()).toBe(names('العربية', 'English', 'Subtitled'));
  });

  it('every switch off says so', async () => {
    const { service, row, s } = await startRow();
    await service.setSelection({ fr: false, ar: false, en: false, sub: false });
    await settle();
    expect(s.wall()).toBe('No language switched on');
    expect(row().textContent).toMatch(/\d+ of 9 categories shown/);
  });

  it('the phone: the count under its name, the languages under the row', async () => {
    const { row, s } = await startRow({ uiMode: 'touch' });
    expect(row().textContent).toBe('Content languages7 of 9 categories shown');
    expect(s.host.textContent).toContain(names('Français', 'العربية', 'English', 'Subtitled'));
  });

  it('speaks French', async () => {
    const { row, s } = await startRow({ locale: 'fr-FR' });
    expect(row().textContent).toContain('7 sur 9 catégories affichées');
    expect(s.wall()).toBe(names('Français', 'العربية', 'English', 'Sous-titré'));
  });

  it('without the service the row keeps its hint, and still opens the page', async () => {
    const languages = stubPage('Content languages page');
    const s = await startSettings({ uiMode: 'desktop', pages: { languages } });
    sync(() => s.button('Content').click());
    await settle();
    s.press('right');
    expect(s.wall()).toBe('Choose which categories show in Live TV, Movies and Series.');
    sync(() => s.button('Content languages').click());
    await settle();
    expect(s.heading()).toBe('Content languages page');
  });
});

describe('the summary’s source (AGENTS.md rule 5)', () => {
  function ctxOf(service: ContentLanguageService | undefined, catalogue: FakeCatalogue) {
    return {
      services: { catalogue, ...(service === undefined ? {} : { languages: service }) },
    } as unknown as AppContext;
  }

  it('reads the three category lists only, never an item list; leaving aborts them', async () => {
    const catalogue = fakeCatalogue();
    const service = await languagesService(listsCatalogue());
    const source = createLanguagesSummary(ctxOf(service, catalogue));
    const calls = catalogue.categories.mock.calls;
    expect(calls.map(([kind, o]) => [kind, o?.priority])).toEqual([
      ['live', 'visible'],
      ['movie', 'visible'],
      ['series', 'visible'],
    ]);
    expect(catalogue.items).not.toHaveBeenCalled();
    // The switches show before the lists answer.
    expect(source.summary.get()).toEqual({ on: ['fr', 'ar', 'en', 'sub'], counts: null });
    source.dispose();
    expect(calls.every(([, o]) => o?.signal?.aborted === true)).toBe(true);
  });

  it('a list that fails leaves the counts out; a changed list is read again', async () => {
    const catalogue = listsCatalogue();
    catalogue.categories.mockRejectedValueOnce(new Error('offline'));
    const service = await languagesService(listsCatalogue());
    const source = createLanguagesSummary(ctxOf(service, catalogue));
    await flush();
    expect(source.summary.get()?.counts).toBeNull();
    catalogue.revalidate({ ref: { store: 'categories', kind: 'live' }, changed: true });
    await flush();
    expect(source.summary.get()?.counts).toEqual({ shown: 7, total: 9 });
    // An unchanged answer or another store asks nothing more.
    const asked = catalogue.categories.mock.calls.length;
    catalogue.revalidate({ ref: { store: 'categories', kind: 'movie' }, changed: false });
    expect(catalogue.categories.mock.calls.length).toBe(asked);
    source.dispose();
  });

  it('without the service: no summary, no request', () => {
    const catalogue = fakeCatalogue();
    const source = createLanguagesSummary(ctxOf(undefined, catalogue));
    expect(source.summary.get()).toBeNull();
    expect(catalogue.categories).not.toHaveBeenCalled();
    source.dispose();
  });
});
