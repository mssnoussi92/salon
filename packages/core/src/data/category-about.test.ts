// What a category's name says is kept with its tags (US-72 PR 2a; ADR-0024 §3, §10): stored, served
// from the cache, and read again when either version changes, with nothing asked of the provider and
// nothing else touched. The rules' late arrival is catalogue-repository.test.ts's (CORE-18c); what it
// keeps of the reading is here. Invented names only.
import { describe, expect, it } from 'vitest';
import {
  createCategoryReader,
  createCategoryTagger,
  type CategoryTagger,
} from '../domain/index.ts';
import { CACHE_STORES, openCatalogueCache, type PayloadRecord } from './catalogue-cache.ts';
import { createCatalogueRepository } from './catalogue-repository.ts';
import {
  ACCOUNT,
  category,
  FakeSource,
  films,
  flush,
  NOW,
  RecordingLogger,
  testClock,
} from './catalogue.test-support.ts';
import { createMemoryStorage, type MemoryStorage } from './memory-storage.test-support.ts';
import { createTagRules, WAIT_MS } from './tag-rules.ts';

const READER = createCategoryReader();
const NAMES = [
  category('live', '1', 'FR | SPORT'),
  category('live', '2', 'Tunisia تونس', 1),
  category('live', '3', 'EXAMPLE+', 2),
];
const SAID = [
  { groups: ['fr'], themes: ['sport'], years: [], countries: [], platforms: [] },
  { groups: ['ar'], themes: ['general'], years: [], countries: ['tn'], platforms: [] },
  { groups: ['unsaid'], themes: ['other'], years: [], countries: [], platforms: [] },
];

/** The app as one release starts it, over what is stored. */
async function start(storage: MemoryStorage, tagger: CategoryTagger = READER) {
  const clock = testClock();
  const log = new RecordingLogger();
  const source = new FakeSource();
  source.categories.set('live', NAMES);
  const repo = createCatalogueRepository({
    accountId: ACCOUNT,
    source,
    db: await openCatalogueCache({ storage, log }),
    clock,
    log,
    tagRules: createTagRules({ tagger, clock, log }),
  });
  const events: unknown[] = [];
  repo.onRevalidated((event) => events.push(event));
  return { repo, source, clock, events };
}

/** The reader, as another version of the rules: it reads the same here. */
const version = (number: number): CategoryTagger => ({ ...READER, version: number });
/** As #166 read them, before the platforms (AM-53): without that row, and with fewer words known. */
const BEFORE_PLATFORMS: CategoryTagger = {
  version: 2001,
  load: () =>
    Promise.resolve((list) =>
      list.map((one) => ({
        ...one,
        about: { groups: ['unsaid'], themes: ['other'], years: [], countries: [] },
      })),
    ),
};
/** Rules that never answer. */
const NEVER: CategoryTagger = { version: READER.version, load: () => new Promise(() => undefined) };

describe('what a category’s name says', () => {
  it('is stored with the tags, and the next start reads neither again', async () => {
    const storage = createMemoryStorage();
    const first = await start(storage);
    const { data } = await first.repo.categories('live');
    expect(data.map(({ about }) => about)).toEqual(SAID);
    await flush();
    expect(storage.rows('salon-cache', CACHE_STORES.categories)).toMatchObject([
      { rulesVersion: READER.version, data },
    ]);

    // Rules that never come would make a list that needs them wait.
    const second = await start(storage, NEVER);
    expect(await second.repo.categories('live')).toMatchObject({ origin: 'cache', data });
  });

  it.each([
    ['stored before it was read at all', createCategoryTagger()],
    ['stored before the platforms', BEFORE_PLATFORMS],
    ['stored by other themes', version(READER.version + 1)],
    ['stored by other languages', version(READER.version - 1000)],
  ])('of a list %s, is read again without the provider', async (_, before) => {
    const storage = createMemoryStorage();
    const first = await start(storage, before);
    const saved = films(3);
    first.source.items.set('7', saved);
    await first.repo.categories('live');
    await first.repo.items('movie', '7');
    await flush();
    const kept = storage.rows('salon-cache', CACHE_STORES.items);
    expect(kept).toMatchObject([{ data: saved }]);

    const { repo, source, events } = await start(storage);
    const read = await repo.categories('live');
    expect(read).toMatchObject({ origin: 'cache', stale: false, fetchedAt: NOW });
    expect(read.data.map(({ about }) => about)).toEqual(SAID);
    expect(read.data.map(({ id, name }) => [id, name])).toEqual(
      NAMES.map(({ id, name }) => [id, name]),
    );
    await flush();
    expect(source.calls).toEqual([]);
    expect(events).toEqual([]);
    expect(storage.rows('salon-cache', CACHE_STORES.categories)).toMatchObject([
      { rulesVersion: READER.version, data: read.data },
    ]);
    // The lists of channels and of films stay as they are.
    expect(storage.rows('salon-cache', CACHE_STORES.items)).toEqual(kept);
  });

  it('while the rules can’t be loaded, stays with the names that a refresh leaves', async () => {
    const storage = createMemoryStorage();
    await (await start(storage)).repo.categories('live');
    await flush();

    const { repo, source, clock } = await start(storage, NEVER);
    source.categories.set('live', [...NAMES.slice(0, 2), category('live', '9', 'EN | News', 2)]);
    const read = repo.categories('live', { forceRefresh: true });
    await flush();
    clock.advance(WAIT_MS);
    const { data } = await read;
    expect(data.map(({ langTags }) => langTags)).toEqual([['fr'], ['ar'], []]);
    expect(data.map(({ about }) => about)).toEqual([SAID[0], SAID[1], undefined]);
    // Without the key, not with nothing in it: the list's hash is of what it says.
    expect(data[2]).not.toHaveProperty('about');
    await flush();
    const [row] = storage.rows('salon-cache', CACHE_STORES.categories) as PayloadRecord<unknown>[];
    // So the next start reads the list again.
    expect(row).not.toHaveProperty('rulesVersion');
  });
});
