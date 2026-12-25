// The ContentLanguageService (CORE-18b) over CORE-08's salon-library on the in-memory storage:
// the host's choices read once, the defaults before the household has chosen, the switches, the
// overrides and their matching after a renumbering, ticks, the adult switch, Reset to automatic,
// failed writes, item visibility, and the page session without a library. Placeholders only.
import { describe, expect, it, vi } from 'vitest';
import { NOW, failureOf, flush } from '../../data/catalogue.test-support.ts';
import type { Cached, LibraryRepository } from '../../data/index.ts';
import {
  categoryNameSnapshot,
  type CatalogueKind,
  type Category,
  type CategoryPref,
  type ContentLanguageSelection,
  type LangTag,
  type LibraryKey,
  type SourcePrefs,
} from '../../domain/index.ts';
import { processorTime } from '../../domain/processor-time.test-support.ts';
import { writable, type WritableStore } from '../../ports/index.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import {
  LIBRARY,
  OTHER_LIBRARY,
  openTestLibrary,
  snapshotOf,
  type TestLibrary,
} from '../library/library.test-support.ts';
import { createContentLanguageService } from './content-language-service.ts';
import type { ActiveLibrary, ContentLanguageService, ContentLanguageServiceDeps } from './types.ts';

const NONE_ON: ContentLanguageSelection = { fr: false, ar: false, en: false, sub: false };
const ALL_ON: ContentLanguageSelection = { fr: true, ar: true, en: true, sub: true };

function cat(
  kind: CatalogueKind,
  id: string,
  name: string,
  langTags: readonly LangTag[] = [],
  adult = false,
): Category {
  return { kind, id, name, order: Number(id), adult, langTags };
}

/** A live section: one category per group, an `other` one and an adult one. */
const LIVE = [
  cat('live', '1', 'FR | Example', ['fr']),
  cat('live', '2', 'Example Kids'),
  cat('live', '3', 'DE | Example', ['other']),
  cat('live', '4', 'Example مثال', ['ar']),
  cat('live', '5', 'Example XXX', [], true),
  cat('live', '6', 'Example [مترجم]', ['sub']),
];
const ids = (categories: readonly Category[]): string[] => categories.map((c) => c.id);

function sourcePrefs(extra: Partial<SourcePrefs> = {}): SourcePrefs {
  return { libraryKey: LIBRARY, sort: {}, showAdult: false, updatedAt: 0, ...extra };
}

function override(
  categoryId: string,
  name: string,
  visibility: 'show' | 'hide',
  kind: CatalogueKind = 'live',
  libraryKey: LibraryKey = LIBRARY,
): CategoryPref {
  return {
    libraryKey,
    kind,
    categoryId,
    visibility,
    nameSnapshot: categoryNameSnapshot(name),
    reason: 'user',
    updatedAt: 0,
  };
}

interface Setup extends TestLibrary {
  readonly active: WritableStore<ActiveLibrary | null>;
  readonly service: ContentLanguageService;
  readonly categories: ReturnType<typeof vi.fn>;
}

interface SetupOptions {
  /** Records written before the service starts. */
  readonly seed?: (lib: TestLibrary) => Promise<void>;
  readonly deps?: Partial<ContentLanguageServiceDeps>;
  readonly lists?: Partial<Record<CatalogueKind, readonly Category[]>>;
  /** Waits for the first read (default). */
  readonly ready?: boolean;
  /** The page session: no `salon-library`. */
  readonly noLibrary?: boolean;
}

async function setup(o: SetupOptions = {}): Promise<Setup> {
  const lib = await openTestLibrary();
  await o.seed?.(lib);
  const active = writable<ActiveLibrary | null>({ libraryKey: LIBRARY });
  const categories = vi.fn((kind: CatalogueKind): Promise<Cached<Category[]>> =>
    Promise.resolve({
      data: [...(o.lists?.[kind] ?? [])],
      fetchedAt: NOW,
      stale: false,
      origin: 'cache',
    }),
  );
  const service = createContentLanguageService({
    active,
    ...(o.noLibrary === true ? {} : { library: lib.repo }),
    catalogue: { categories },
    clock: lib.clock,
    log: lib.log,
    ...o.deps,
  });
  if (o.ready !== false) await service.ready();
  return { ...lib, active, service, categories };
}

