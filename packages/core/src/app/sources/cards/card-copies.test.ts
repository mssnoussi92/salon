// A card's copies as Sources lists them, and what the finder answers for them (CORE-20; DESIGN.md §2,
// §7), by the names cards.spec.test.ts gave them: over the real finder and its panels
// (finder.test-support.ts), three accounts on three servers, account 1 in use. The player's half (C6,
// C9 to C16) is in core/app/playback/other-sources.test.ts and in ui/features/player. Every title is
// invented (AGENTS.md rule 2).
import { afterEach, describe, expect, it } from 'vitest';
import { flush } from '../../../data/catalogue.test-support.ts';
import {
  itemKeyOf,
  itemTitleOf,
  type ItemSummary,
  type LibraryKey,
} from '../../../domain/index.ts';
import { writable, type WritableStore } from '../../../ports/index.ts';
import type { ContentLanguageState } from '../../languages/types.ts';
import { EXPIRED, nameOf, setupFinder, type FinderSetup } from '../finder.test-support.ts';
import type { AccountItem, AccountSearch, FindRun } from '../types.ts';
import { cardKeyOf, createCardCopies } from './card-copies.ts';
import { cardOf, cardsOf } from './cards.test-support.ts';
import type { CopyChoice, TitleCard } from './types.ts';

/** A provider's file, in one of the two categories that every account has. */
interface Film {
  readonly id: string;
  readonly name: string;
  readonly in?: 'films' | 'more';
  readonly adult?: true;
}
const CATEGORIES = { films: ['7', 'FR | Films'], more: ['8', 'FR - Films'] } as const;

let close: () => void = () => undefined;
afterEach(() => {
  close();
  close = () => undefined;
});

/** The films of accounts 1 to 3. */
async function setup(lists: readonly (readonly Film[])[], o: Partial<FinderSetup> = {}) {
  const choices = new Map<LibraryKey, WritableStore<ContentLanguageState>>();
  const t = await setupFinder({
    answer(n, action, params) {
      if (action === 'get_vod_categories') {
        return Object.values(CATEGORIES).map(([id, name]) => ({
          category_id: id,
          category_name: name,
          parent_id: 0,
        }));
      }
      if (action !== 'get_vod_streams') return [];
      return (lists[n - 1] ?? [])
        .filter((film) => CATEGORIES[film.in ?? 'films'][0] === params['category_id'])
        .map((film) => ({
          stream_id: Number(film.id),
          name: film.name,
          stream_type: 'movie',
          category_id: params['category_id'],
          container_extension: 'mp4',
          is_adult: film.adult === true ? '1' : '0',
        }));
    },
    choices: (libraryKey) => {
      const state = choices.get(libraryKey);
      return state === undefined ? null : { state, ready: () => Promise.resolve() };
    },
    ...o,
  });
  close = () => t.close();
  const libraryOf = (n: number): LibraryKey => t.record(n).libraryKey;
  /** Account `n`'s film, as a grid gives it. */
  const copy = (n: number, id: string): AccountItem => {
    const film = lists[n - 1]?.find((one) => one.id === id);
    if (film === undefined) throw new Error(`account ${String(n)} has no film ${id}`);
    const { name } = film;
    const item: ItemSummary = {
      ...{ kind: 'movie', id, name, ...itemTitleOf(name) },
      categoryIds: [CATEGORIES[film.in ?? 'films'][0]],
      container: 'mp4',
    };
    const libraryKey = libraryOf(n);
    const itemKey = itemKeyOf(libraryKey, 'movie', id);
    return { accountId: t.id(n), libraryKey, item, itemKey, langHint: ['fr'] };
  };
  const choice: CopyChoice = { accounts: [1, 2, 3].map((n) => t.id(n)), languages: ['fr'] };
  return {
    ...t,
    copy,
    copiesOf: (card: TitleCard, open: AccountItem) =>
      createCardCopies({ accounts: t.views, finder: t.finder }, card, open, choice),
    /** What account `n`'s library shows from now on; with none given, everything as chosen first. */
    shows(n: number, o: Partial<ContentLanguageState> = {}): void {
      const libraryKey = libraryOf(n);
      const overrides = { live: [], movie: [], series: [] };
      const first = { libraryKey, loaded: true, selection: null, showAdult: false, overrides };
      const state = choices.get(libraryKey) ?? writable<ContentLanguageState>(first);
      choices.set(libraryKey, state);
      state.set({ ...first, ...o });
    },
  };
}

/** Each row as `<n>:<state>`, a found one with its copies. */
const rowsOf = (rows: readonly AccountSearch[]): string[] =>
  rows.map((row) => {
    const said =
      row.state === 'found'
        ? row.candidates.map(({ item, level }) => `${item.id}/${level}`)
        : row.state === 'skipped'
          ? [row.why]
          : [];
    return [`${nameOf(row.accountId)}:${row.state}`, ...said].join(' ');
  });
