// A device that has its lists and the household's choices, the day the language rules change
// (CORE-18c; ADR-0019 §1 to §3): version 1's tags are made again from the stored names, with nothing
// downloaded, and what the household chose stays. Invented names only.
import { expect, it } from 'vitest';
import {
  ACCOUNT,
  category,
  FakeSource,
  flush,
  RecordingLogger,
  testClock,
} from '../../data/catalogue.test-support.ts';
import { createCatalogueRepository, createTagRules, openCatalogueCache } from '../../data/index.ts';
import { createMemoryStorage } from '../../data/memory-storage.test-support.ts';
import { createCategoryTagger, type ContentLanguageRules } from '../../domain/index.ts';
import { RULES_V1 } from '../../domain/language/rules.test-support.ts';
import { writable } from '../../ports/index.ts';
import { LIBRARY, openTestLibrary } from '../library/library.test-support.ts';
import { createContentLanguageService } from './content-language-service.ts';

it('the stored categories are read by version 2 at the next load, and every choice is kept', async () => {
  const storage = createMemoryStorage();
  const clock = testClock();
  const log = new RecordingLogger();
  const { repo: library } = await openTestLibrary();
  const names = {
    1: 'FR • Example',
    2: 'TR • Example',
    3: 'DE • Example',
    4: 'EU | EN | Example',
    5: 'Example Kids',
    6: 'VIP • AR • Example',
  };

  /** The app as one release starts it: its own repository and service, over what is stored. */
  const start = async (languageRules?: ContentLanguageRules) => {
    const source = new FakeSource();
    source.categories.set(
      'live',
      Object.entries(names).map(([id, name], order) => category('live', id, name, order)),
    );
    const catalogue = createCatalogueRepository({
      accountId: ACCOUNT,
      source,
      db: await openCatalogueCache({ storage, log }),
      clock,
      log,
      tagRules: createTagRules({ tagger: createCategoryTagger(languageRules), clock, log }),
    });
    const service = createContentLanguageService({
      active: writable({ libraryKey: LIBRARY }),
      library,
      catalogue,
      clock,
      log,
    });
    await service.ready();
    const { data } = await catalogue.categories('live');
    await flush();
    const shown = service.visibleCategories('live', data).map(({ id }) => id);
    return { source, service, data, shown };
  };

  const before = await start(RULES_V1);
  expect(before.source.count('listCategories')).toBe(1);
  expect(before.data.flatMap(({ langTags }) => langTags)).toEqual([]);
  expect(before.shown).toEqual(['1', '2', '3', '4', '5', '6']);
  const selection = { fr: true, ar: true, en: false, sub: true };
  await before.service.setSelection(selection);
  const [french, , german] = before.data;
  if (french === undefined || german === undefined) throw new Error('no category');
  // Against what version 2 will say of each.
  await before.service.setOverride('live', french, 'hide');
  await before.service.setOverride('live', german, 'show');

  const after = await start();
  expect(after.source.count('listCategories')).toBe(0);
  expect(after.data.map(({ langTags }) => langTags)).toEqual([
    ['fr'],
    ['other'],
    ['other'],
    ['en'],
    [],
    ['ar'],
  ]);
  expect(after.service.selection.get()).toEqual(selection);
  // 1 hidden and 3 shown by hand, 2 and 4 hidden by the rules, 5 not sure.
  expect(after.shown).toEqual(['3', '5', '6']);

  // Stored so: the start after that has nothing to make again.
  const later = await start();
  expect(later.data).toEqual(after.data);
  expect(later.shown).toEqual(after.shown);
});
