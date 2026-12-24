// The last episode of a series in the account that plays, with another account that has the next one
// (CORE-20): for player-next-elsewhere.test.tsx (what it does) and its layout test (where it stands).
// The answer of core is the test's; which one it is, and what is read for it, are in core's
// cards/episodes.test.ts. Invented titles and accounts only.
import { lineOf, listWith, type AccountView, type LibraryService } from '@salon/core/app';
import { itemKeyOf, type Episode, type ItemKey, type ItemSummary } from '@salon/core/domain';
import { writable, type PlayContext, type ReadableStore, type UiMode } from '@salon/core/ports';
import type { TogetherLists } from '../../shell/types.ts';
import { ACCOUNT, cached, fakeCatalogue } from '../browse/test-support.tsx';
import { fakePages, OTHER } from '../movie-detail/test-support.tsx';
import { episodeItem } from '../series-detail/episodes.ts';
import { contextOf, settle, startPlayer, type Player } from './test-support.tsx';
import type { PlayerSources } from './types.ts';

type Found = Awaited<ReturnType<PlayerSources['nextElsewhere']>>;

const episode = (seriesId: string, number: number): Episode => ({
  id: `${seriesId}${String(number)}`,
  seriesId,
  season: 2,
  number,
  container: 'mkv',
});
const seriesOf = (id: string, title: string): ItemSummary => ({
  kind: 'series',
  id,
  name: title,
  title,
  categoryIds: ['300'],
});

const HERE = '70';
const THERE = '80';
const TITLE = 'Lanterns of Harrowmere';

/** S02E05 in the other account, as core answers it. */
export function foundThere(title = TITLE): NonNullable<Found> {
  const next = episode(THERE, 5);
  return {
    accountId: OTHER.id,
    libraryKey: OTHER.libraryKey,
    item: episodeItem(seriesOf(THERE, title), next),
    itemKey: itemKeyOf(OTHER.libraryKey, 'episode', next.id),
    langHint: ['ar'],
    seriesId: THERE,
    episode: next,
  };
}

const account = (id: AccountView['id'], order: number, nickname: string): AccountView => ({
  id,
  sourceType: 'xtream',
  nickname,
  maskedHost: 'http://pro•••:8080',
  order,
  isActive: order === 1,
  status: { state: 'active', checkedAt: 0 },
  countdown: { band: 'never', minutesLeft: null },
  checkError: null,
  checking: false,
});

interface Asked {
  readonly episode: PlayContext;
  readonly signal: AbortSignal;
  answer(found: Found): Promise<void>;
}

/** S02E04, the last one here, playing; the other account goes on to S02E06. */
export async function lastEpisode(
  options: {
    readonly uiMode?: UiMode;
    readonly locale?: 'fr-FR';
    readonly title?: string;
    readonly nickname?: string;
    /** The other library's minute of its S02E05. */
    readonly left?: number;
    readonly autoplay?: ReadableStore<boolean>;
    /** One saved account: no policy. */
    readonly alone?: true;
  } = {},
) {
  const { title = TITLE, nickname = 'Attic', uiMode = 'tv' } = options;
  const asked: Asked[] = [];
  const detailsOf = (id: string, numbers: readonly number[]) => {
    const episodes = numbers.map((number) => episode(id, number));
    const detail = { id, seasons: [{ number: 2 }], episodes, fetchedAt: 1 };
    return { seriesDetail: () => Promise.resolve(cached(detail)) };
  };
  const catalogueWith = (id: string, numbers: readonly number[]) =>
    Object.assign(fakeCatalogue(), detailsOf(id, numbers));
  const here = catalogueWith(HERE, [3, 4]);
  const libraryWith = (at?: number): LibraryService =>
    ({ resumeAt: () => at, progressOf: () => undefined }) as unknown as LibraryService;
  const lists = {
    library: { of: () => libraryWith(options.left) },
    languages: { of: () => ({}) },
  } as unknown as TogetherLists; // only what the player reads
  const nextElsewhere: PlayerSources['nextElsewhere'] = (on, signal) =>
    new Promise((resolve) => {
      asked.push({
        episode: on,
        signal,
        answer(found) {
          resolve(found);
          return settle();
        },
      });
    });
  const p = await startPlayer({
    uiMode,
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    ...(options.autoplay === undefined ? {} : { autoplay: options.autoplay }),
    accounts: {
      pages: fakePages([
        { ...ACCOUNT, nickname: 'Parlour', catalogue: here },
        { ...OTHER, nickname, catalogue: catalogueWith(THERE, [3, 4, 5, 6]) },
      ]),
      inUse: ACCOUNT,
    },
    services: {
      catalogue: here,
      library: libraryWith(),
      across: { load: () => Promise.resolve(lists), loaded: () => lists, missing: () => false },
    },
    ...(options.alone === true
      ? {}
      : {
          sources: () => ({
            state: writable({ s: 'idle' }),
            notice: writable(null),
            accounts: writable([account(ACCOUNT.id, 1, 'Parlour'), account(OTHER.id, 2, nickname)]),
            lineOf,
            listWith,
            list: () => null,
            choose: () => Promise.resolve(),
            retryOrigin: () => Promise.resolve(),
            leave: () => undefined,
            nextElsewhere,
          }),
        }),
  });
  const watch = async (number: number): Promise<PlayContext> => {
    const item = episodeItem(seriesOf(HERE, title), episode(HERE, number));
    const ctx = await p.openContext({
      ...contextOf(item),
      accountId: ACCOUNT.id,
      itemKey: itemKeyOf(ACCOUNT.libraryKey, 'episode', item.id),
      seriesId: HERE,
    });
    plays(p);
    await settle();
    return ctx;
  };
  /** The series was read again here, behind its saved details: it has S02E05 too by now. */
  const oneMoreHere = async (): Promise<void> => {
    Object.assign(here, detailsOf(HERE, [3, 4, 5]));
    here.revalidate({ ref: { store: 'series-detail', id: HERE }, changed: true });
    await settle();
  };
  return { p, asked, watch, oneMoreHere };
}

export function plays(p: Player): void {
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 2700 });
    p.playback.playing();
  });
}

/** The episode ends: the controller lets it go with `ended`, then is idle. */
export async function ends(p: Player): Promise<void> {
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'ended' }));
  p.act(() => p.playback.state.set({ s: 'idle' }));
  await settle();
}

export const keyThere = (number: number): ItemKey =>
  itemKeyOf(OTHER.libraryKey, 'episode', episode(THERE, number).id);
