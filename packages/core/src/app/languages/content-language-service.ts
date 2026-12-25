// The ContentLanguageService (CORE-18b; 03 §2.3, §3.4.4, §3.5, §4.10; ADR-0019 §2–§4; OD-01):
// the household's content-language choices for the active provider host, and the one visibility
// rule over them (core/domain/language/visibility.ts). Main thread.
//
// - The choices belong to the provider host (`libraryKey`, US-63 AC9): the service follows the
//   active account's `libraryKey`, reads that host's `sourcePrefs` (the four switches, "Show adult
//   categories") and its `categoryPrefs` (the overrides) once, and keeps them in memory. Another
//   account on the same host changes nothing; another host starts from the defaults until its
//   choices are read.
// - Before the household has chosen on a host (`selection` null: S20 not saved yet, or not built)
//   the rule uses DEFAULT_CONTENT_LANGUAGES, all four switches on (ADR-0019 §4): the lists show
//   every category in French, Arabic, English or with subtitles plus the "not sure" ones, never
//   nothing. The same defaults apply while the choices are being read and when they can't be.
// - Every change applies at once in memory (lists re-filter on `state`), then is written to
//   `salon-library`, one write at a time. A write that fails puts the old value back, unless a
//   newer change replaced it, and rejects with an AppFailure, op `save-library`.
// - This service is the one writer of `sourcePrefs.contentLanguages` and `showAdult`; each write
//   reads the stored record first and changes only its own field, so `sort` (US-26) stays.
// - Overrides are matched to a section's list by ID, then, for one whose ID is gone, by its name
//   snapshot (`matchOverrides`, US-63 AC9). The service remembers the last whole list of each
//   section it was given (`visibleCategories`, `reviewOf`, `review`), so a call about one category
//   or one item is judged as in that list.
// - Another writer, an import (US-41), says so through `library.onStored`: the host's choices are
//   then read again, and the lists follow without a reload.
// - Logs carry codes, ops and sections only: never a category name.
import {
  AppFailure,
  CATALOGUE_KINDS,
  REVIEW_GROUPS,
  categoryNameSnapshot,
  fail,
  isCategoryVisible,
  matchOverrides,
  reviewGroup,
  toAppError,
  type CatalogueKind,
  type Category,
  type CategoryPref,
  type CategoryVisibility,
  type ContentLanguageSelection,
  type ItemKind,
  type LibraryKey,
  type ReviewGroup,
  type SourcePrefs,
  type VisibilityFacts,
} from '../../domain/index.ts';
import { derived, writable, type Unsubscribe } from '../../ports/index.ts';
import { cleanLanguages, isOneOf, isRecord, isText } from '../library/records.ts';
import type {
  ContentLanguageService,
  ContentLanguageServiceDeps,
  ContentLanguageState,
  ReviewRow,
  ReviewSection,
  VisibilityItem,
} from './types.ts';

type Overrides = ContentLanguageState['overrides'];

/** A section's list as last given to the service, with its matched overrides. */
interface SeenList {
  readonly list: readonly Category[];
  readonly byId: ReadonlyMap<string, Category>;
  /** The overrides `matched` was computed from: recomputed when they change. */
  prefs: readonly CategoryPref[] | undefined;
  matched: ReadonlyMap<string, CategoryPref>;
}

/** What the visibility rule reads of one of an item's categories. */
interface CategoryFacts {
  readonly facts: VisibilityFacts;
  readonly override: CategoryVisibility | undefined;
}

const noOverrides = (): Overrides => ({ live: [], movie: [], series: [] });

function initialState(libraryKey: LibraryKey | null, loaded: boolean): ContentLanguageState {
  return { libraryKey, loaded, selection: null, showAdult: false, overrides: noOverrides() };
}

/** A failure as an AppFailure for `save-library`, keeping its code and details. */
function saveFailure(caught: unknown): AppFailure {
  return new AppFailure({ ...toAppError(caught, 'save-library'), op: 'save-library' });
}

const invalid = (): AppFailure =>
  fail('UNKNOWN', 'save-library', { details: 'invalid content-language choice' });

const isCategory = (value: unknown): value is Category =>
  isRecord(value) &&
  isText(value.id) &&
  value.id !== '' &&
  isText(value.name) &&
  Array.isArray(value.langTags);

/** The rule's facts without the adult flag: what the review list and a tick judge. */
const languageFacts = (category: Category): VisibilityFacts => ({
  adult: false,
  langTags: category.langTags,
});