const listed = async (run: FindRun): Promise<string[]> => rowsOf(await run.done);
const noSignal = (): AbortSignal => new AbortController().signal;

const ONE: readonly Film[] = [
  { id: '11', name: 'Larkhollow (2021)' },
  { id: '12', name: 'Larkhollow 4K (2021)' },
];
const TWO: readonly Film[] = [
  { id: '21', name: 'FR - Larkhollow (2021)' },
  { id: '22', name: 'Larkhollow UltraHD (2021)' },
  { id: '23', name: 'Larkhollow [EN] (2021)' },
];
const THREE: readonly Film[] = [{ id: '31', name: 'Larkhollow [FR] (2021)' }];

describe('one list of copies: createCardCopies (DESIGN.md §7)', () => {
  /** Accounts 1 and 2 have copies on the card, account 3 none. */
  async function opened(three: readonly Film[] = THREE, o: Partial<FinderSetup> = {}) {
    const t = await setup([ONE, TWO, three], o);
    const [card, ...others] = cardsOf(
      ONE.map(({ id }) => t.copy(1, id)),
      TWO.map(({ id }) => t.copy(2, id)),
    );
    if (card === undefined || others.length > 0) throw new Error('not one card');
    t.clear();
    return { ...t, card, copies: t.copiesOf(card, card.sources[0]) };
  }
  // The copy that is open isn't a row; the best first: 4K, then the provider's order, then English.
  const KNOWN = ['1:found 12/exact', '2:found 22/exact 21/exact 23/differs'];

  it('C1 the card’s copies are there with the page, without a request', async () => {
    const t = await opened();
    expect(rowsOf(t.copies.known)).toEqual(KNOWN);
    const [, theirs] = t.copies.known;
    expect(theirs?.candidates[1]).toEqual({
      accountId: t.id(2),
      item: t.copy(2, '21').item,
      itemKey: t.copy(2, '21').itemKey,
      langHint: ['fr'],
      level: 'exact',
    });
    await flush();
    expect([t.transport.requests, t.holds]).toEqual([[], []]);
  });

  it('C2 an account with a copy on the card isn’t looked in', async () => {
    const t = await opened();
    expect(await listed(t.copies.list(noSignal()))).toEqual([...KNOWN, '3:found 31/exact']);
    expect(t.sent(2)).toEqual([]);
    // Nobody at all when every account has one.
    const every = cardOf(t.copy(1, '11'), t.copy(2, '21'), t.copy(3, '31'));
    t.clear();
    const all = t.copiesOf(every, t.copy(1, '11')).list(noSignal());
    expect(await listed(all)).toEqual(['2:found 21/exact', '3:found 31/exact']);
    expect(t.transport.requests).toEqual([]);
  });

  it('C3 one without is looked in when the list opens, and says so meanwhile', async () => {
    const t = await opened();
    t.transport.holding = true;
    const sheet = new AbortController();
    const run = t.copies.list(sheet.signal);
    // The list says both with one word: "Looking…".
    expect(rowsOf(run.results.get())).toEqual([...KNOWN, '3:waiting']);
    await flush();
    expect(rowsOf(run.results.get())).toEqual([...KNOWN, '3:looking']);
    const seen: string[][] = [];
    run.results.subscribe((rows) => seen.push(rowsOf(rows)));
    expect(t.transport.pending()).toEqual(['3:get_vod_categories']);
    t.transport.holding = false;
    t.transport.release();
    expect(await listed(run)).toEqual([...KNOWN, '3:found 31/exact']);
    expect(seen).toEqual([[...KNOWN, '3:found 31/exact']]);

    // The sheet closed: nothing more is asked, and the card's copies are still there.
    t.finder.forget();
    t.transport.holding = true;
    const closed = t.copies.list(sheet.signal);
    sheet.abort();
    expect(await listed(closed)).toEqual([...KNOWN, '3:waiting']);
  });

  it('C4 a copy both know is one row', async () => {
    const t = await opened();
    // The finder finds account 2's copies too, when it is asked.
    const found = t.finder.find(
      { accountId: t.id(1), item: t.copy(1, '11').item },
      { mode: 'all' },
    );
    expect((await listed(found))[0]).toBe('2:found 21/exact 22/exact 23/differs');
    expect(await listed(t.copies.list(noSignal()))).toEqual([...KNOWN, '3:found 31/exact']);
  });

  it('C5 a copy of a category its library hides is no source', async () => {
    const t = await opened();
    t.shows(3, { selection: { fr: false, ar: true, en: true, sub: true } });
    expect(await listed(t.copies.list(noSignal()))).toEqual([...KNOWN, '3:not-found']);
    expect(t.sent(3)).toEqual(['get_vod_categories']);
  });

  it('C7 one that joined the entry with another card is too: "Year unknown" is still listed', async () => {
    const t = await opened([{ id: '31', name: 'Larkhollow' }]);
    expect(await listed(t.copies.list(noSignal()))).toEqual([...KNOWN, '3:found 31/likely']);
  });

  it('says that an account of the card has expired, as for any other', async () => {
    const t = await opened(THREE, { statuses: { 2: EXPIRED } });
    expect(rowsOf(t.copies.known)).toEqual(['1:found 12/exact']);
    expect(await listed(t.copies.list(noSignal()))).toEqual([
      '1:found 12/exact',
      '2:skipped expired',
      '3:found 31/exact',
    ]);
  });

  it('starts with the account of the copy that is open, whichever it is', async () => {
    const t = await opened();
    const copies = t.copiesOf(t.card, t.copy(2, '21'));
    expect(rowsOf(copies.known)).toEqual([
      '2:found 22/exact 23/differs',
      '1:found 12/exact 11/exact',
    ]);
  });

  it('knows an episode by its series', async () => {
    const t = await opened();
    const { item, itemKey, libraryKey } = t.copy(1, '11');
    const episode = { item: { ...item, kind: 'episode' as const }, itemKey };
    expect(cardKeyOf({ item, itemKey })).toBe(itemKey);
    expect(cardKeyOf({ ...episode, seriesId: '50' })).toBe(itemKeyOf(libraryKey, 'series', '50'));
    expect(cardKeyOf(episode)).toBeNull();
  });
});

