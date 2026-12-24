// What the presets are made from (US-64; DESIGN.md §7): the audio order, and the languages that the
// accounts show. Placeholders only.
import { describe, expect, it } from 'vitest';
import type { PresetHousehold } from '../../domain/index.ts';
import { EXPIRED } from '../sources/accounts-view.test-support.ts';
import { flush } from '../../data/catalogue.test-support.ts';
import { openPresetHousehold } from './household.ts';
import { setupHousehold, showing } from './smart.test-support.ts';

describe('openPresetHousehold', () => {
  it('has the audio order, and each language that at least one account shows', async () => {
    const t = await setupHousehold({ shows: { 1: 'FR', 2: 'AR SUB', 3: 'FR AR' } });
    const { value } = await openPresetHousehold(t);
    expect(value.get()).toEqual<PresetHousehold>({
      audio: ['fr', 'ar', 'en'],
      shown: ['fr', 'ar'],
    });
  });

  it('counts all three for a server where nobody chose yet, as its lists do', async () => {
    const t = await setupHousehold({ shows: { 1: 'FR', 2: 'FR' } });
    expect((await openPresetHousehold(t)).value.get().shown).toEqual(['fr', 'ar', 'en']);
  });

  it('is of the one account in use when it is chosen alone, or alone takes part', async () => {
    const shows = { 1: 'FR', 2: 'AR', 3: 'EN' };
    const chosen = await setupHousehold({ shows });
    chosen.isAll.set(false);
    expect((await openPresetHousehold(chosen)).value.get().shown).toEqual(['fr']);

    const ended = [{ n: 1 }, { n: 2, status: EXPIRED }, { n: 3, status: EXPIRED }];
    const alone = await setupHousehold({ accounts: ended, shows });
    expect((await openPresetHousehold(alone)).value.get().shown).toEqual(['fr']);
  });

  it('follows the order, the choices and the accounts', async () => {
    const t = await setupHousehold({ shows: { 1: 'FR', 2: 'FR', 3: 'EN' } });
    const { value } = await openPresetHousehold(t);
    await t.tracks.setPrefs({ ...t.tracks.prefs.get(), audio: ['ar', 'fr', 'en'] });
    expect(value.get()).toEqual({ audio: ['ar', 'fr', 'en'], shown: ['fr', 'en'] });

    await t.choices(2).setSelection(showing('AR'));
    await flush();
    expect(value.get().shown).toEqual(['fr', 'ar', 'en']);

    t.session.answer(3, EXPIRED);
    await flush();
    expect(value.get().shown).toEqual(['fr', 'ar']);
  });

  it('says the last known ones while a switch reads another server’s, never the defaults', async () => {
    const t = await setupHousehold({ shows: { 1: 'FR', 2: 'AR', 3: 'FR' } });
    t.isAll.set(false);
    const { value } = await openPresetHousehold(t);
    const seen: (readonly string[])[] = [];
    value.subscribe(({ shown }) => seen.push(shown));
    // The session closes, then the other one opens.
    t.session.save([{ n: 1 }, { n: 2 }, { n: 3 }], null);
    await flush();
    await t.session.activate(t.session.id(2));
    expect(value.get().shown).toEqual(['fr']);
    await flush();
    expect(seen).toEqual([['ar']]);
  });

  it('takes nothing from a read that a newer one overtook', async () => {
    const t = await setupHousehold({ shows: { 1: 'FR', 2: 'AR', 3: 'EN' } });
    t.isAll.set(false);
    const { value } = await openPresetHousehold(t);
    // The two others' choices are still to be read when one account is chosen again.
    t.isAll.set(true);
    t.isAll.set(false);
    await flush();
    expect(value.get().shown).toEqual(['fr']);
  });

  it('is right when a switch comes while it opens', async () => {
    const t = await setupHousehold({ shows: { 1: 'FR', 2: 'AR', 3: 'FR' } });
    t.isAll.set(false);
    const opening = openPresetHousehold(t);
    await t.session.activate(t.session.id(2));
    expect((await opening).value.get().shown).toEqual(['ar']);
  });

  it('follows nothing once it is disposed of', async () => {
    const t = await setupHousehold({ shows: { 1: 'FR', 2: 'FR', 3: 'FR' } });
    const household = await openPresetHousehold(t);
    household.dispose();
    await t.choices(1).setSelection(showing('AR'));
    await flush();
    expect(household.value.get().shown).toEqual(['fr']);
  });
});
