// Home's Up next (US-34 AC2; 05 §4.5): which series get a card and which episode it plays, without
// repeating Continue watching; the series details read in the background and kept by the feature;
// what OK plays, the same episode from the same place as the series page's main button; and Home
// waiting for Up next before it draws its rows. A manual Clock and stand-ins; placeholders only.
import { itemKeyOf, type ItemSnapshot, type Progress } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { manualClock } from '../player/test-support.tsx';
import { createSeriesDetailModel } from '../series-detail/series-detail-model.ts';
import { createHomeModel, HOME_SLOW_MS, UP_NEXT_WAIT_MS } from './home-model.ts';
import {
  ACCOUNT,
  LIBRARY_KEY,
  episode,
  fakeCatalogue,
  fakeLibrary,
  fakeDetails,
  fakePlayer,
  inProgress,
  lastOfEachSeries,
  played,
  seriesDetail,
  type LibraryContent,
} from './test-support.tsx';
import type { UpNextCard, UpNextMemory } from './types.ts';
import {
  UP_NEXT_FRESH_MS,
  UP_NEXT_LIMIT,
  createUpNext,
  upNextCardOf,
  upNextSeries,
} from './up-next.ts';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const WATCHED = 2990;
const seriesKey = (id: string) => itemKeyOf(LIBRARY_KEY, 'series', id);
const episodeKey = (seriesId: string, season: number, number: number) =>
  itemKeyOf(LIBRARY_KEY, 'episode', episode(seriesId, season, number).id);
/** "Series 40 S02E01": what a card shows and plays, for short expectations. */
const words = (card: UpNextCard): string =>
  `${card.title} ${card.action.kind} ${card.item.name}${card.share === undefined ? '' : ' ▓'}`;

function setUp(
  content: LibraryContent & {
    readonly details?: ReturnType<typeof seriesDetail>[];
    readonly memory?: UpNextMemory;
    /** The catalogue answers only at `release()`, as the network would. */
    readonly hold?: boolean;
  } = {},
) {
  const clock = manualClock();
  const library = fakeLibrary(content);
  const catalogue = fakeCatalogue(content.details);
  const held: (() => void)[] = [];
  if (content.hold === true) {
    const answer = catalogue.seriesDetail.getMockImplementation();
    catalogue.seriesDetail.mockImplementation(
      (id, o) =>
        new Promise((resolve, reject) => {
          held.push(() => {
            void answer?.(id, o).then(resolve, reject);
          });
        }),
    );
  }
  const release = (): void => {
    for (const answer of held.splice(0)) answer();
  };
  const player = fakePlayer();
  const memory: UpNextMemory = content.memory ?? { details: new Map() };
  const ctx = {
    clock,
    navigation: { navigate: vi.fn(() => true) },
    services: { catalogue: catalogue.service, library: library.service },
  } as unknown as AppContext;
  const model = createHomeModel(
    ctx,
    { account: writable(ACCOUNT), player, details: fakeDetails() },
    memory,
  );
  const upNext = () => {
    const row = model.rows.get().find((r) => r.id === 'upnext');
    return row?.id === 'upnext' ? row.items : [];
  };
  return { ctx, model, clock, library, catalogue, player, memory, upNext, release };
}

