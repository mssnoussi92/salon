// What the tests of the actors' routes share (UI-23): an index as a build and a stretch leave it, and a
// companion whose film database is a server on loopback, in the test's own time. Invented people only.
import { randomBytes } from 'node:crypto';
import type { RequestListener } from 'node:http';
import type { Category, IndexId, ItemSummary } from '@salon/core/domain';
import { loadConfig } from '../../config.ts';
import { STAGING_ENV, testApp, type TestApp } from '../../test-support.ts';
import { putIndex, sortIndex, withoutFilledAt } from '../search-index/index.test-support.ts';
import { indexFileOf } from '../search-index/index-file.ts';
import { createIndexFiles } from '../search-index/index-files.ts';
import { startMockTmdb, testClock, TOKEN, type MockServer } from '../tmdb/tmdb.test-support.ts';
import { createPeople } from './people.ts';

/** A photo: it begins as a JPEG does, and shows nobody. */
export const photoOf = (bytes: number): Buffer =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(bytes - 3)]);

export interface IndexedTitles {
  readonly indexId: IndexId;
  readonly items: readonly ItemSummary[];
  readonly categories: readonly Category[];
  readonly builtAt: number;
  /** The film database's number of a title, by the provider's ID. Undefined: no stretch came yet. */
  readonly filmOf?: Readonly<Record<string, number>> | undefined;
}

export async function putTitles(
  folder: string,
  { indexId, items, categories, builtAt, filmOf }: IndexedTitles,
): Promise<void> {
  const files = createIndexFiles({ dir: folder, budgetBytes: 1024 ** 2, now: () => 0 });
  await putIndex(files, indexId, items, { categories, builtAt });
  if (filmOf === undefined) return;
  await sortIndex(files, folder, indexId, ({ item: { id } }) => {
    const film = filmOf[id];
    return film === undefined ? undefined : { ratings: 0, years: 0, genres: 0, film };
  });
  withoutFilledAt(indexFileOf(folder, indexId));
}

export interface WithPeople extends TestApp {
  readonly server: MockServer;
  /** The film database's other one, of the photos. */
  readonly photos: MockServer;
  readonly clock: ReturnType<typeof testClock>;
  readonly close: () => Promise<void>;
}

const givesPhoto: RequestListener = (_req, res) => void res.end(photoOf(9_000));

/** The film database is asked by `people` alone: with SALON_TMDB off no pass starts beside it. */
export async function startWithPeople(
  folder: string,
  answer: RequestListener,
  { isOn = true, photo = givesPhoto }: { isOn?: boolean; photo?: RequestListener } = {},
): Promise<WithPeople> {
  const server = await startMockTmdb(answer);
  const photos = await startMockTmdb(photo, 'image.tmdb.org');
  const clock = testClock();
  const config = loadConfig({ ...STAGING_ENV, SALON_INDEX_DIR: folder });
  const none = (): void => undefined;
  const key = {
    ...{ state: () => 'present' as const, read: () => TOKEN },
    ...{ refused: none, accepted: none },
  };
  const people = createPeople({
    ...{ key: isOn ? key : undefined, hasNotice: true, idKey: config.index.hmacKey, clock },
    ...{ log: { info: none, warn: none }, agent: server.agent, photosFrom: photos.to },
  });
  const test = await testApp({ config, people });
  await test.app.ready();
  return {
    ...{ ...test, server, photos, clock },
    async close() {
      await test.app.close();
      await Promise.all([server.close(), photos.close()]);
    },
  };
}
