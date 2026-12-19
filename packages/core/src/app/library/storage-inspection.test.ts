// Storage inspection (US-08 AC5, LIB-05; exit criterion M1-4): after a full round of writes made
// with credentials around, no library record holds a user name, a password or a stream URL. Only
// the `secrets` store holds the secrets (ADR-0007 §6). Placeholders only (AGENTS.md rule 2).
import { describe, expect, it } from 'vitest';
import { itemKeyOf } from '../../domain/index.ts';
import { createRedactor } from '../diagnostics/redactor.ts';
import { createInstallCanary } from './install-canary.ts';
import { LIBRARY_STORES } from './library-db.ts';
import { ACCOUNT, LIBRARY, VERSION_1_ROWS, openTestLibrary } from './library.test-support.ts';
import { createLibrarySecretStore } from './secret-store.ts';

// Made-up values the redactor can match exactly ('user' alone is also a CategoryPref reason).
const USER = 'zqUSER1';
const PASS = 'zqPASS1';
const STREAM = `http://provider.example:8080/movie/${USER}/${PASS}/1.mkv`;

describe('storage inspection of salon-library (US-08 AC5)', () => {
  it('holds the credentials in `secrets` only, and no stream URL anywhere', async () => {
    const { db, repo, clock, log, storage } = await openTestLibrary();
    const canary = createInstallCanary({
      db,
      boot: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
      randomBytes: () => new Array<number>(16).fill(7),
      clock,
      log,
    });
    await canary.check();
    await createLibrarySecretStore({ db }).set(ACCOUNT, { username: USER, password: PASS });
    // The account record as CORE-11a writes it: no secrets (03 §5.2).
    await db.put(LIBRARY_STORES.accounts, VERSION_1_ROWS.accounts?.[0]);

    // Every library write, each given a credential or a stream URL it must not keep.
    const leaks = { url: STREAM, username: USER, password: PASS };
    const film = itemKeyOf(LIBRARY, 'movie', '1');
    await repo.setFavourite(
      {
        itemKey: film,
        libraryKey: LIBRARY,
        kind: 'movie',
        snapshot: { title: 'Example 1', image: STREAM, ...leaks } as never,
        ...leaks,
      } as never,
      true,
    );
    await repo.saveProgress({
      itemKey: film,
      libraryKey: LIBRARY,
      kind: 'movie',
      positionSec: 120,
      snapshot: {
        title: 'Example 1',
        image: `http://provider.example:8080/player_api.php?username=${USER}&password=${PASS}`,
      },
      ...leaks,
    } as never);
    await repo.saveProgress({
      itemKey: itemKeyOf(LIBRARY, 'episode', '2'),
      libraryKey: LIBRARY,
      kind: 'episode',
      positionSec: 60,
      snapshot: { title: 'Example 2', image: `http://${USER}:${PASS}@provider.example:8080/2.jpg` },
    });
    await repo.setItemPrefs({
      itemKey: film,
      audioTrack: { index: 0, ...leaks },
      updatedAt: 0,
      ...leaks,
    });
    await repo.setCategoryPref({
      libraryKey: LIBRARY,
      kind: 'movie',
      categoryId: '10',
      visibility: 'hide',
      nameSnapshot: 'example category',
      reason: 'user',
      updatedAt: 0,
      ...leaks,
    });
    await repo.setSourcePrefs({
      libraryKey: LIBRARY,
      contentLanguages: { fr: true, ar: false, en: false, sub: false, ...leaks },
      sort: {},
      showAdult: false,
      updatedAt: 0,
      ...leaks,
    });
    await repo.setFavourite(
      { itemKey: film, libraryKey: LIBRARY, kind: 'movie', snapshot: { title: 'Example 1' } },
      false,
    );

    // The redactor's rules with these secrets: exact strings, stream paths, credential parameters
    // and user info. A stored record must come out of it unchanged.
    const redactor = createRedactor();
    redactor.setSecrets([USER, PASS]);
    const libraryStores = Object.values(LIBRARY_STORES).filter((s) => s !== LIBRARY_STORES.secrets);
    const records = libraryStores.flatMap((store) =>
      storage.rows('salon-library', store).map((row) => [store, JSON.stringify(row)] as const),
    );
    for (const [store, text] of records) {
      expect(redactor.redact(text), `${store}: ${text}`).toBe(text);
    }
    // meta (4), accounts, favourites, progress (2), itemPrefs, categoryPrefs, sourcePrefs.
    expect(records).toHaveLength(11);
    expect(storage.rows('salon-library', LIBRARY_STORES.secrets)).toEqual([
      { accountId: ACCOUNT, secrets: { username: USER, password: PASS } },
    ]);
  });
});