describe('before the household has chosen on this host', () => {
  it('selection is null, and the lists use all four switches: never empty (ADR-0019 §4)', async () => {
    const { service } = await setup();
    expect(service.selection.get()).toBeNull();
    expect(service.state.get()).toMatchObject({ libraryKey: LIBRARY, loaded: true });
    expect(ids(service.visibleCategories('live', LIVE))).toEqual(['1', '2', '4', '6']);
    expect(service.isVisible('live', LIVE[2] as Category)).toBe(false);
    expect(service.isVisible('live', LIVE[1] as Category)).toBe(true);
  });

  it('while the choices are read the defaults apply; then the stored ones do', async () => {
    const { service } = await setup({
      ready: false,
      seed: async ({ repo }) => {
        await repo.setSourcePrefs(sourcePrefs({ contentLanguages: { ...NONE_ON, fr: true } }));
        await repo.setCategoryPref(override('2', 'Example Kids', 'hide'));
      },
    });
    expect(service.state.get().loaded).toBe(false);
    expect(ids(service.visibleCategories('live', LIVE))).toEqual(['1', '2', '4', '6']);
    await service.ready();
    expect(service.state.get().loaded).toBe(true);
    expect(service.selection.get()).toEqual({ ...NONE_ON, fr: true });
    expect(ids(service.visibleCategories('live', LIVE))).toEqual(['1']);
  });

  it('a read that fails keeps the defaults and logs only a code', async () => {
    const lib = await openTestLibrary();
    lib.storage.failReads = true;
    const service = createContentLanguageService({
      active: writable<ActiveLibrary | null>({ libraryKey: LIBRARY }),
      library: lib.repo,
      catalogue: { categories: vi.fn() },
      clock: lib.clock,
      log: lib.log,
    });
    await expect(service.ready()).resolves.toBeUndefined();
    expect(service.state.get()).toMatchObject({ loaded: true, selection: null, showAdult: false });
    expect(ids(service.visibleCategories('live', LIVE))).toEqual(['1', '2', '4', '6']);
    expect(lib.log.find('could not be read')).toEqual([
      expect.objectContaining({ level: 'warn', fields: { code: 'UNKNOWN' } }),
    ]);
  });
});

describe('following the active host (US-63 AC9, AC13)', () => {
  it('another host starts from the defaults and reads its own choices', async () => {
    const { service, active } = await setup({
      seed: async ({ repo }) => {
        await repo.setSourcePrefs(sourcePrefs({ contentLanguages: NONE_ON, showAdult: true }));
        await repo.setSourcePrefs(
          sourcePrefs({ libraryKey: OTHER_LIBRARY, contentLanguages: { ...NONE_ON, ar: true } }),
        );
      },
    });
    expect(service.selection.get()).toEqual(NONE_ON);
    active.set({ libraryKey: OTHER_LIBRARY });
    expect(service.state.get()).toMatchObject({
      libraryKey: OTHER_LIBRARY,
      loaded: false,
      selection: null,
      showAdult: false,
    });
    await service.ready();
    expect(service.state.get()).toMatchObject({
      libraryKey: OTHER_LIBRARY,
      selection: { ...NONE_ON, ar: true },
      showAdult: false,
    });
  });

  it('another account on the same host keeps everything as it is, without a read', async () => {
    const { service, active, storage } = await setup();
    const before = service.state.get();
    const reads = storage.calls.transactions;
    active.set({ libraryKey: LIBRARY });
    expect(service.state.get()).toBe(before);
    expect(storage.calls.transactions).toBe(reads);
  });

  it('a read for a host left meanwhile is dropped', async () => {
    const { service, active } = await setup({
      ready: false,
      seed: async ({ repo }) => {
        await repo.setSourcePrefs(sourcePrefs({ contentLanguages: NONE_ON }));
      },
    });
    active.set({ libraryKey: OTHER_LIBRARY });
    await service.ready();
    await flush();
    expect(service.state.get()).toMatchObject({ libraryKey: OTHER_LIBRARY, selection: null });
  });

  it('with no account, the defaults apply and a change is refused', async () => {
    const { service, active } = await setup();
    active.set(null);
    await expect(service.ready()).resolves.toBeUndefined();
    expect(service.state.get()).toMatchObject({ libraryKey: null, loaded: true });
    expect(ids(service.visibleCategories('live', LIVE))).toEqual(['1', '2', '4', '6']);
    expect(await failureOf(service.setSelection(ALL_ON))).toMatchObject({
      code: 'UNKNOWN',
      op: 'save-library',
    });
  });

  it('a change refused when the host changes while its choices are read', async () => {
    const { service, active } = await setup({ ready: false });
    const change = service.setShowAdult(true);
    active.set({ libraryKey: OTHER_LIBRARY });
    expect(await failureOf(change)).toMatchObject({ code: 'UNKNOWN', op: 'save-library' });
  });

  it('dispose stops following', async () => {
    const { service, active } = await setup();
    service.dispose();
    active.set({ libraryKey: OTHER_LIBRARY });
    expect(service.state.get().libraryKey).toBe(LIBRARY);
  });
});

