// The household of the smart categories' tests (US-64), imported by tests only: accounts 1, 2 and 3
// of the fake session, each on its own server, 1 in use, over a real salon-library; what each library
// shows is LibraryLanguages' own. Placeholders and invented names only (AGENTS.md rule 2).
import { NOW } from '../../data/catalogue.test-support.ts';
import {
  fail,
  parseIndexId,
  type AccountId,
  type ContentLanguageSelection,
  type SmartCategory,
  type SmartFilter,
} from '../../domain/index.ts';
import { derived, writable } from '../../ports/index.ts';
import { createContentLanguageService } from '../languages/content-language-service.ts';
import { openTestLibrary } from '../library/library.test-support.ts';
import { createTrackService } from '../playback/track-settings.ts';
import type { IndexRef } from '../search/types.ts';
import {
  fakeService,
  fakeSession,
  recordOf,
  type Saved,
} from '../sources/accounts-view.test-support.ts';
import { createLibraryLanguages } from '../sources/library-languages.ts';
import { areTogether, takingPartOf } from '../sources/taking-part.ts';

/** `FR AR` as the switches say it. */
export const showing = (languages: string): ContentLanguageSelection => ({
  fr: languages.includes('FR'),
  ar: languages.includes('AR'),
  en: languages.includes('EN'),
  sub: languages.includes('SUB'),
});

/** One that the household made. */
export const ownOf = (id: string, filter: Partial<SmartFilter> = {}): SmartCategory => ({
  id: `own-${id}`,
  name: `Evenings ${id}`,
  filter: { v: 1, kind: 'movie', ratingMin: 7, ...filter },
});

interface Options {
  readonly accounts?: readonly Saved[];
  /** What each account's server shows, as {@link showing} reads it. Default: nobody chose yet. */
  readonly shows?: Readonly<Record<number, string>>;
}

export async function setupHousehold({
  accounts = [{ n: 1 }, { n: 2 }, { n: 3 }],
  shows = {},
}: Options = {}) {
  const lib = await openTestLibrary();
  const { db, clock, log, repo } = lib;
  for (const [n, languages] of Object.entries(shows)) {
    await repo.setSourcePrefs({
      libraryKey: recordOf(Number(n)).libraryKey,
      sort: {},
      showAdult: false,
      contentLanguages: showing(languages),
      updatedAt: NOW,
    });
  }
  const session = fakeSession();
  session.save(accounts);
  const account = (id: AccountId) => session.records.get(id);

  // --- All accounts, or the one in use ---
  const isAll = writable(true);
  const takingPart = derived([session.accounts], ([views]) => takingPartOf(views));
  const together = derived(
    [isAll, takingPart, session.accounts],
    ([all, ids, views]) => all && areTogether(views, ids),
  );

  // --- What each library shows ---
  const own = createContentLanguageService({
    active: derived([session.accounts], ([views]) => {
      const inUse = views.find((one) => one.isActive);
      return inUse === undefined ? null : (account(inUse.id) ?? null);
    }),
    library: repo,
    catalogue: { categories: () => Promise.reject(fail('UNKNOWN', 'load-categories')) },
    clock,
    log,
  });
  const languages = createLibraryLanguages({
    ...{ languages: own, library: repo, accounts: session.accounts, account, clock, log },
    catalogues: { of: () => fakeService([]) },
  });

  // --- The indexes, as this device knows them ---
  const refs = new Map<AccountId, IndexRef>();
  const built = (n: number, builtAt = NOW): void => {
    const indexId = parseIndexId(String(n).padStart(32, '0')) as IndexRef['indexId'];
    refs.set(session.id(n), { indexId, builtAt });
  };
  for (const { n } of accounts) built(n);

  return {
    ...lib,
    session,
    isAll,
    built,
    indexes: { refOf: (id: AccountId) => refs.get(id) ?? null },
    tracks: createTrackService({ db, clock, log }),
    accounts: session.accounts,
    account,
    view: { together, takingPart },
    languages,
    /** The choices of account `n`'s server. */
    choices: (n: number) => languages.of(recordOf(n).libraryKey),
  };
}
