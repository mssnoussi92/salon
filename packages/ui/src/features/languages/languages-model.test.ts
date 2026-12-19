// The language step's model (US-63a) without a screen: its lifetime, the switches following the
// service, and a way out taken once. CORE-18b's service over a library in memory. Placeholders only.
import { createContentLanguageService, type ContentLanguageService } from '@salon/core/app';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppContext, Navigation } from '../../shell/types.ts';
import { manualClock, type ManualClock } from '../player/test-support.tsx';
import {
  SAID_MS,
  createLanguagesModel,
  type LanguagesModel,
  type LanguagesVariant,
} from './languages-model.ts';
import {
  LIBRARY,
  LISTS,
  fakeCatalogue,
  listsCatalogue,
  memoryLibrary,
  type FakeCatalogue,
  type MemoryLibrary,
} from './test-support.tsx';

const LOG = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Lets the catalogue's and the library's answers arrive. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const models: LanguagesModel[] = [];
afterEach(() => {
  for (const model of models.splice(0)) model.dispose();
});

interface Setup {
  readonly model: LanguagesModel;
  readonly service: ContentLanguageService;
  readonly catalogue: FakeCatalogue;
  readonly clock: ManualClock;
  readonly reset: ReturnType<typeof vi.fn<Navigation['reset']>>;
  readonly back: ReturnType<typeof vi.fn<Navigation['back']>>;
  readonly toast: ReturnType<typeof vi.fn>;
}

interface SetupOptions {
  readonly catalogue?: FakeCatalogue;
  readonly library?: MemoryLibrary;
  readonly variant?: LanguagesVariant;
}

async function setup(options: SetupOptions = {}): Promise<Setup> {
  const catalogue = options.catalogue ?? listsCatalogue();
  const clock = manualClock();
  const service = createContentLanguageService({
    active: writable({ libraryKey: LIBRARY }),
    library: options.library ?? memoryLibrary(),
    catalogue,
    clock,
    log: LOG,
  });
  await service.ready();
  const reset = vi.fn<Navigation['reset']>(() => true);
  const back = vi.fn<Navigation['back']>();
  const toast = vi.fn();
  const ctx = {
    clock,
    services: { catalogue, languages: service },
    navigation: { reset, back },
    overlays: { showToast: toast },
    i18n: { translator: { get: () => ({ t: (key: string) => key }) } },
  } as unknown as AppContext;
  const model = createLanguagesModel(ctx, options.variant);
  models.push(model);
  await flush();
  return { model, service, catalogue, clock, reset, back, toast };
}

describe('the language step’s model', () => {
  it('needs the ContentLanguageService', () => {
    const ctx = { clock: manualClock(), services: {} } as unknown as AppContext;
    expect(() => createLanguagesModel(ctx)).toThrow(/ContentLanguageService/);
  });

  it('the switches follow a choice made elsewhere (Settings on another screen)', async () => {
    const { model, service } = await setup();
    await service.setSelection({ fr: true, ar: false, en: true, sub: false });
    expect(model.switches.get()).toEqual({ fr: true, ar: false, en: true, sub: false });
    expect(model.status.get()).toEqual({ s: 'switches', on: ['fr', 'en'] });
  });

  it('the way out is taken once; nothing changes after it', async () => {
    const { model, service, reset } = await setup();
    model.finish();
    model.finish();
    model.toggle('fr');
    await flush();
    expect(reset).toHaveBeenCalledExactlyOnceWith('/home');
    expect(service.selection.get()).toEqual({ fr: true, ar: true, en: true, sub: true });
  });

  it('a tab landed on and left at once is never selected; the selected one does nothing', async () => {
    const { model, clock } = await setup();
    model.tabFocused('series');
    model.tabFocused(null);
    clock.advance(1000);
    expect(model.selected.get()).toBe('live');
    model.tabFocused('live');
    expect(clock.pending()).toBe(0);
    model.tabFocused('movie');
    model.select('series');
    clock.advance(1000);
    expect(model.selected.get()).toBe('series');
  });

  it('leaving the screen aborts the requests and stops every timer', async () => {
    const catalogue = fakeCatalogue();
    const { model, clock } = await setup({ catalogue });
    const signals = catalogue.categories.mock.calls.map(([, o]) => o?.signal);
    expect(signals).toHaveLength(3);
    model.toggle('en');
    model.tabFocused('movie');
    model.dispose();
    expect(signals.every((signal) => signal?.aborted === true)).toBe(true);
    expect(clock.pending()).toBe(0);
  });

  it('a revalidation that fails keeps the list shown', async () => {
    const catalogue = listsCatalogue();
    const { model } = await setup({ catalogue });
    catalogue.categories.mockRejectedValueOnce(new Error('offline'));
    catalogue.revalidate({ ref: { store: 'categories', kind: 'live' }, changed: true });
    await flush();
    expect(model.sections.get().live.s).toBe('ready');
  });
});

describe('the Settings variant (US-63b; US-63 AC10)', () => {
  it('counts the host’s hand choices; Reset removes them, keeps the switches, says how many', async () => {
    const { model, service, clock } = await setup({ variant: 'settings' });
    expect(model.variant).toBe('settings');
    await service.setSelection({ fr: true, ar: false, en: true, sub: false });
    expect(model.changed.get()).toBe(0);
    await service.setShown('live', LISTS.live[0]!, false);
    await service.setShown('series', LISTS.series[1]!, true);
    expect(model.changed.get()).toBe(2);
    model.reset();
    await flush();
    expect(model.changed.get()).toBe(0);
    expect(service.selection.get()).toEqual({ fr: true, ar: false, en: true, sub: false });
    expect(model.status.get()).toEqual({ s: 'reset', count: 2 });
    clock.advance(SAID_MS);
    expect(model.status.get()).toEqual({ s: 'switches', on: ['fr', 'en'] });
  });

  it('a reset the device can’t keep puts the choices back and says so', async () => {
    const library = memoryLibrary();
    const { model, service, toast } = await setup({ variant: 'settings', library });
    await service.setShown('movie', LISTS.movie[2]!, false);
    library.failWrites(true);
    model.reset();
    await flush();
    expect(model.changed.get()).toBe(1);
    expect(toast).toHaveBeenCalledExactlyOnceWith({ text: 'languages.unsaved' });
  });

  it('has no Save: finish does nothing; ‹ Back is the previous screen', async () => {
    const { model, reset, back } = await setup({ variant: 'settings' });
    model.finish();
    expect(reset).not.toHaveBeenCalled();
    model.toggle('ar');
    expect(model.switches.get().ar).toBe(false);
    model.back();
    expect(back).toHaveBeenCalledOnce();
  });

  it('a reset that answers after the screen is gone says nothing', async () => {
    const { model, service, toast } = await setup({ variant: 'settings' });
    await service.setShown('live', LISTS.live[0]!, false);
    model.reset();
    model.dispose();
    await flush();
    expect(model.status.get().s).not.toBe('reset');
    expect(toast).not.toHaveBeenCalled();
  });
});