describe('after an import (US-41, US-63 AC13)', () => {
  /** Choices written by another hand, in one transaction, as an import does. */
  const importInto = (lib: TestLibrary, libraryKey: LibraryKey): Promise<void> =>
    lib.repo.runImport(async (t) => {
      const languages = { ...NONE_ON, fr: true };
      await t.put(
        LIBRARY_STORES.sourcePrefs,
        sourcePrefs({ libraryKey, contentLanguages: languages, updatedAt: NOW }),
      );
      await t.put(
        LIBRARY_STORES.categoryPrefs,
        override('2', 'Example Kids', 'show', 'live', libraryKey),
      );
      return { result: undefined, stored: [{ libraryKey, favourites: [], progress: [] }] };
    });

  it('the lists follow the imported choices without a reload', async () => {
    const all = await setup();
    expect(ids(all.service.visibleCategories('live', LIVE))).toEqual(['1', '2', '4', '6']);
    await importInto(all, LIBRARY);
    await all.service.ready();
    expect(all.service.selection.get()).toEqual({ ...NONE_ON, fr: true });
    expect(ids(all.service.visibleCategories('live', LIVE))).toEqual(['1', '2']);
  });

  it('a choice made just before is written first; one made just after is kept', async () => {
    const all = await setup();
    const before = all.service.setShowAdult(true);
    const importing = importInto(all, LIBRARY);
    await Promise.all([before, importing]);
    await all.service.setSelection(NONE_ON);
    await all.service.ready();
    expect(all.service.selection.get()).toEqual(NONE_ON);
    expect((await all.repo.sourcePrefs(LIBRARY))?.contentLanguages).toEqual(NONE_ON);
  });

  it('another server’s choices, or a star, ask for no read; nothing after dispose', async () => {
    const all = await setup();
    await importInto(all, OTHER_LIBRARY);
    await all.repo.setFavourite(
      { ...snapshotOf('live', '1'), snapshot: { title: 'Example 1' } },
      true,
    );
    const reads = all.storage.calls.transactions;
    await flush();
    expect(all.storage.calls.transactions).toBe(reads);
    expect(all.service.selection.get()).toBeNull();
    all.service.dispose();
    await importInto(all, LIBRARY);
    await flush();
    expect(all.service.selection.get()).toBeNull();
  });
});

describe('the four switches (US-63 AC2, AC6, AC7)', () => {
  it('apply at once, are stored for the host, and a new start reads them (the step is skipped)', async () => {
    const { service, repo, clock, log } = await setup();
    const seen: (ContentLanguageSelection | null)[] = [];
    service.selection.subscribe((value) => seen.push(value));
    await service.setSelection({ ...ALL_ON, fr: false });
    expect(seen).toEqual([{ ...ALL_ON, fr: false }]);
    expect(ids(service.visibleCategories('live', LIVE))).toEqual(['2', '4', '6']);
    expect((await repo.sourcePrefs(LIBRARY))?.contentLanguages).toEqual({ ...ALL_ON, fr: false });

    const again = createContentLanguageService({
      active: writable<ActiveLibrary | null>({ libraryKey: LIBRARY }),
      library: repo,
      catalogue: { categories: vi.fn() },
      clock,
      log,
    });
    await again.ready();
    expect(again.selection.get()).toEqual({ ...ALL_ON, fr: false });
  });

  it('saving the defaults as they are marks the step done (Save and continue)', async () => {
    const { service, repo } = await setup();
    await service.setSelection(ALL_ON);
    expect(service.selection.get()).toEqual(ALL_ON);
    expect((await repo.sourcePrefs(LIBRARY))?.contentLanguages).toEqual(ALL_ON);
  });

  it('all four off is allowed: "not sure" rows and hand ticks stay (UX §4.17)', async () => {
    const { service } = await setup();
    await service.setShown('live', LIVE[2] as Category, true);
    await service.setSelection(NONE_ON);
    expect(ids(service.visibleCategories('live', LIVE))).toEqual(['2', '3']);
  });

  it('a write keeps the fields this service does not own (sort, US-26)', async () => {
    const { service, repo } = await setup({
      seed: async ({ repo: r }) => {
        await r.setSourcePrefs(sourcePrefs({ sort: { movie: 'a-z' } }));
      },
    });
    await service.setSelection(NONE_ON);
    await service.setShowAdult(true);
    expect(await repo.sourcePrefs(LIBRARY)).toMatchObject({
      sort: { movie: 'a-z' },
      showAdult: true,
      contentLanguages: NONE_ON,
    });
  });

  it('refuses a selection that is not four booleans, and writes nothing', async () => {
    const { service, repo } = await setup();
    for (const bad of [{ fr: true }, null, 'fr', { ...ALL_ON, sub: 'yes' }]) {
      expect(
        await failureOf(service.setSelection(bad as unknown as ContentLanguageSelection)),
      ).toMatchObject({ code: 'UNKNOWN', op: 'save-library' });
    }
    expect(await repo.sourcePrefs(LIBRARY)).toBeUndefined();
  });

  it('a change made before the choices are read waits for them, then wins', async () => {
    const { service } = await setup({
      ready: false,
      seed: async ({ repo }) => {
        await repo.setSourcePrefs(sourcePrefs({ contentLanguages: ALL_ON }));
      },
    });
    await service.setSelection(NONE_ON);
    expect(service.selection.get()).toEqual(NONE_ON);
  });
});

