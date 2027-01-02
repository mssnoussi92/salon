// The channel list of a resumed channel, before and after its own list is found (US-16 AC6;
// ./guide-late.ts), over the real lists. Placeholders only.
import { itemKeyOf, type ItemSummary } from '@salon/core/domain';
import { writable, type ChannelBanner, type PlayContext } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { EPG_DELAY_MS } from '../live/now-next.ts';
import {
  ACCOUNT,
  cached,
  categories,
  channels,
  fakeCatalogue,
  settle,
} from '../live/test-support.tsx';
import { createLateGuide } from './guide-late.ts';
import { createChannelGuide, type ChannelGuide, type GuidePanel } from './guide-model.ts';
import { manualClock } from './test-support.tsx';

const LIST = channels(5);
const keyOf = (item: ItemSummary) => itemKeyOf(ACCOUNT.libraryKey, 'live', item.id);
const SECOND = LIST[1] as ItemSummary;
const ALONE: PlayContext = { accountId: ACCOUNT.id, item: SECOND, itemKey: keyOf(SECOND) };
const FOUND: PlayContext = {
  ...ALONE,
  zapList: {
    listId: 'category:100',
    entries: LIST.map((item) => ({ item, itemKey: keyOf(item) })),
    index: 1,
  },
};

function setup() {
  const clock = manualClock();
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(cached(channels(3, 101)));
  const channel = writable<ChannelBanner | null>({ itemKey: ALONE.itemKey, title: 'Channel 2' });
  const tune = vi.fn<(ctx: PlayContext) => void>();
  const made: ChannelGuide[] = [];
  const ctx = { clock, services: {} } as unknown as AppContext;
  const guide = createLateGuide((item) => {
    const one = createChannelGuide({ ctx, catalogue, item, channel, tune });
    made.push(one);
    return one;
  }, ALONE);
  return { clock, catalogue, tune, made, guide };
}

describe('the list found for a resumed channel', () => {
  it('takes the place of none, and whoever follows a store sees it', async () => {
    const { guide, made } = setup();
    const seen: string[] = [];
    const stop = guide.channels.subscribe(({ s }) => seen.push(s));
    expect(guide.channels.get().s).toBe('none');
    guide.take(FOUND);
    expect(seen).toEqual(['ready']);
    expect(guide.channels.get()).toMatchObject({ list: { listId: 'category:100' } });
    guide.open();
    await settle();
    expect(guide.panel.get()).toBe('channels');
    expect(guide.category.get()?.id).toBe('100');
    // The one before is let go: what it still says reaches nobody.
    made[0]?.open();
    expect(guide.panel.get()).toBe('channels');
    stop();
    const before = seen.length;
    guide.select('101');
    await settle();
    guide.dispose();
    expect(seen).toHaveLength(before);
  });

  it('not under the person’s eyes: once the categories they opened are closed', async () => {
    const { guide } = setup();
    const panels: GuidePanel[] = [];
    guide.panel.subscribe((panel) => panels.push(panel));
    guide.open();
    await settle();
    expect(guide.panel.get()).toBe('categories');
    guide.take(FOUND);
    expect(guide.channels.get().s).toBe('none');
    expect(guide.rail.get().s).toBe('ready');
    guide.back();
    expect(guide.channels.get()).toMatchObject({ s: 'ready', list: { listId: 'category:100' } });
    expect(panels).toEqual(['categories', 'closed']);
  });

  it('never, once a channel was chosen in another list', async () => {
    const { guide, tune } = setup();
    guide.open();
    await settle();
    guide.take(FOUND);
    guide.select('101');
    await settle();
    const shown = guide.channels.get();
    if (shown.s !== 'ready' || shown.list.entries[0] === undefined) throw new Error(shown.s);
    guide.choose(shown.list.entries[0]);
    expect(tune.mock.calls[0]?.[0]).toMatchObject({ zapList: { listId: 'category:101' } });
    expect(guide.channels.get()).toMatchObject({ list: { listId: 'category:101' } });
  });

  it('always there, on the upright Fold (J17): in its place at once, with its programmes', async () => {
    const { guide, catalogue, clock } = setup();
    guide.dock(true);
    await settle();
    expect(guide.channels.get().s).toBe('none');
    guide.take(FOUND);
    expect(guide.channels.get()).toMatchObject({ list: { listId: 'category:100' } });
    guide.visible({ start: 0, end: 2 });
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext.mock.calls.map(([items]) => items[0]?.id)).toEqual(['1', '2']);
    guide.dispose();
  });
});