describe('which series, and which episode (US-34 AC1, AC2)', () => {
  it('a series whose last episode is watched: its next one, across seasons (AC3)', async () => {
    const s = setUp({
      records: [played(episode('40', 1, 3), WATCHED, 5), played(episode('41', 2, 1), WATCHED, 9)],
      details: [seriesDetail('40'), seriesDetail('41')],
    });
    await tick();
    expect(s.upNext().map(words)).toEqual(['Series 41 play S02E02', 'Series 40 play S02E01']);
    expect(s.upNext()[0]?.key).toBe(seriesKey('41'));
    expect(s.upNext()[0]?.image).toBe('http://provider.example:8080/images/series-41.jpg');
  });

  it('a series whose last episode is a Continue watching card has no Up next card', async () => {
    const resuming = played(episode('40', 1, 2), 900, 7);
    const s = setUp({
      continueWatching: [resuming],
      records: [played(episode('40', 1, 1), WATCHED, 5)],
      details: [seriesDetail('40')],
    });
    await tick();
    expect(s.upNext()).toEqual([]);
    // Not even read: its next episode is that card.
    expect(s.catalogue.seriesDetail).not.toHaveBeenCalled();
  });

  it('nor one whose next episode is a Continue watching card: no episode shows twice', async () => {
    // S01E02 was left at 15 min, then S01E01 watched again: next is S01E02, from the start.
    const s = setUp({
      continueWatching: [played(episode('40', 1, 2), 900, 5)],
      records: [played(episode('40', 1, 1), WATCHED, 8)],
      details: [seriesDetail('40')],
    });
    await tick();
    expect(s.upNext()).toEqual([]);
  });

  it('nor a series watched to the end ("Watch again" is the page’s), nor one stopped early', async () => {
    const all = seriesDetail('40', [2]);
    const s = setUp({
      records: [
        played(episode('40', 1, 1), WATCHED, 1),
        played(episode('40', 1, 2), WATCHED, 2),
        played(episode('41', 1, 2), 30, 3),
      ],
      details: [all, seriesDetail('41')],
    });
    await tick();
    // Stopped within 60 s: the same episode again, from its start (CORE-09a open point 2).
    expect(s.upNext().map(words)).toEqual(['Series 41 play S01E02']);
  });

  it('an episode in progress Continue watching no longer holds shows here, with its bar', async () => {
    const s = setUp({
      continueWatching: [],
      records: [played(episode('40', 2, 1), 1500, 3)],
      details: [seriesDetail('40')],
    });
    await tick();
    const [card] = s.upNext();
    expect(card === undefined ? '' : words(card)).toBe('Series 40 resume S02E01 ▓');
    expect(card?.share).toBeCloseTo(0.5);
  });

  it('newest first, at most 20 series; a series left out leaves its place to the next', () => {
    const last = Array.from({ length: UP_NEXT_LIMIT + 3 }, (_, i) =>
      played(episode(String(100 + i), 1, 1), WATCHED, 100 - i),
    );
    const inRow = played(episode('99', 1, 1), 900, 200);
    const list = upNextSeries([inRow, ...last], [inRow]);
    expect(list).toHaveLength(UP_NEXT_LIMIT);
    expect(list[0]?.seriesId).toBe('100');
    expect(list.map((one) => one.seriesId)).not.toContain('99');
    // A record without its series (an old one) is left out.
    const loose: Progress = { ...inProgress('episode', '5'), updatedAt: 300 };
    expect(upNextSeries([loose], [])).toEqual([]);
  });

  it('the series title from the details, else from the record without its code', () => {
    const at = episode('40', 1, 1);
    const record = played(at, WATCHED, 1);
    const one = { key: seriesKey('40'), seriesId: '40', last: record };
    const progressOf = (key: string) => (key === record.itemKey ? record : undefined);
    const bare = { ...seriesDetail('40') };
    delete (bare as { summary?: unknown }).summary;
    expect(upNextCardOf(one, bare, new Set(), progressOf)?.title).toBe('Series 40');
    const other = { ...one, last: { ...record, snapshot: { title: 'Another name' } } };
    expect(upNextCardOf(other, bare, new Set(), progressOf)?.title).toBe('Another name');
    // The player's item: the episode, "Series 40 · S01E02", the record's categories and poster.
    const card = upNextCardOf(one, seriesDetail('40'), new Set(), progressOf);
    expect(card?.item).toMatchObject({
      kind: 'episode',
      id: '40-1x2',
      title: 'Series 40 · S01E02',
      categoryIds: ['30'],
      container: 'mp4',
    });
  });
});