describe('overrides (US-48 AC1, US-63 AC5, AC6, AC8)', () => {
  it('hide and show win over the switches, are stored with the name snapshot, and null removes them', async () => {
    const { service, repo } = await setup();
    const fr = LIVE[0] as Category;
    const other = LIVE[2] as Category;
    await service.setOverride('live', fr, 'hide');
    await service.setOverride('live', other, 'show');
    expect(ids(service.visibleCategories('live', LIVE))).toEqual(['2', '3', '4', '6']);
    expect(await repo.categoryPrefs(LIBRARY, 'live')).toEqual([
      expect.objectContaining({ categoryId: '1', visibility: 'hide', nameSnapshot: 'fr example' }),
      expect.objectContaining({ categoryId: '3', visibility: 'show', nameSnapshot: 'de example' }),
    ]);
    // A hand choice keeps its value whatever the switches do (AC6).
    await service.setSelection(NONE_ON);
    expect(ids(service.visibleCategories('live', LIVE))).toEqual(['2', '3']);

    await service.setOverride('live', fr, null);
    await service.setOverride('live', other, null);
    expect(await repo.categoryPrefs(LIBRARY, 'live')).toEqual([]);
    expect(service.state.get().overrides.live).toEqual([]);
    // Nothing to remove: nothing is written.
    await expect(service.setOverride('live', fr, null)).resolves.toBeUndefined();
  });

  it('stays per section: a movie override does not touch a live category with that ID', async () => {
    const { service } = await setup();
    await service.setOverride('movie', cat('movie', '1', 'FR | Example', ['fr']), 'hide');
    expect(service.isVisible('live', LIVE[0] as Category)).toBe(true);
  });

  it('an adult category stays hidden whatever its override, until adult categories are shown (US-49 AC4)', async () => {
    const { service } = await setup();
    const adult = LIVE[4] as Category;
    await service.setOverride('live', adult, 'show');
    expect(service.isVisible('live', adult)).toBe(false);
    await service.setShowAdult(true);
    expect(service.isVisible('live', adult)).toBe(true);
  });

  it('refuses a bad kind, category or visibility', async () => {
    const { service } = await setup();
    const fr = LIVE[0] as Category;
    const bad: [CatalogueKind, Category, 'show' | 'hide' | null][] = [
      ['radio' as CatalogueKind, fr, 'hide'],
      ['live', { ...fr, id: '' }, 'hide'],
      ['live', { ...fr, langTags: undefined } as unknown as Category, 'hide'],
      ['live', fr, 'maybe' as 'hide'],
    ];
    for (const [kind, category, visibility] of bad) {
      expect(await failureOf(service.setOverride(kind, category, visibility))).toMatchObject({
        code: 'UNKNOWN',
        op: 'save-library',
      });
    }
    expect(
      await failureOf(service.setShown('live', fr, 'yes' as unknown as boolean)),
    ).toMatchObject({
      code: 'UNKNOWN',
    });
    expect(await failureOf(service.setShowAdult(1 as unknown as boolean))).toMatchObject({
      code: 'UNKNOWN',
    });
  });
});

