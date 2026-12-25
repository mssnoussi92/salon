// What the household chose about Salon's own list (US-72 PR 2b; ADR-0024 §2, §7), in the setting
// `smart.categories` over a real salon-library. The schema's own rules are core/schemas/smart.test.ts's.
import { describe, expect, it } from 'vitest';
import type { SmartCategories } from '../../domain/index.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import { openTestLibrary } from '../library/library.test-support.ts';
import { createSmartSetting, SMART_CATEGORIES_SETTING } from '../smart/setting.ts';
import { ownOf } from '../smart/smart.test-support.ts';
import { createSalonChoices } from './choices.ts';

/** As the Salon of before US-72 wrote it. */
const TODAY: SmartCategories = {
  own: [ownOf('a')],
  hidden: ['movies-dub-ar', 'series-top'],
  home: ['own-a'],
};

async function setup(value?: unknown) {
  const lib = await openTestLibrary();
  if (value !== undefined) {
    const record = { key: SMART_CATEGORIES_SETTING, value, updatedAt: 1 };
    await lib.db.put(LIBRARY_STORES.settings, record);
  }
  const start = async () => {
    const setting = createSmartSetting(lib);
    await setting.load();
    return { setting, choices: createSalonChoices(setting) };
  };
  return { ...(await start()), start };
}

describe('the choices about Salon’s own list', () => {
  it('are Salon’s list, Arabic first, until somebody chooses', async () => {
    const { choices } = await setup();
    expect(choices.value.get()).toEqual({
      view: 'salon',
      languages: ['ar', 'fr', 'en'],
      hidden: [],
    });
  });

  it('E9 `smart.categories` of today’s Salon is read as it is; an entry hidden stays hidden', async () => {
    const { setting, choices } = await setup(TODAY);
    expect(setting.value.get()).toEqual(TODAY);
    expect(choices.value.get()).toMatchObject({
      view: 'salon',
      hidden: ['movie/ar/dubbed', 'series/all/top'],
    });
  });

  it('are found again at the next start, and take nothing else of the setting with them', async () => {
    const { choices, start } = await setup(TODAY);
    await choices.setView('provider');
    await choices.setLanguages(['fr', 'en', 'ar']);
    await choices.hide('live/ar/sport');
    const next = await start();
    expect(next.choices.value.get()).toEqual({
      view: 'provider',
      languages: ['fr', 'en', 'ar'],
      hidden: ['movie/ar/dubbed', 'series/all/top', 'live/ar/sport'],
    });
    expect(next.setting.value.get()).toMatchObject({ own: TODAY.own, home: TODAY.home });
  });

  it('hide an entry once, and show again one that was hidden as a preset', async () => {
    const { setting, choices } = await setup(TODAY);
    await choices.hide('movie/ar/dubbed');
    expect(setting.value.get().hidden).toEqual(TODAY.hidden);
    await choices.show('movie/ar/dubbed');
    expect(setting.value.get().hidden).toEqual(['series-top']);
    expect(choices.value.get().hidden).toEqual(['series/all/top']);
  });
});