describe('the series details (background reads, the feature’s memory)', () => {
  it('reads each series once, in the background lane, and keeps what it read', async () => {
    const s = setUp({
      records: [played(episode('40', 1, 1), WATCHED, 1), played(episode('41', 1, 1), WATCHED, 2)],
      details: [seriesDetail('40'), seriesDetail('41')],
    });
    await tick();
    expect(s.catalogue.seriesDetail.mock.calls.map(([id, o]) => [id, o?.priority])).toEqual([
      ['41', 'background'],
      ['40', 'background'],
    ]);
    expect([...s.memory.details.keys()]).toEqual([seriesKey('41'), seriesKey('40')]);
    s.model.dispose();
  });

  it('R1 its episode has its series’ year: the record’s, else the details’ (CORE-20)', () => {
    const yearOf = (record: ItemSnapshot['year'], details: ItemSnapshot['year']) => {
      const [of] = upNextSeries(
        [played(episode('40', 1, 1), WATCHED, 1, record === undefined ? {} : { year: record })],
        [],
      );
      const detail = seriesDetail('40');
      if (of === undefined || detail.summary === undefined) throw new Error('no series');
      const summary = details === undefined ? detail.summary : { ...detail.summary, year: details };
      return upNextCardOf(of, { ...detail, summary }, new Set(), () => undefined)?.item;
    };
    expect(yearOf(2021, 2020)?.year).toBe(2021);
    expect(yearOf(undefined, 2020)?.year).toBe(2020);
    expect(yearOf(undefined, undefined)).not.toHaveProperty('year');
  });

  it('Home again: the row is there at once, read again only after 10 minutes', async () => {
    const first = setUp({
      records: [played(episode('40', 1, 1), WATCHED, 1)],
      details: [seriesDetail('40')],
    });
    await tick();
    first.model.dispose();
    const again = setUp({
      records: [played(episode('40', 1, 1), WATCHED, 1)],
      details: [],
      memory: first.memory,
    });
    expect(again.upNext().map(words)).toEqual(['Series 40 play S01E02']);
    expect(again.model.loaded.get()).toBe(true);
    expect(again.catalogue.seriesDetail).not.toHaveBeenCalled();
    again.model.dispose();
    // Ten minutes on: read again; a read that fails keeps the copy known.
    const known = first.memory.details.get(seriesKey('40'));
    if (known === undefined) throw new Error('nothing kept');
    first.memory.details.set(seriesKey('40'), { ...known, readAt: -UP_NEXT_FRESH_MS });
    const later = setUp({
      records: [played(episode('40', 1, 1), WATCHED, 1)],
      details: [],
      memory: first.memory,
    });
    await tick();
    expect(later.catalogue.seriesDetail).toHaveBeenCalledTimes(1);
    expect(later.upNext().map(words)).toEqual(['Series 40 play S01E02']);
  });

  it('a series whose details fail is left out, and isn’t read again on this visit', async () => {
    const s = setUp({
      records: [played(episode('40', 1, 1), WATCHED, 1)],
      details: [seriesDetail('41')],
    });
    await tick();
    expect(s.upNext()).toEqual([]);
    expect(s.model.loaded.get()).toBe(true);
    // Another series joins: only its details are read.
    const more = played(episode('41', 1, 1), WATCHED, 2);
    s.library.records.set(more.itemKey, more);
    s.library.lastEpisodes.set(lastOfEachSeries([...s.library.records.values()]));
    await tick();
    expect(s.catalogue.seriesDetail.mock.calls.map(([id]) => id)).toEqual(['40', '41']);
    expect(s.upNext().map(words)).toEqual(['Series 41 play S01E02']);
  });

  it('a revalidation that changed a series’ details reads them again', async () => {
    const s = setUp({
      records: [played(episode('40', 1, 1), WATCHED, 1), played(episode('40', 1, 2), WATCHED, 2)],
      details: [seriesDetail('40', [2])],
    });
    await tick();
    expect(s.upNext()).toEqual([]);
    // The provider added a season: S02E01 is up next.
    s.catalogue.details.set('40', seriesDetail('40', [2, 1]));
    s.catalogue.revalidated({ ref: { store: 'series-detail', id: '99' }, changed: true });
    s.catalogue.revalidated({ ref: { store: 'series-detail', id: '40' }, changed: false });
    expect(s.catalogue.seriesDetail).toHaveBeenCalledTimes(1);
    s.catalogue.revalidated({ ref: { store: 'series-detail', id: '40' }, changed: true });
    await tick();
    expect(s.upNext().map(words)).toEqual(['Series 40 play S02E01']);
  });

  it('follows the library: an episode watched moves the card on, keeping its key', async () => {
    const s = setUp({
      records: [played(episode('40', 1, 1), WATCHED, 1)],
      details: [seriesDetail('40')],
    });
    await tick();
    const seen = vi.fn();
    s.model.rows.subscribe(seen);
    const next = played(episode('40', 1, 2), WATCHED, 2);
    s.library.records.set(next.itemKey, next);
    s.library.lastEpisodes.set(lastOfEachSeries([...s.library.records.values()]));
    expect(s.upNext().map(words)).toEqual(['Series 40 play S01E03']);
    expect(s.upNext()[0]?.key).toBe(seriesKey('40'));
    expect(seen).toHaveBeenCalledTimes(1);
    // A badge elsewhere: the same cards, nothing drawn again.
    const index = s.library.badges.get();
    s.library.badges.set({ get: (key) => index.get(key), size: 9 });
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('without a catalogue there is no Up next, and Home doesn’t wait for it', () => {
    const library = fakeLibrary({ records: [played(episode('40', 1, 1), WATCHED, 1)] });
    const upNext = createUpNext({
      library: library.service,
      catalogueOf: () => undefined,
      clock: manualClock(),
      memory: { details: new Map() },
    });
    expect(upNext.cards.get()).toEqual([]);
    expect(upNext.settled.get()).toBe(true);
    upNext.dispose();
  });
});

describe('OK on a card (US-34 AC2)', () => {
  it('plays the episode with its series, from its start, with the category hint', async () => {
    const s = setUp({
      records: [played(episode('40', 1, 3), WATCHED, 5, { langTags: ['fr'] })],
      details: [seriesDetail('40')],
    });
    await tick();
    const [card] = s.upNext();
    if (card === undefined) throw new Error('no card');
    s.model.playNext(card);
    expect(s.player.play).toHaveBeenCalledWith(s.ctx.navigation, {
      accountId: ACCOUNT.id,
      item: card.item,
      itemKey: episodeKey('40', 2, 1),
      seriesId: '40',
      langHint: ['fr'],
    });
  });

  it('resumes an episode in progress where it stopped', async () => {
    const s = setUp({
      records: [played(episode('40', 2, 1), 1500, 3)],
      details: [seriesDetail('40')],
    });
    await tick();
    const [card] = s.upNext();
    if (card === undefined) throw new Error('no card');
    s.model.playNext(card);
    expect(s.player.play.mock.calls[0]?.[1]).toMatchObject({
      itemKey: episodeKey('40', 2, 1),
      startAtSec: 1500,
    });
  });

  it('plays what the series page’s main button plays, from the same place', async () => {
    for (const records of [
      [played(episode('40', 1, 3), WATCHED, 5)],
      [played(episode('40', 1, 1), WATCHED, 1), played(episode('40', 2, 2), 1200, 2)],
    ]) {
      const s = setUp({ records, details: [seriesDetail('40')] });
      await tick();
      const [card] = s.upNext();
      if (card === undefined) throw new Error('no card');
      s.model.playNext(card);
      const page = createSeriesDetailModel(
        s.ctx,
        {
          session: { active: writable({ id: ACCOUNT.id, libraryKey: LIBRARY_KEY }) },
          player: s.player,
        },
        { item: null },
        { id: '40' },
      );
      await tick();
      page.playMain();
      const [fromHome, fromPage] = s.player.play.mock.calls.map(([, ctx]) => ctx);
      expect(fromHome?.itemKey).toBe(fromPage?.itemKey);
      expect(fromHome?.startAtSec).toBe(fromPage?.startAtSec);
      expect(fromHome?.seriesId).toBe(fromPage?.seriesId);
      expect(fromHome?.item.title).toBe(fromPage?.item.title);
      page.dispose();
      s.model.dispose();
    }
  });

  it('does nothing with no active account', async () => {
    const clock = manualClock();
    const library = fakeLibrary({ records: [played(episode('40', 1, 1), WATCHED, 1)] });
    const catalogue = fakeCatalogue([seriesDetail('40')]);
    const player = fakePlayer();
    const ctx = {
      clock,
      navigation: { navigate: vi.fn() },
      services: { catalogue: catalogue.service, library: library.service },
    } as unknown as AppContext;
    const model = createHomeModel(ctx, { account: writable(null), player, details: fakeDetails() });
    await tick();
    const row = model.rows.get().find((r) => r.id === 'upnext');
    const card = row?.id === 'upnext' ? row.items[0] : undefined;
    if (card === undefined) throw new Error('no card');
    model.playNext(card);
    expect(player.play).not.toHaveBeenCalled();
  });
});

describe('Home waits for Up next before it draws its rows', () => {
  it('until the details are known…', async () => {
    const s = setUp({
      records: [played(episode('40', 1, 1), WATCHED, 1)],
      details: [seriesDetail('40')],
    });
    expect(s.model.loaded.get()).toBe(false);
    await tick();
    expect(s.model.loaded.get()).toBe(true);
    expect(s.upNext()).toHaveLength(1);
  });

  it('…or 300 ms; a late row joins then, and Home never goes back to loading', async () => {
    const s = setUp({
      records: [played(episode('40', 1, 1), WATCHED, 1)],
      details: [seriesDetail('40'), seriesDetail('41')],
      hold: true,
    });
    s.clock.advance(UP_NEXT_WAIT_MS - 1);
    expect(s.model.loaded.get()).toBe(false);
    s.clock.advance(1);
    expect(s.model.loaded.get()).toBe(true);
    expect(s.upNext()).toEqual([]);
    expect(UP_NEXT_WAIT_MS).toBeLessThan(HOME_SLOW_MS);
    s.release();
    await tick();
    expect(s.upNext()).toHaveLength(1);
    // Another series joins and needs its details: the rows stay.
    const more = played(episode('41', 1, 1), WATCHED, 9);
    s.library.records.set(more.itemKey, more);
    s.library.lastEpisodes.set(lastOfEachSeries([...s.library.records.values()]));
    expect(s.model.loaded.get()).toBe(true);
    expect(s.model.slow.get()).toBe(false);
    s.release();
    await tick();
    expect(s.upNext()).toHaveLength(2);
  });

  it('a late one never takes the first place of "Continue" while Home is on screen (UI-14)', async () => {
    const begun = [inProgress('movie', '1', { updatedAt: 3 })];
    const s = setUp({
      continueWatching: begun,
      records: [played(episode('40', 1, 1), WATCHED, 9)],
      details: [seriesDetail('40')],
      hold: true,
    });
    s.clock.advance(UP_NEXT_WAIT_MS);
    expect(s.model.loaded.get()).toBe(true);
    s.release();
    await tick();
    const [first, second] = s.model.continued.get();
    expect(first).toBe(begun[0]);
    expect(second).toBe(s.upNext()[0]);
    // The next visit has it at its date: the last thing watched.
    const again = createHomeModel(
      s.ctx,
      { account: writable(ACCOUNT), player: s.player, details: fakeDetails() },
      s.memory,
    );
    await tick();
    expect(again.continued.get()).toEqual([s.upNext()[0], begun[0]]);
  });

  it('a slow library: the wait starts once it is read', async () => {
    const s = setUp({ loaded: false, details: [seriesDetail('40')] });
    s.clock.advance(UP_NEXT_WAIT_MS);
    expect(s.model.loaded.get()).toBe(false);
    s.library.state.set({ libraryKey: LIBRARY_KEY, loaded: true });
    expect(s.model.loaded.get()).toBe(true);
    expect(s.model.slow.get()).toBe(false);
    await tick();
  });
});