describe('a renumbered category keeps its choice (ADR-0019 §3, US-63 AC9)', () => {
  const RENUMBERED = [
    cat('live', '101', 'fr - example', ['fr']),
    cat('live', '102', 'Example Kids'),
  ];

  async function renumbered(): Promise<Setup> {
    return setup({
      seed: async ({ repo }) => {
        await repo.setCategoryPref(override('1', 'FR | Example', 'hide'));
      },
    });
  }

  it('an override whose ID is gone applies to the category with its name', async () => {
    const { service } = await renumbered();
    expect(ids(service.visibleCategories('live', RENUMBERED))).toEqual(['102']);
    // With its own ID still listed, it stays there.
    expect(ids(service.visibleCategories('live', [...RENUMBERED, LIVE[0] as Category]))).toEqual([
      '101',
      '102',
    ]);
  });

  it('one category asked alone is judged as in the last list, or alone before any list', async () => {
    const { service } = await renumbered();
    expect(service.isVisible('live', RENUMBERED[0] as Category)).toBe(false);
    service.visibleCategories('live', [...RENUMBERED, LIVE[0] as Category]);
    expect(service.isVisible('live', RENUMBERED[0] as Category)).toBe(true);
    service.visibleCategories('live', RENUMBERED);
    expect(service.isVisible('live', RENUMBERED[0] as Category)).toBe(false);
    // Not in the last list: as if added to it.
    expect(service.isVisible('live', cat('live', '200', 'FR | Example', ['fr']))).toBe(true);
  });

  it('a new choice on the renumbered category moves the override to its new ID', async () => {
    const { service, repo } = await renumbered();
    service.visibleCategories('live', RENUMBERED);
    await service.setOverride('live', RENUMBERED[0] as Category, 'show');
    expect(await repo.categoryPrefs(LIBRARY, 'live')).toEqual([
      expect.objectContaining({ categoryId: '101', visibility: 'show' }),
    ]);
    expect(service.isVisible('live', RENUMBERED[0] as Category)).toBe(true);
  });

  it('back to automatic removes the old ID’s override, so it matches no more', async () => {
    const { service, repo } = await renumbered();
    service.visibleCategories('live', RENUMBERED);
    await service.setOverride('live', RENUMBERED[0] as Category, null);
    expect(await repo.categoryPrefs(LIBRARY, 'live')).toEqual([]);
    expect(ids(service.visibleCategories('live', RENUMBERED))).toEqual(['101', '102']);
  });
});

describe('the review list (US-63 AC3, AC5, AC6; UX §4.17)', () => {
  it('groups by the classifier, keeps the provider order, counts, and leaves adult rows out', async () => {
    const lists = { live: LIVE };
    const { service, categories } = await setup({ lists });
    const section = await service.review('live');
    expect(categories).toHaveBeenCalledWith('live', undefined);
    expect(section.rows.map((r) => [r.category.id, r.group, r.shown])).toEqual([
      ['1', 'yours', true],
      ['4', 'yours', true],
      ['6', 'yours', true],
      ['2', 'not-sure', true],
      ['3', 'other', false],
    ]);
    expect(section).toMatchObject({
      kind: 'live',
      shown: 4,
      total: 5,
      groups: { yours: 3, 'not-sure': 1, other: 1 },
    });
  });

  it('a tick writes an override and marks the row; ticking back to automatic removes both', async () => {
    const { service, repo } = await setup();
    const other = LIVE[2] as Category;
    await service.setShown('live', other, true);
    let row = service.reviewOf('live', LIVE).rows.find((r) => r.category.id === '3');
    expect(row).toMatchObject({
      group: 'other',
      shown: true,
      automatic: false,
      changedByYou: true,
    });
    expect(service.reviewOf('live', LIVE).shown).toBe(5);

    await service.setShown('live', other, false);
    row = service.reviewOf('live', LIVE).rows.find((r) => r.category.id === '3');
    expect(row).toMatchObject({ shown: false, automatic: false, changedByYou: false });
    expect(await repo.categoryPrefs(LIBRARY, 'live')).toEqual([]);
  });

  it('a switch moves the ticks it decides, never a row nor a hand choice (AC6)', async () => {
    const { service } = await setup();
    await service.setShown('live', LIVE[3] as Category, false);
    await service.setSelection({ ...ALL_ON, fr: false });
    const rows = service.reviewOf('live', LIVE).rows;
    expect(rows.map((r) => [r.category.id, r.group, r.shown, r.changedByYou])).toEqual([
      ['1', 'yours', false, false],
      ['4', 'yours', false, true],
      ['6', 'yours', true, false],
      ['2', 'not-sure', true, false],
      ['3', 'other', false, false],
    ]);
  });

  it('a tick on a row whose override is already the automatic value removes it', async () => {
    const { service, repo } = await setup();
    const fr = LIVE[0] as Category;
    await service.setShown('live', fr, false);
    await service.setSelection({ ...ALL_ON, fr: false });
    // Hidden by hand and now by the switch too: the row keeps its mark until ticked.
    expect(service.reviewOf('live', LIVE).rows[0]).toMatchObject({
      shown: false,
      changedByYou: true,
    });
    await service.setShown('live', fr, true);
    expect(service.reviewOf('live', LIVE).rows[0]).toMatchObject({
      shown: true,
      changedByYou: true,
    });
    await service.setShown('live', fr, false);
    expect(service.reviewOf('live', LIVE).rows[0]).toMatchObject({
      shown: false,
      changedByYou: false,
    });
    expect(await repo.categoryPrefs(LIBRARY, 'live')).toEqual([]);
  });

  it('350 categories: the counts and the lists are recomputed well within 100 ms (US-63 AC5)', async () => {
    const tags: readonly (readonly LangTag[])[] = [['fr'], ['ar'], [], ['other'], ['sub', 'other']];
    const many = Array.from({ length: 350 }, (_, i) =>
      cat('live', String(i + 1), `Example ${i + 1}`, tags[i % tags.length]),
    );
    const { service } = await setup();
    for (let i = 0; i < 20; i += 1)
      await service.setShown('live', many[i * 7] as Category, i % 2 === 0);
    const spent = processorTime();
    const section = service.reviewOf('live', many);
    const visible = service.visibleCategories('live', many);
    const elapsed = spent();
    expect(section.total).toBe(350);
    expect(visible.length).toBe(section.shown);
    // A loose bound for a shared CI runner; about 1 ms measured on the laptop.
    expect(elapsed).toBeLessThan(100);
  });
});

