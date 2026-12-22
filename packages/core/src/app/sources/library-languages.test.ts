// Each library's choices (CORE-19d; ADR-0020 §4.3, §4.4; ADR-0019 §3; US-68), over a real
// salon-library: accounts 1, 2 and 3 of the fake session, each on its own server unless a test says
// otherwise, account 1 in use. Placeholders only (AGENTS.md rule 2).
import { describe, expect, it } from 'vitest';
import { category, failureOf, NOW } from '../../data/catalogue.test-support.ts';
import { fail, type Category, type LibraryKey } from '../../domain/index.ts';
import { writable } from '../../ports/index.ts';
import { createContentLanguageService } from '../languages/content-language-service.ts';
import { openTestLibrary } from '../library/library.test-support.ts';
import {
  EXPIRED,
  fakeService,
  fakeSession,
  LATER,
  nameOf,
  recordOf,
  type Saved,
} from './accounts-view.test-support.ts';
import { createLibraryLanguages } from './library-languages.ts';
import type { SavedLibrary } from './types.ts';

const LIBRARY = recordOf(1).libraryKey;
const OTHER_LIBRARY = recordOf(2).libraryKey;
const NEWS = { ...category('live', '10', 'FR | Example News'), langTags: ['fr'] as const };
const KIDS = { ...category('live', '12', 'AR | Example Kids'), langTags: ['ar'] as const };
const ADULT = category('live', '11', 'Example 18+');
const ONLY_ARABIC = { fr: false, ar: true, en: false, sub: false };

async function setup(saved: readonly Saved[] = [{ n: 1 }, { n: 2 }, { n: 3 }]) {
  const lib = await openTestLibrary();
  await lib.repo.setSourcePrefs({
    libraryKey: OTHER_LIBRARY,
    sort: { movie: 'added' },
    showAdult: true,
    contentLanguages: ONLY_ARABIC,
    updatedAt: NOW,
  });
  const session = fakeSession();
  session.save(saved);
  const active = writable<{ readonly libraryKey: LibraryKey } | null>({ libraryKey: LIBRARY });
  const languages = createContentLanguageService({
    active,
    library: lib.repo,
    catalogue: { categories: () => Promise.reject(fail('UNKNOWN', 'load-categories')) },
    clock: lib.clock,
    log: lib.log,
  });
  await languages.ready();
  /** The category lists read through AccountCatalogues, as `<n>:<kind>`. */
  const asked: string[] = [];
  const choices = createLibraryLanguages({
    languages,
    library: lib.repo,
    accounts: session.accounts,
    account: (id) => session.records.get(id),
    catalogues: {
      of: (id) => ({
        ...fakeService([]),
        categories: (kind) => {
          asked.push(`${nameOf(id)}:${kind}`);
          const data: Category[] = [NEWS, KIDS, ADULT];
          return Promise.resolve({ data, fetchedAt: NOW, stale: false, origin: 'cache' });
        },
      }),
    },
    clock: lib.clock,
    log: lib.log,
  });
  let changes = 0;
  choices.onChanged(() => {
    changes += 1;
  });
  return { ...lib, session, active, languages, choices, asked, changes: () => changes };
}

/** An entry as `<port of its server>: <accounts> from <the account its lists are read from>`. */
const entryOf = ({ libraryKey, accountIds, readFrom }: SavedLibrary): string =>
  `${libraryKey.slice(-1)}: ${accountIds.map(nameOf).join(' ')} from ${nameOf(readFrom)}`;

describe('the servers among the saved accounts (ADR-0020 §4.4; US-68 AC1)', () => {
  it('one entry per server, in saved order, every saved account named, one that takes no part too', async () => {
    const t = await setup([{ n: 1 }, { n: 2, status: EXPIRED }, { n: 3, host: 1 }, { n: 4 }]);
    expect(t.choices.libraries.get().map(entryOf)).toEqual([
      '1: 1 3 from 1',
      '2: 2 from 2',
      '4: 4 from 4',
    ]);
  });

  it('its lists are read from the account in use on it, else the first that takes part, else the first', async () => {
    const shared = [{ n: 1 }, { n: 2, status: EXPIRED }, { n: 3, host: 2 }, { n: 4, host: 2 }];
    const t = await setup(shared);
    const last = (): string | undefined => t.choices.libraries.get().map(entryOf)[1];
    expect(last()).toBe('2: 2 3 4 from 3');
    await t.session.activate(t.session.id(4));
    expect(last()).toBe('2: 2 3 4 from 4');
    t.session.answer(3, EXPIRED);
    t.session.answer(4, EXPIRED);
    await t.session.activate(t.session.id(1));
    expect(last()).toBe('2: 2 3 4 from 2');
  });

  it('a new value only when an entry changed: a status check that moves nobody says nothing', async () => {
    const t = await setup();
    const seen: number[] = [];
    t.choices.libraries.subscribe((libraries) => seen.push(libraries.length));
    t.session.answer(2, { ...LATER, checkedAt: NOW });
    t.session.answer(3, EXPIRED);
    expect(seen).toEqual([]);
    t.session.save([{ n: 1 }, { n: 3 }]);
    expect(seen).toEqual([2]);
  });
});

describe("another server's choices, whole (US-68 AC2, AC3)", () => {
  it('its switches, its review list from an account of its own, a tick and Reset, all on that server alone', async () => {
    const t = await setup();
    const other = t.choices.of(OTHER_LIBRARY);
    await other.ready();
    expect(other.selection.get()).toEqual(ONLY_ARABIC);
    const review = await other.review('live');
    expect(t.asked).toEqual(['2:live']);
    // Adult categories are never listed (US-49 AC4).
    expect(review.rows.map(({ category: { id }, shown }) => [id, shown])).toEqual([
      ['10', false],
      ['12', true],
    ]);

    await other.setShown('live', NEWS, true);
    await other.setSelection({ ...ONLY_ARABIC, en: true });
    expect(other.isVisible('live', NEWS)).toBe(true);
    expect(await t.repo.categoryPrefs(OTHER_LIBRARY, 'live')).toHaveLength(1);
    expect((await t.repo.sourcePrefs(OTHER_LIBRARY))?.contentLanguages).toMatchObject({ en: true });
    // The server of the account in use keeps its own.
    await t.languages.setOverride('live', NEWS, 'hide');
    expect(t.languages.selection.get()).toBeNull();

    expect(await other.resetToAutomatic()).toBe(1);
    expect(await t.repo.categoryPrefs(OTHER_LIBRARY, 'live')).toEqual([]);
    expect(await t.repo.categoryPrefs(LIBRARY, 'live')).toHaveLength(1);
  });

  it('a server no saved account is on any more: its review list rejects, nobody is asked', async () => {
    const t = await setup();
    const other = t.choices.of(OTHER_LIBRARY);
    t.session.save([{ n: 1 }]);
    expect(await failureOf(other.review('live'))).toMatchObject({
      code: 'UNKNOWN',
      op: 'load-categories',
    });
    expect(t.asked).toEqual([]);
  });
});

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