describe('the finder, for the cards (DESIGN.md §2)', () => {
  /** Account 2's answer for account 1's `Larkhollow (2021)`. */
  const answerOf = async (t: Awaited<ReturnType<typeof setup>>): Promise<string[]> => {
    const origin = { accountId: t.id(1), item: t.copy(1, '11').item };
    return listed(t.finder.find(origin, { mode: 'all' }));
  };

  it('C8 the finder reads a title as the cards do: `Larkhollow [FR] (2021)` is found', async () => {
    const names = [
      'Larkhollow (2021)',
      'Larkhollow [FR] (2021)',
      'Larkhollow (French) (2021)',
      'Larkhollow (2021) UltraHD',
      'Larkhollow (Dubbed) (2021)',
      'Larkhollow [EN] (2021)',
      'Larkhollow [FR]',
      // Other films: a remake, a longer title, a name that only holds the first word.
      'Larkhollow [FR] (1984)',
      'Larkhollow Manor [FR] (2021)',
      'The Larkhollows [FR] (2021)',
    ];
    const t = await setup([ONE, names.map((name, i) => ({ id: String(20 + i), name }))]);
    expect(await answerOf(t)).toEqual([
      '2:found 20/exact 21/exact 22/exact 23/exact 24/exact 26/likely 25/differs',
      '3:not-found',
    ]);
  });

  it('C8 the other way too: the origin’s own marks are read', async () => {
    const t = await setup([[{ id: '11', name: 'Larkhollow [FR] (2021)' }], TWO.slice(0, 2)]);
    expect(await answerOf(t)).toEqual(['2:found 21/exact 22/exact', '3:not-found']);
  });

  it('C5 a copy of a category its library hides is no source', async () => {
    const more = { id: '24', name: 'Larkhollow HD (2021)', in: 'more' } as const;
    const t = await setup([ONE, [...TWO.slice(0, 1), more]]);
    expect(await answerOf(t)).toEqual(['2:found 21/exact 24/exact', '3:not-found']);

    // Hidden meanwhile: what was remembered isn't, and the category isn't read.
    const hidden = {
      libraryKey: t.record(2).libraryKey,
      kind: 'movie',
      categoryId: '7',
      visibility: 'hide',
      nameSnapshot: 'fr films',
      reason: 'user',
      updatedAt: 1,
    } as const;
    t.shows(2, { overrides: { live: [], movie: [hidden], series: [] } });
    t.finder.forget(t.id(3));
    t.clear();
    expect(await answerOf(t)).toEqual(['2:found 24/exact', '3:not-found']);
    // The same choices again: remembered, there at once.
    const again = t.finder.find(
      { accountId: t.id(1), item: t.copy(1, '11').item },
      { mode: 'all' },
    );
    expect(rowsOf(again.results.get())).toEqual(['2:found 24/exact', '3:not-found']);
    await again.done;
    t.shows(2);
    expect((await answerOf(t))[0]).toBe('2:found 21/exact 24/exact');
  });

  it('C5 so does what the panel marks adult, while that library hides it', async () => {
    const t = await setup([ONE, [{ id: '21', name: 'Larkhollow (2021)', adult: true }]]);
    t.shows(2);
    expect((await answerOf(t))[0]).toBe('2:not-found');
    t.shows(2, { showAdult: true });
    expect((await answerOf(t))[0]).toBe('2:found 21/exact');
  });
});