describe('Show adult categories (PAR-02 lite, US-49 AC1, AC2)', () => {
  it('is off by default, applies at once and is stored for the host', async () => {
    const { service, repo } = await setup();
    const adult = LIVE[4] as Category;
    expect(service.isVisible('live', adult)).toBe(false);
    await service.setShowAdult(true);
    expect(service.state.get().showAdult).toBe(true);
    expect(service.isVisible('live', adult)).toBe(true);
    expect((await repo.sourcePrefs(LIBRARY))?.showAdult).toBe(true);
    // The language rule still applies to it.
    expect(service.isVisible('live', cat('live', '9', 'Example XXX DE', ['other'], true))).toBe(
      false,
    );
  });

  it('takes CORE-09a’s keyword match through `isAdult`', async () => {
    const isAdult = (c: Category): boolean => c.adult || c.name.includes('XXX');
    const { service } = await setup({ deps: { isAdult } });
    const keyword = cat('live', '9', 'Example XXX');
    expect(service.isVisible('live', keyword)).toBe(false);
    expect(service.reviewOf('live', [keyword, ...LIVE]).total).toBe(5);
  });
});

describe('Reset to automatic (US-63 AC10)', () => {
  it('removes every override of the host, keeps the switches, and says how many', async () => {
    const { service, repo } = await setup({
      seed: async ({ repo: r }) => {
        await r.setCategoryPref(override('1', 'FR | Example', 'hide'));
        await r.setCategoryPref(override('8', 'Example', 'show', 'movie'));
        await r.setCategoryPref(override('8', 'Example', 'show', 'movie', OTHER_LIBRARY));
        await r.setSourcePrefs(sourcePrefs({ contentLanguages: { ...ALL_ON, en: false } }));
      },
    });
    expect(await service.resetToAutomatic()).toBe(2);
    expect(service.state.get().overrides).toEqual({ live: [], movie: [], series: [] });
    expect(await repo.categoryPrefs(LIBRARY, 'live')).toEqual([]);
    expect(await repo.categoryPrefs(LIBRARY, 'movie')).toEqual([]);
    expect(await repo.categoryPrefs(OTHER_LIBRARY, 'movie')).toHaveLength(1);
    expect(service.selection.get()).toEqual({ ...ALL_ON, en: false });
    expect(await service.resetToAutomatic()).toBe(0);
  });
});

