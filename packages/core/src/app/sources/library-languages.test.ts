// Each library's choices (CORE-19d1; ADR-0020 §4.3, §4.4; ADR-0019 §3), over a real salon-library.
// Placeholders only (AGENTS.md rule 2).
import { describe, expect, it } from 'vitest';
import { category, failureOf, NOW } from '../../data/catalogue.test-support.ts';
import { fail, type LibraryKey } from '../../domain/index.ts';
import { writable } from '../../ports/index.ts';
import { createContentLanguageService } from '../languages/content-language-service.ts';
import { LIBRARY, openTestLibrary, OTHER_LIBRARY } from '../library/library.test-support.ts';
import { createLibraryLanguages } from './library-languages.ts';

const NEWS = { ...category('live', '10', 'FR | Example News'), langTags: ['fr'] as const };
const ADULT = category('live', '11', 'Example 18+');
const ONLY_ARABIC = { fr: false, ar: true, en: false, sub: false };

async function setup() {
  const lib = await openTestLibrary();
  await lib.repo.setSourcePrefs({
    libraryKey: OTHER_LIBRARY,
    sort: { movie: 'added' },
    showAdult: true,
    contentLanguages: ONLY_ARABIC,
    updatedAt: NOW,
  });
  const active = writable<{ readonly libraryKey: LibraryKey } | null>({ libraryKey: LIBRARY });
  const languages = createContentLanguageService({
    active,
    library: lib.repo,
    catalogue: { categories: () => Promise.reject(fail('UNKNOWN', 'load-categories')) },
    clock: lib.clock,
    log: lib.log,
  });
  await languages.ready();
  const choices = createLibraryLanguages({
    languages,
    library: lib.repo,
    clock: lib.clock,
    log: lib.log,
  });
  let changes = 0;
  choices.onChanged(() => {
    changes += 1;
  });
  return { ...lib, active, languages, choices, changes: () => changes };
}

describe('createLibraryLanguages', () => {
  it("the app's service for the library of the account in use; another library's own choices, read once", async () => {
    const t = await setup();
    expect(t.choices.of(LIBRARY)).toBe(t.languages);
    const other = t.choices.of(OTHER_LIBRARY);
    await other.ready();
    expect(t.choices.of(OTHER_LIBRARY)).toBe(other);
    expect(other.state.get()).toMatchObject({ selection: ONLY_ARABIC, showAdult: true });
    // The keyword list marks an adult category there too (US-49 AC1), shown by that server's switch.
    expect(other.visibleCategories('live', [NEWS, ADULT])).toEqual([ADULT]);
    // Reading them is no change.
    expect(t.changes()).toBe(0);
  });

  it("a change in either library is one change; another library's is written to it alone", async () => {
    const t = await setup();
    const other = t.choices.of(OTHER_LIBRARY);
    await other.ready();
    await other.setOverride('live', NEWS, 'show');
    expect(t.changes()).toBe(1);
    expect(await t.repo.categoryPrefs(LIBRARY, 'live')).toEqual([]);
    expect(await t.repo.categoryPrefs(OTHER_LIBRARY, 'live')).toMatchObject([
      { categoryId: '10', visibility: 'show', nameSnapshot: 'fr example news' },
    ]);
    await t.languages.setShowAdult(true);
    expect(t.changes()).toBe(2);
  });

  it('a switch: one service at a time holds a library, so a choice made in one is known to the other', async () => {
    const t = await setup();
    const before = t.choices.of(OTHER_LIBRARY);
    await before.setOverride('live', NEWS, 'show');
    const first = t.changes();
    t.active.set({ libraryKey: OTHER_LIBRARY });
    expect(t.choices.of(OTHER_LIBRARY)).toBe(t.languages);
    await t.languages.ready();
    // Said once, when its choices are read: never with the defaults that stand in for them.
    expect(t.changes()).toBe(first + 1);
    expect(t.languages.state.get().overrides.live).toHaveLength(1);
    await t.languages.setOverride('live', NEWS, 'hide');

    t.active.set({ libraryKey: LIBRARY });
    const after = t.choices.of(OTHER_LIBRARY);
    expect(after).not.toBe(before);
    await after.ready();
    expect(after.state.get().overrides.live).toMatchObject([{ visibility: 'hide' }]);
    // The one let go says nothing any more.
    const seen = t.changes();
    await before.setOverride('live', ADULT, 'hide');
    expect(t.changes()).toBe(seen);
  });

  it('the account in use gone (none active): each library has its own; dispose ends the changes', async () => {
    const t = await setup();
    t.active.set(null);
    const own = t.choices.of(LIBRARY);
    expect(own).not.toBe(t.languages);
    await own.ready();
    const seen = t.changes();
    t.choices.dispose();
    await own.setOverride('live', NEWS, 'hide');
    t.active.set({ libraryKey: LIBRARY });
    await t.languages.ready();
    expect(t.changes()).toBe(seen);
  });

  it('a write that fails puts the choice back and rejects, as in the app’s service', async () => {
    const t = await setup();
    const other = t.choices.of(OTHER_LIBRARY);
    await other.ready();
    t.repo.setCategoryPref = () => Promise.reject(fail('STORAGE_FULL', 'save-library'));
    expect((await failureOf(other.setOverride('live', NEWS, 'show'))).code).toBe('STORAGE_FULL');
    expect(other.state.get().overrides.live).toEqual([]);
  });
});
