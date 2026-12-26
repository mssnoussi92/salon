// Live TV's model with adult categories and channels (US-49 AC1; PAR-02 lite), over the real
// ContentLanguageService (CORE-18b) in a page session with the root's adult rule: hidden by default,
// shown by the switch, hidden again at once; an adult category's channels are marked adult, so the
// player, its zap list and a star keep them hidden with the adult categories. Placeholders only.
import {
  adultCategoryRule,
  createContentLanguageService,
  type ContentLanguageService,
} from '@salon/core/app';
import type { Category, ItemSummary } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { AppContext, Navigation } from '../../shell/types.ts';
import { manualClock } from '../player/test-support.tsx';
import type { PlayerLauncher } from '../player/types.ts';
import { createLiveModel, type LiveModel } from './live-model.ts';
import {
  ACCOUNT,
  cached,
  categories,
  channels,
  fakeCatalogue,
  type FakeCatalogue,
} from './test-support.tsx';
import type { LiveAccount, LiveShared } from './types.ts';

/** Lets the catalogue's answers reach the model. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const LOG = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Category 1, one adult by its name's keyword, one by the panel's flag. */
const CATEGORIES: readonly Category[] = (() => {
  const [first, second, third] = categories(3);
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error('three categories');
  }
  return [first, { ...second, name: 'Example Adult' }, { ...third, adult: true }];
})();

/** Category 1's channels: the second is marked adult by the panel (`is_adult = 1`). */
const LIST: Readonly<Record<string, readonly ItemSummary[]>> = {
  '100': channels(3).map((channel) => (channel.id === '2' ? { ...channel, adult: true } : channel)),
  '101': channels(2, 11).map((channel) => ({ ...channel, categoryIds: ['101'] })),
};

const models: LiveModel[] = [];
afterEach(() => {
  for (const model of models.splice(0)) model.dispose();
});

async function setup(): Promise<{
  readonly model: LiveModel;
  readonly catalogue: FakeCatalogue;
  readonly languages: ContentLanguageService;
  readonly play: Mock<PlayerLauncher['play']>;
}> {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached([...CATEGORIES]));
  catalogue.items.mockImplementation((_kind, id) => Promise.resolve(cached([...(LIST[id] ?? [])])));
  const active = writable<LiveAccount | null>(ACCOUNT);
  const languages = createContentLanguageService({
    active,
    catalogue,
    clock: manualClock(),
    log: LOG,
    isAdult: adultCategoryRule(),
  });
  const play = vi.fn<PlayerLauncher['play']>(() => true);
  const shared: LiveShared = {
    session: { active },
    player: { play, lastChannel: () => null },
    visit: null,
    salon: null,
    chosen: null,
    lists: null,
  };
  const ctx = {
    clock: manualClock(),
    services: { catalogue, languages },
    navigation: {
      navigate: vi.fn<Navigation['navigate']>(() => true),
      back: vi.fn<Navigation['back']>(() => true),
    },
  } as unknown as AppContext;
  const model = createLiveModel(ctx, shared, {});
  models.push(model);
  await flush();
  return { model, catalogue, languages, play };
}

const railIds = (model: LiveModel): string[] => {
  const state = model.rail.get();
  return state.s === 'ready' ? state.shown.map((category) => category.id) : [];
};

const channelIds = (model: LiveModel): string[] => model.channels.get().map((c) => c.id);

async function showAdult(languages: ContentLanguageService, on: boolean): Promise<void> {
  await languages.setShowAdult(on);
  await flush();
}

describe('adult categories and channels in Live TV (US-49 AC1)', () => {
  it('are hidden by default: the rail and the channel the panel marks adult', async () => {
    const { model } = await setup();
    expect(railIds(model)).toEqual(['100']);
    expect(channelIds(model)).toEqual(['1', '3']);
  });

  it('show with the switch and hide again at once, in the same category, without a request', async () => {
    const { model, catalogue, languages } = await setup();
    const list = model.channels.get();
    await showAdult(languages, true);
    expect(railIds(model)).toEqual(['100', '101', '102']);
    expect(channelIds(model)).toEqual(['1', '2', '3']);
    await showAdult(languages, false);
    expect(channelIds(model)).toEqual(['1', '3']);
    // The same category stays selected and its list isn't asked again.
    expect(model.selected.get()?.id).toBe('100');
    expect(model.channels.get()).toEqual(list);
    expect(catalogue.items).toHaveBeenCalledOnce();
  });

  it('an adult category’s channels are marked adult, so what the player keeps hides with them', async () => {
    const { model, languages, play } = await setup();
    await showAdult(languages, true);
    model.select('101');
    await flush();
    expect(model.channels.get().map((c) => [c.id, c.adult])).toEqual([
      ['11', true],
      ['12', true],
    ]);
    const [first] = model.channels.get();
    if (first === undefined) throw new Error('a channel');
    model.play(first);
    expect(play.mock.calls[0]?.[1].item).toMatchObject({ id: '11', adult: true });
    // Hidden again: the adult category gives way to the first one.
    await showAdult(languages, false);
    expect(model.selected.get()?.id).toBe('100');
    expect(channelIds(model)).toEqual(['1', '3']);
  });
});