describe('a write that fails', () => {
  it('puts the old value back and rejects with the storage code, op save-library', async () => {
    const { service, storage, log } = await setup();
    storage.quotaBytes = 0;
    expect(await failureOf(service.setSelection(NONE_ON))).toMatchObject({
      code: 'STORAGE_FULL',
      op: 'save-library',
    });
    expect(service.selection.get()).toBeNull();
    expect(await failureOf(service.setShowAdult(true))).toMatchObject({ code: 'STORAGE_FULL' });
    expect(service.state.get().showAdult).toBe(false);
    expect(await failureOf(service.setOverride('live', LIVE[0] as Category, 'hide'))).toMatchObject(
      { code: 'STORAGE_FULL' },
    );
    expect(service.state.get().overrides.live).toEqual([]);
    expect(log.find('could not be saved')).toHaveLength(3);
    // Logs never carry a category name.
    expect(JSON.stringify(log.lines)).not.toContain('Example');
  });

  it('Reset to automatic puts the overrides back', async () => {
    const { service, storage } = await setup({
      seed: async ({ repo }) => {
        await repo.setCategoryPref(override('1', 'FR | Example', 'hide'));
      },
    });
    storage.quotaBytes = 0;
    expect(await failureOf(service.resetToAutomatic())).toMatchObject({ code: 'STORAGE_FULL' });
    expect(service.state.get().overrides.live).toHaveLength(1);
  });

  it('never undoes a newer change', async () => {
    type Prefs = Pick<
      LibraryRepository,
      'categoryPrefs' | 'setCategoryPref' | 'sourcePrefs' | 'setSourcePrefs'
    >;
    const writes: { prefs: SourcePrefs; settle: (ok: boolean) => void }[] = [];
    const library: Prefs = {
      categoryPrefs: () => Promise.resolve([]),
      setCategoryPref: () => Promise.resolve(),
      sourcePrefs: () => Promise.resolve(undefined),
      setSourcePrefs: (prefs) =>
        new Promise((resolve, reject) => {
          writes.push({ prefs, settle: (ok) => (ok ? resolve() : reject(new Error('full'))) });
        }),
    };
    const lib = await openTestLibrary();
    const service = createContentLanguageService({
      active: writable<ActiveLibrary | null>({ libraryKey: LIBRARY }),
      library,
      catalogue: { categories: vi.fn() },
      clock: lib.clock,
      log: lib.log,
    });
    await service.ready();
    const first = service.setShowAdult(true);
    const second = service.setShowAdult(true);
    const third = service.setSelection(NONE_ON);
    const fourth = service.setSelection(ALL_ON);
    await flush();
    writes[0]?.settle(false);
    expect(await failureOf(first)).toMatchObject({ code: 'UNKNOWN', op: 'save-library' });
    expect(service.state.get().showAdult).toBe(true);
    await flush();
    writes[1]?.settle(true);
    await second;
    await flush();
    writes[2]?.settle(false);
    expect(await failureOf(third)).toMatchObject({ op: 'save-library' });
    expect(service.selection.get()).toEqual(ALL_ON);
    await flush();
    writes[3]?.settle(true);
    await fourth;
    // One at a time, in call order.
    expect(writes.map((w) => [w.prefs.showAdult, w.prefs.contentLanguages])).toEqual([
      [true, undefined],
      [true, undefined],
      [false, NONE_ON],
      [false, ALL_ON],
    ]);
  });
});

describe('items in lists and library rows (US-16 AC5, US-49 AC1)', () => {
  it('an adult item is hidden until adult categories are shown', async () => {
    const { service } = await setup();
    const item = { categoryIds: ['1'], adult: true };
    service.visibleCategories('live', LIVE);
    expect(service.isItemVisible('live', item)).toBe(false);
    await service.setShowAdult(true);
    expect(service.isItemVisible('live', item)).toBe(true);
  });

  it('follows its categories in the last list seen: visible when one of them is', async () => {
    const { service } = await setup();
    service.visibleCategories('live', LIVE);
    expect(service.isItemVisible('live', { categoryIds: ['3'] })).toBe(false);
    expect(service.isItemVisible('live', { categoryIds: ['5'] })).toBe(false);
    expect(service.isItemVisible('live', { categoryIds: ['3', '1'] })).toBe(true);
    await service.setOverride('live', LIVE[0] as Category, 'hide');
    expect(service.isItemVisible('live', { categoryIds: ['3', '1'] })).toBe(false);
  });

  it('an episode follows its series’ categories', async () => {
    const { service } = await setup();
    const series = [cat('series', '7', 'DE | Example', ['other'])];
    service.visibleCategories('series', series);
    expect(service.isItemVisible('episode', { categoryIds: ['7'] })).toBe(false);
    expect(service.isItemVisible('series', { categoryIds: ['7'] })).toBe(false);
  });

  it('a category not seen here: the override stored under its ID, else the row’s own tags', async () => {
    const { service } = await setup({
      seed: async ({ repo }) => {
        await repo.setCategoryPref(override('40', 'Example', 'hide', 'movie'));
      },
    });
    expect(service.isItemVisible('movie', { categoryIds: ['40'], langTags: ['fr'] })).toBe(false);
    expect(service.isItemVisible('movie', { categoryIds: ['41'], langTags: ['fr'] })).toBe(true);
    expect(service.isItemVisible('movie', { categoryIds: ['41'], langTags: ['other'] })).toBe(
      false,
    );
    expect(service.isItemVisible('movie', { categoryIds: ['41'] })).toBe(true);
  });

  it('a row saved without categories is shown, unless its own tags say otherwise', async () => {
    const { service } = await setup();
    expect(service.isItemVisible('movie', {})).toBe(true);
    expect(service.isItemVisible('movie', { categoryIds: [], langTags: ['other'] })).toBe(false);
    expect(service.isItemVisible('movie', { langTags: ['ar'] })).toBe(true);
  });
});