export function createContentLanguageService(
  deps: ContentLanguageServiceDeps,
): ContentLanguageService {
  const { active, library, catalogue, clock, log } = deps;
  const isAdult = deps.isAdult ?? ((category: Category): boolean => category.adult);
  const keyOf = (): LibraryKey | null => active.get()?.libraryKey ?? null;

  const state = writable<ContentLanguageState>(initialState(null, true));
  const selection = derived([state], ([s]) => s.selection);
  /** `undefined` before the first follow, so the first one reads. */
  let followed: LibraryKey | null | undefined;
  /** Bumped at each host change: a read for an older host is dropped. */
  let generation = 0;
  let loading: Promise<void> = Promise.resolve();
  let lists: Partial<Record<CatalogueKind, SeenList>> = {};
  /** The writes, one at a time, in call order. */
  let queue: Promise<void> = Promise.resolve();
  /** Counts the adult switch's changes: a failed write undoes only the latest one. */
  let adultChanges = 0;

  const factsOf = (category: Category): VisibilityFacts => ({
    adult: isAdult(category),
    langTags: category.langTags,
  });

  async function load(libraryKey: LibraryKey, mine: number): Promise<void> {
    if (library === undefined) return;
    try {
      const [prefs, live, movie, series] = await Promise.all([
        library.sourcePrefs(libraryKey),
        library.categoryPrefs(libraryKey, 'live'),
        library.categoryPrefs(libraryKey, 'movie'),
        library.categoryPrefs(libraryKey, 'series'),
      ]);
      if (mine !== generation) return;
      state.set({
        libraryKey,
        loaded: true,
        selection: prefs === undefined ? null : cleanLanguages(prefs.contentLanguages),
        showAdult: prefs?.showAdult === true,
        overrides: { live, movie, series },
      });
    } catch (caught) {
      if (mine !== generation) return;
      log.warn('content languages: the choices could not be read; the defaults apply', {
        code: toAppError(caught, 'load-library').code,
      });
      state.update((s) => ({ ...s, loaded: true }));
    }
  }

  /** The active host now; at a change, starts from the defaults and reads its choices. */
  function follow(): LibraryKey | null {
    const now = keyOf();
    if (now === followed) return now;
    followed = now;
    generation += 1;
    lists = {};
    const reads = now !== null && library !== undefined;
    state.set(initialState(now, !reads));
    loading = reads ? load(now, generation) : Promise.resolve();
    return now;
  }

  const stops: Unsubscribe[] = [
    active.subscribe(() => {
      follow();
    }),
  ];
  follow();
  // An import (US-41) may have changed this host's choices: read again once the writes before it
  // are in; the next choice waits for that read.
  const stopStored = library?.onStored?.(({ libraryKey, imported }) => {
    if (imported !== true || libraryKey !== followed) return;
    const mine = generation;
    loading = loading.then(() => queue).then(() => load(libraryKey, mine));
  });
  if (stopStored !== undefined) stops.push(stopStored);

  /** The active host, once its choices are read; rejects when there is none or it changed. */
  async function hostForWrite(): Promise<LibraryKey> {
    const libraryKey = follow();
    if (libraryKey === null) throw fail('UNKNOWN', 'save-library');
    const mine = generation;
    await loading;
    follow();
    if (generation !== mine) throw fail('UNKNOWN', 'save-library');
    return libraryKey;
  }

  /** Changes the state if it is still `libraryKey`'s. */
  function change(
    libraryKey: LibraryKey,
    fn: (s: ContentLanguageState) => ContentLanguageState,
  ): void {
    if (state.get().libraryKey === libraryKey) state.update(fn);
  }

  /** Runs `write` after the writes before it; a failure rejects this call only. */
  function serial(write: () => Promise<void>): Promise<void> {
    const result = queue.then(write);
    queue = result.catch(() => undefined);
    return result;
  }

  /**
   * Applies a change at once, then writes it. If the write fails and `stillMine` says no newer
   * change replaced this one, `undo` puts the old value back.
   */
  async function applyThenWrite(
    libraryKey: LibraryKey,
    apply: (s: ContentLanguageState) => ContentLanguageState,
    undo: (s: ContentLanguageState) => ContentLanguageState,
    stillMine: (s: ContentLanguageState) => boolean,
    store: () => Promise<void>,
  ): Promise<void> {
    change(libraryKey, apply);
    try {
      await serial(store);
    } catch (caught) {
      change(libraryKey, (s) => (stillMine(s) ? undo(s) : s));
      log.warn('content languages: a choice could not be saved', {
        code: toAppError(caught, 'save-library').code,
      });
      throw saveFailure(caught);
    }
  }

  /** Writes the host's `sourcePrefs` with `patch`, keeping the fields this service doesn't own. */
  async function patchSourcePrefs(
    libraryKey: LibraryKey,
    patch: Partial<Pick<SourcePrefs, 'contentLanguages' | 'showAdult'>>,
  ): Promise<void> {
    if (library === undefined) return;
    const stored = await library.sourcePrefs(libraryKey);
    const languages = stored?.contentLanguages;
    await library.setSourcePrefs({
      libraryKey,
      sort: stored?.sort ?? {},
      showAdult: stored?.showAdult ?? false,
      ...(languages === undefined ? {} : { contentLanguages: languages }),
      ...patch,
      updatedAt: clock.now(),
    });
  }

  async function writePrefs(prefs: readonly CategoryPref[]): Promise<void> {
    if (library === undefined) return;
    for (const pref of prefs) await library.setCategoryPref(pref);
  }

  /** Remembers a section's whole list (a new array = a new list). */
  function remember(kind: CatalogueKind, list: readonly Category[]): SeenList {
    follow();
    const seen = lists[kind];
    if (seen !== undefined && seen.list === list) return seen;
    const next: SeenList = {
      list,
      byId: new Map(list.map((category) => [category.id, category])),
      prefs: undefined,
      matched: new Map(),
    };
    lists[kind] = next;
    return next;
  }

  /** The overrides matched to a remembered list, recomputed when the overrides changed. */
  function matchedIn(kind: CatalogueKind, seen: SeenList): ReadonlyMap<string, CategoryPref> {
    const prefs = state.get().overrides[kind];
    if (seen.prefs !== prefs) {
      seen.matched = matchOverrides(seen.list, prefs);
      seen.prefs = prefs;
    }
    return seen.matched;
  }

  /** The override that applies to `category`, judged as in the section's last list. */
  function overrideFor(kind: CatalogueKind, category: Category): CategoryPref | undefined {
    const prefs = state.get().overrides[kind];
    if (prefs.length === 0) return undefined;
    const seen = lists[kind];
    if (seen?.byId.has(category.id) === true) return matchedIn(kind, seen).get(category.id);
    // Not in a list seen here: as if it were added to the last one.
    const list = seen === undefined ? [category] : [...seen.list, category];
    return matchOverrides(list, prefs).get(category.id);
  }

  /** What the rule reads of each of an item's categories; of the item alone, when it names none. */
  function factsOfItem(kind: ItemKind, item: VisibilityItem): readonly CategoryFacts[] {
    const section: CatalogueKind = kind === 'episode' ? 'series' : kind;
    const own: VisibilityFacts = { adult: false, langTags: item.langTags ?? [] };
    const ids = item.categoryIds ?? [];
    if (ids.length === 0) return [{ facts: own, override: undefined }];
    const seen = lists[section];
    return ids.map((id) => {
      const category = seen?.byId.get(id);
      if (seen !== undefined && category !== undefined) {
        const override = matchedIn(section, seen).get(id)?.visibility;
        return { facts: factsOf(category), override };
      }
      // A library row keeps the IDs it was saved with, and an override its own: by ID only.
      const stored = state.get().overrides[section].find((pref) => pref.categoryId === id);
      return { facts: own, override: stored?.visibility };
    });
  }

  const service: ContentLanguageService = {
    selection,
    // Read-only to callers: `set` and `update` stay here.
    state: { get: () => state.get(), subscribe: (listener) => state.subscribe(listener) },

    ready() {
      follow();
      return loading;
    },

    isVisible(kind, category) {
      follow();
      const s = state.get();
      const override = overrideFor(kind, category)?.visibility;
      return isCategoryVisible(factsOf(category), s.selection, override, s.showAdult);
    },

    visibleCategories(kind, categories) {
      const matched = matchedIn(kind, remember(kind, categories));
      const s = state.get();
      return categories.filter((category) =>
        isCategoryVisible(
          factsOf(category),
          s.selection,
          matched.get(category.id)?.visibility,
          s.showAdult,
        ),
      );
    },

    isItemVisible(kind, item) {
      follow();
      const { selection: languages, showAdult } = state.get();
      if (item.adult === true && !showAdult) return false;
      return factsOfItem(kind, item).some(({ facts, override }) =>
        isCategoryVisible(facts, languages, override, showAdult),
      );
    },

    isRecordVisible(kind, item) {
      if (service.isItemVisible(kind, item)) return true;
      const { selection: languages, showAdult } = state.get();
      if (item.adult === true && !showAdult) return false;
      // As if no language had been read in the name of any.
      return factsOfItem(kind, item).every(({ facts, override }) =>
        isCategoryVisible({ ...facts, langTags: [] }, languages, override, showAdult),
      );
    },

    async review(kind, o) {
      const cached = await catalogue.categories(kind, o);
      return service.reviewOf(kind, cached.data);
    },

    reviewOf(kind, categories): ReviewSection {
      const matched = matchedIn(kind, remember(kind, categories));
      const s = state.get();
      const groups: Record<ReviewGroup, ReviewRow[]> = { yours: [], 'not-sure': [], other: [] };
      let shown = 0;
      for (const category of categories) {
        // Adult categories follow "Show adult categories" alone (US-49 AC4).
        if (isAdult(category)) continue;
        const automatic = isCategoryVisible(languageFacts(category), s.selection, undefined, false);
        const override = matched.get(category.id)?.visibility;
        const ticked = override === undefined ? automatic : override === 'show';
        if (ticked) shown += 1;
        const group = reviewGroup(category.langTags);
        groups[group].push({
          category,
          group,
          shown: ticked,
          automatic,
          changedByYou: override !== undefined,
        });
      }
      const rows = REVIEW_GROUPS.flatMap((group) => groups[group]);
      return {
        kind,
        rows,
        shown,
        total: rows.length,
        groups: {
          yours: groups.yours.length,
          'not-sure': groups['not-sure'].length,
          other: groups.other.length,
        },
      };
    },

    async setSelection(choice: ContentLanguageSelection) {
      const clean = cleanLanguages(choice);
      if (clean === null) throw invalid();
      const libraryKey = await hostForWrite();
      const back = state.get().selection;
      await applyThenWrite(
        libraryKey,
        (s) => ({ ...s, selection: clean }),
        (s) => ({ ...s, selection: back }),
        (s) => s.selection === clean,
        () => patchSourcePrefs(libraryKey, { contentLanguages: clean }),
      );
    },

    async setOverride(kind, category, visibility: CategoryVisibility | null) {
      if (
        !isOneOf(CATALOGUE_KINDS, kind) ||
        !isCategory(category) ||
        (visibility !== null && !isOneOf(['show', 'hide'], visibility))
      ) {
        throw invalid();
      }
      const libraryKey = await hostForWrite();
      const before = state.get().overrides[kind];
      const matched = overrideFor(kind, category);
      const now = clock.now();
      const writes: CategoryPref[] = [];
      let after = before.filter((pref) => pref !== matched && pref.categoryId !== category.id);
      if (visibility !== null) {
        const pref: CategoryPref = {
          libraryKey,
          kind,
          categoryId: category.id,
          visibility,
          nameSnapshot: categoryNameSnapshot(category.name),
          reason: 'user',
          updatedAt: now,
        };
        writes.push(pref);
        after = [...after, pref];
      }
      // An override matched by name moves to this ID; `null` removes the one that applied.
      if (matched !== undefined && (visibility === null || matched.categoryId !== category.id)) {
        writes.push({ ...matched, updatedAt: now, deletedAt: now });
      }
      if (writes.length === 0) return;
      const withKind = (
        s: ContentLanguageState,
        prefs: readonly CategoryPref[],
      ): ContentLanguageState => ({ ...s, overrides: { ...s.overrides, [kind]: prefs } });
      await applyThenWrite(
        libraryKey,
        (s) => withKind(s, after),
        (s) => withKind(s, before),
        (s) => s.overrides[kind] === after,
        () => writePrefs(writes),
      );
    },

    async setShown(kind, category, shown) {
      if (!isCategory(category) || typeof shown !== 'boolean') throw invalid();
      await hostForWrite();
      const automatic = isCategoryVisible(
        languageFacts(category),
        state.get().selection,
        undefined,
        false,
      );
      let visibility: CategoryVisibility | null = null;
      if (shown !== automatic) visibility = shown ? 'show' : 'hide';
      await service.setOverride(kind, category, visibility);
    },

    async setShowAdult(on) {
      if (typeof on !== 'boolean') throw invalid();
      const libraryKey = await hostForWrite();
      const back = state.get().showAdult;
      adultChanges += 1;
      const mine = adultChanges;
      await applyThenWrite(
        libraryKey,
        (s) => ({ ...s, showAdult: on }),
        (s) => ({ ...s, showAdult: back }),
        () => adultChanges === mine,
        () => patchSourcePrefs(libraryKey, { showAdult: on }),
      );
    },

    async resetToAutomatic() {
      const libraryKey = await hostForWrite();
      const before = state.get().overrides;
      const removed = CATALOGUE_KINDS.flatMap((kind) => before[kind]);
      if (removed.length === 0) return 0;
      const now = clock.now();
      const cleared = noOverrides();
      await applyThenWrite(
        libraryKey,
        (s) => ({ ...s, overrides: cleared }),
        (s) => ({ ...s, overrides: before }),
        (s) => s.overrides === cleared,
        () => writePrefs(removed.map((pref) => ({ ...pref, updatedAt: now, deletedAt: now }))),
      );
      log.info('content languages: overrides reset to automatic', { count: removed.length });
      return removed.length;
    },

    dispose() {
      for (const stop of stops) stop();
    },
  };
  return service;
}
