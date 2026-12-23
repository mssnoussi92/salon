// The player over a film or an episode of another saved account, on another server (US-69,
// CHORE-SHELL-15; ADR-0020 §12; 05 §4.11.8): the film before and after it, and the episode after
// it, come from that account's catalogue and start where that server's library left them; the
// category read for a film without its list keeps what that server's content languages show
// (ADR-0019 §3). Both servers use the same item and category IDs here, so an answer from the
// account in use's library or choices would show. The real shell, focus engine and player screen,
// a manual Clock. Placeholders only.
import type { LibraryService } from '@salon/core/app';
import { itemKeyOf, type ItemKey, type ItemSummary, type LibraryKey } from '@salon/core/domain';
import type { PlayContext } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TogetherLists } from '../../shell/types.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import {
  ACCOUNT,
  cached,
  categories,
  fakeCatalogue,
  fakeLanguages,
  type FakeCatalogue,
} from '../browse/test-support.tsx';
import { fakePages, OTHER } from '../movie-detail/test-support.tsx';
import { episodeItem } from '../series-detail/episodes.ts';
import { playerEn } from './messages.en.ts';
import {
  contextOf,
  filmContextOf,
  filmList,
  settle,
  startPlayer,
  stopPlayers,
  type Player,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const SETTLE_MS = 400;
const FILMS = filmList(4);
const FILM_3 = FILMS[2] as ItemSummary;
const keyOf = (libraryKey: LibraryKey, item: ItemSummary) =>
  itemKeyOf(libraryKey, item.kind, item.id);

/** One server's library: where it left each item, by its ID, and no other server's items. */
const libraryOf = (
  libraryKey: LibraryKey,
  left: Readonly<Record<string, number>>,
): LibraryService => {
  const at = new Map(
    [FILM_3, NEXT_EPISODE].map((item) => [keyOf(libraryKey, item), left[item.id]] as const),
  );
  return {
    resumeAt: (key: ItemKey) => at.get(key),
    progressOf: () => undefined,
  } as unknown as LibraryService; // only what the player reads
};

const SERIES: ItemSummary = {
  kind: 'series',
  id: '700',
  name: 'Example Series',
  title: 'Example Series',
  categoryIds: ['300'],
};
const EPISODES = [1, 2].map((number) => ({
  id: `71${String(number)}`,
  seriesId: SERIES.id,
  season: 1,
  number,
  container: 'mkv',
}));
const [FIRST_EPISODE, NEXT_EPISODE] = EPISODES.map((episode) => episodeItem(SERIES, episode)) as [
  ItemSummary,
  ItemSummary,
];

/** Both servers left Film 3 and the second episode, each at its own point. */
const IN_USE = { '703': 100, '712': 100 };
const THERE = { '703': 750, '712': 900 };

interface Servers {
  readonly p: Player;
  readonly inUse: FakeCatalogue;
  readonly other: FakeCatalogue;
}

/** `ACCOUNT` in use and `OTHER` on another server; each server hides its own `hidden` categories. */
async function start(hidden: { inUse: string[]; other: string[] }): Promise<Servers> {
  const inUse = fakeCatalogue();
  const other = Object.assign(fakeCatalogue(), {
    seriesDetail: () =>
      Promise.resolve(
        cached({ id: SERIES.id, seasons: [{ number: 1 }], episodes: EPISODES, fetchedAt: 1 }),
      ),
  });
  const only = <T,>(value: T) => ({
    of(libraryKey: LibraryKey): T {
      if (libraryKey !== OTHER.libraryKey) throw new Error('not the other server');
      return value;
    },
  });
  const lists = {
    library: only(libraryOf(OTHER.libraryKey, THERE)),
    languages: only(fakeLanguages(hidden.other)),
  } as unknown as TogetherLists; // only what the player's page reads
  const pages = fakePages([
    { ...ACCOUNT, nickname: 'First', catalogue: inUse },
    { ...OTHER, nickname: 'Second', catalogue: other },
  ]);
  const p = await startPlayer({
    uiMode: 'tv',
    accounts: { pages, inUse: ACCOUNT },
    services: {
      catalogue: inUse,
      library: libraryOf(ACCOUNT.libraryKey, IN_USE),
      languages: fakeLanguages(hidden.inUse),
      across: { load: () => Promise.resolve(lists), loaded: () => lists, missing: () => false },
    },
  });
  return { p, inUse, other };
}

/** `ctx`'s item as the other account's list hands it over. */
const fromOther = ({ zapList, ...ctx }: PlayContext): PlayContext => ({
  ...ctx,
  accountId: OTHER.id,
  itemKey: keyOf(OTHER.libraryKey, ctx.item),
  ...(zapList === undefined
    ? {}
    : {
        zapList: {
          ...zapList,
          entries: zapList.entries.map(({ item }) => ({
            item,
            itemKey: keyOf(OTHER.libraryKey, item),
          })),
        },
      }),
});

async function plays(p: Player, ctx: PlayContext): Promise<void> {
  await p.openContext(ctx);
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
  });
  await settle();
}

const last = (p: Player): PlayContext => p.playback.last();
const NOTHING = { inUse: [], other: [] };

describe('a film of another account (US-69, US-70 AC4)', () => {
  it('the next film starts where that server left it, not where the account in use did', async () => {
    const { p } = await start(NOTHING);
    await plays(p, fromOther(filmContextOf(FILMS, 1)));
    p.press('channelUp');
    p.clock.advance(SETTLE_MS);
    expect(last(p)).toMatchObject({
      accountId: OTHER.id,
      itemKey: keyOf(OTHER.libraryKey, FILM_3),
      startAtSec: THERE['703'],
    });
  });

  it('so does a film of the account in use, from its own', async () => {
    const { p } = await start(NOTHING);
    await plays(p, filmContextOf(FILMS, 1));
    p.press('channelUp');
    p.clock.advance(SETTLE_MS);
    expect(last(p)).toMatchObject({ item: { id: '703' }, startAtSec: IN_USE['703'] });
  });

  it('without its list: its category there, with that server’s content languages, not the account in use’s', async () => {
    // The film is in categories 100 and 101 of its server; the account in use hides 101 on its own.
    const film = { ...(FILMS[1] as ItemSummary), categoryIds: ['100', '101'] };
    const { p, inUse, other } = await start({ inUse: ['101'], other: ['100'] });
    other.categories.mockResolvedValue(cached(categories(3)));
    other.items.mockResolvedValue(cached(FILMS.map((each) => ({ ...each, categoryIds: ['101'] }))));
    await plays(p, fromOther(contextOf(film)));
    expect(other.items.mock.calls.map(([kind, id]) => [kind, id])).toEqual([['movie', '101']]);
    expect(inUse.items).not.toHaveBeenCalled();
    p.press('channelUp');
    p.clock.advance(SETTLE_MS);
    expect(last(p)).toMatchObject({
      accountId: OTHER.id,
      item: { id: '703' },
      startAtSec: THERE['703'],
    });
  });
});

describe('an episode of another account (US-69, US-36)', () => {
  it('the next episode comes from its details, and starts where that server left it', async () => {
    const { p } = await start(NOTHING);
    await plays(p, fromOther({ ...contextOf(FIRST_EPISODE), seriesId: SERIES.id }));
    p.act(() => p.button(playerEn['player.next']).click());
    await settle();
    expect(last(p)).toMatchObject({
      accountId: OTHER.id,
      itemKey: keyOf(OTHER.libraryKey, NEXT_EPISODE),
      startAtSec: THERE['712'],
    });
  });
});