describe('what the person chose with the star or has begun (US-16 AC5, ADR-0019 §2)', () => {
  const FILMS = [
    cat('movie', '1', 'FR | Example', ['fr']),
    cat('movie', '2', 'DE | Example', ['other']),
    cat('movie', '3', 'XX | Example', ['other']),
    cat('movie', '4', 'Example XXX', [], true),
  ];

  it('a language read in the category’s name never hides it, seen here or not', async () => {
    const { service } = await setup();
    const rows = [
      { categoryIds: ['2'] },
      { categoryIds: ['2', '3'] },
      { categoryIds: ['41'], langTags: ['other'] as const },
      { langTags: ['other'] as const },
    ];
    service.visibleCategories('movie', FILMS);
    expect(rows.map((row) => service.isItemVisible('movie', row))).toEqual(rows.map(() => false));
    expect(rows.map((row) => service.isRecordVisible('movie', row))).toEqual(rows.map(() => true));
  });

  it('nor do the switches, all four of them off', async () => {
    const { service } = await setup();
    service.visibleCategories('movie', FILMS);
    await service.setSelection(NONE_ON);
    expect(service.isItemVisible('movie', { categoryIds: ['1'] })).toBe(false);
    expect(service.isRecordVisible('movie', { categoryIds: ['1'] })).toBe(true);
  });

  it('a category hidden by hand does, unless another one shows the item', async () => {
    const { service } = await setup();
    service.visibleCategories('movie', FILMS);
    await service.setOverride('movie', FILMS[1] as Category, 'hide');
    expect(service.isRecordVisible('movie', { categoryIds: ['2'] })).toBe(false);
    // Only a language hides the other one: that shows nothing.
    expect(service.isRecordVisible('movie', { categoryIds: ['2', '3'] })).toBe(false);
    expect(service.isRecordVisible('movie', { categoryIds: ['2', '1'] })).toBe(true);
    await service.setOverride('movie', FILMS[1] as Category, null);
    expect(service.isRecordVisible('movie', { categoryIds: ['2'] })).toBe(true);
  });

  it('hidden by hand in a list not seen here: by the ID that the row kept', async () => {
    const { service } = await setup({
      seed: async ({ repo }) => {
        await repo.setCategoryPref(override('40', 'Example', 'hide', 'movie'));
      },
    });
    expect(service.isRecordVisible('movie', { categoryIds: ['40'], langTags: ['fr'] })).toBe(false);
  });

  it('adult content does until it is shown, by the item or by its category', async () => {
    const { service } = await setup();
    service.visibleCategories('movie', FILMS);
    const rows = [
      { categoryIds: ['1'], adult: true },
      { categoryIds: ['4'] },
      { categoryIds: ['4', '2'] },
    ];
    expect(rows.map((row) => service.isRecordVisible('movie', row))).toEqual([false, false, false]);
    await service.setShowAdult(true);
    expect(rows.map((row) => service.isRecordVisible('movie', row))).toEqual([true, true, true]);
  });

  it('an episode follows its series’ categories', async () => {
    const { service } = await setup();
    const series = [cat('series', '7', 'DE | Example', ['other'])];
    service.visibleCategories('series', series);
    expect(service.isRecordVisible('episode', { categoryIds: ['7'] })).toBe(true);
    await service.setOverride('series', series[0] as Category, 'hide');
    expect(service.isRecordVisible('episode', { categoryIds: ['7'] })).toBe(false);
  });
});

describe('the page session: no library (03 §6.4)', () => {
  it('is ready at once, and every choice lasts in memory', async () => {
    const { service } = await setup({ noLibrary: true });
    expect(service.state.get()).toMatchObject({ loaded: true, selection: null });
    await service.setSelection({ ...ALL_ON, ar: false });
    await service.setOverride('live', LIVE[1] as Category, 'hide');
    await service.setShowAdult(true);
    expect(ids(service.visibleCategories('live', LIVE))).toEqual(['1', '5', '6']);
    expect(await service.resetToAutomatic()).toBe(1);
  });
});

describe('the stores', () => {
  it('state notifies once per change; selection only when the switches change', async () => {
    const { service } = await setup();
    const states: unknown[] = [];
    const selections: unknown[] = [];
    service.state.subscribe((s) => states.push(s));
    service.selection.subscribe((s) => selections.push(s));
    await service.setShowAdult(true);
    await service.setOverride('live', LIVE[0] as Category, 'hide');
    await service.setSelection(NONE_ON);
    expect(states).toHaveLength(3);
    expect(selections).toEqual([NONE_ON]);
    expect('set' in service.state).toBe(false);
  });
});
