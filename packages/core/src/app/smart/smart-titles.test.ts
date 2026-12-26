// A smart category on the device (US-64; DESIGN.md §5, §6; PR 3 of §12): what each account is asked,
// what is shown when one can't answer, and the entry that is open. The order itself is
// merge.test.ts's. Placeholders and invented names only.
import { describe, expect, it } from 'vitest';
import { fail, type AppFailure } from '../../domain/index.ts';
import type { ServerCapabilities } from '../../ports/index.ts';
import {
  HOUR,
  id,
  IDLE,
  MINUTE,
  PLAYING,
  SEARCHES,
  SECOND,
} from '../search/account-indexes.test-support.ts';
import { categoryOf } from '../search/search-service.test-support.ts';
import { EXPIRED } from '../sources/accounts-view.test-support.ts';
import { SMART_PAGES } from './limits.ts';
import {
  countOf,
  DAY,
  drawn,
  film,
  films,
  setupTitles,
  TITLES,
  TOP,
} from './smart-titles.test-support.ts';
import type { SmartEntry, SmartVisit } from './types.ts';

const { stayMs, answerMs, togetherMs } = SMART_PAGES;
/** Every account has answered. */
const SOON = 50;
/** A build, and the question that finds it done. */
const BUILT = MINUTE + 5 * SECOND;
const refused = (httpStatus: number): AppFailure =>
  fail('COMPANION_UNAVAILABLE', 'search', { httpStatus });
const silent = (): AppFailure => fail('COMPANION_UNAVAILABLE', 'search', { details: 'timeout' });
const entryOf = (filter: Partial<SmartEntry['filter']>): SmartEntry => ({
  id: 'own-a',
  name: 'Evenings',
  filter: { v: 1, kind: 'movie', ...filter },
});
const cardsOf = ({ state }: SmartVisit) => {
  const now = state.get();
  return now.s === 'ready' ? now.cards : [];
};
/** Small pages, so that a few films are a long list. */
const SMALL = { titles: 10, ahead: 10, maxCards: 50 };

describe('what an index is asked, and what the accounts answer (DESIGN.md §5, §8)', () => {
  it.each([
    ['none', null],
    ['one without the route', SEARCHES],
  ])('D1 offers and asks nothing: %s', async (_, capabilities: ServerCapabilities | null) => {
    const t = setupTitles({ capabilities, indexed: [1] });
    t.service.opened('movie');
    expect(t.service.entries.movie.get()).toEqual([]);
    const visit = t.service.open(TOP);
    await t.run(HOUR);
    expect(visit.state.get()).toEqual({ s: 'failed' });
    const { signal } = new AbortController();
    await expect(t.service.row(TOP, signal)).resolves.toBeNull();
    await expect(t.service.count(TOP.filter, signal)).resolves.toEqual([]);
    expect([t.questions, t.read, t.companion.calls]).toEqual([[], [], []]);
    visit.close();

    // It comes: the rail that is open doesn't change under the person.
    t.capabilities.set(TITLES);
    expect(t.service.entries.movie.get()).toEqual([]);
    t.service.opened('movie');
    expect(t.service.entries.movie.get().map((one) => one.id)).toContain('movies-top');
    expect(t.service.entries.series.get()).toEqual([]);
  });

  it('D2 one request per account, each naming one index; the first pages go together', async () => {
    const t = setupTitles();
    for (const n of [1, 2, 3]) t.at(n).titles = [film(`Tern ${String(n)} (2024)`, n)];
    const visit = t.service.open(TOP);
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await t.run(SOON);
    expect(t.questions.map(({ n, at }) => [n, at])).toEqual([
      [1, 5],
      [2, 5],
      [3, 5],
    ]);
    expect(t.questions[0]?.request).toEqual({
      kind: 'movie',
      where: { ratingMin: 8 },
      excludeCategoryIds: [],
      includeAdultItems: false,
      offset: 0,
      limit: 100,
    });
    expect(drawn(visit)).toEqual(['Tern 3 3', 'Tern 2 2', 'Tern 1 1']);
    expect(countOf(visit)).toBe('3 0 whole');
    expect(visit.line.get()).toBeNull();
  });

  it('D3 the names left out are the account’s own category IDs, with its hidden ones', async () => {
    const t = setupTitles({ accounts: [1, 2] });
    const hidden = categoryOf('movie', '4', 'EN | Horror');
    t.at(1).categories = [categoryOf('movie', '7'), categoryOf('movie', '9', 'FR | Concerts')];
    t.at(2).categories = [
      categoryOf('movie', '7'),
      categoryOf('movie', '12', 'French Concerts', ['fr']),
      hidden,
    ];
    t.at(1).categories = t
      .at(1)
      .categories.map((one) => (one.id === '9' ? { ...one, langTags: ['fr'] } : one));
    await t.choices(2).setOverride('movie', hidden, 'hide');
    t.service.open(entryOf({ leaveOut: ['FR | Concerts'] }));
    await t.run(SOON);
    expect(t.questions.map(({ request }) => request.excludeCategoryIds)).toEqual([
      ['9'],
      ['12', '4'],
    ]);
  });

  it('D4 an account whose category list can’t be read isn’t asked: nobody knows what it hides', async () => {
    const t = setupTitles({ accounts: [1, 2] });
    t.at(1).titles = [film('Tern (2024)', 1)];
    t.at(2).failures.lists = fail('PROVIDER_DOWN', 'load-categories');
    const visit = t.service.open(TOP);
    await t.run(stayMs);
    expect(t.asked()).toEqual(['1 0']);
    expect(drawn(visit)).toEqual(['Tern 1']);
    expect(visit.line.get()).toEqual({ say: 'limited-for', count: 1, accountId: id(2) });

    // Asked again, its list is read again.
    delete t.at(2).failures.lists;
    t.at(2).titles = [film('Quill (2024)', 2)];
    visit.retry();
    await t.run(SOON);
    expect(t.asked()).toEqual(['2 0']);
    expect(drawn(visit)).toEqual(['Quill 2', 'Tern 1']);
    expect(visit.line.get()).toBeNull();
  });

  it('D5 what an answer has and the library hides isn’t shown, adult titles first', async () => {
    const t = setupTitles({ accounts: [1] });
    t.at(1).isDeaf = true;
    const late = { ...categoryOf('movie', '8', 'Late'), adult: true };
    const concerts = categoryOf('movie', '9', 'Concerts');
    t.at(1).categories = [categoryOf('movie', '7'), late, concerts];
    await t.choices(1).setOverride('movie', concerts, 'hide');
    t.at(1).titles = [
      film('Tern (2024)', 4),
      film('Marked (2024)', 3, { adult: true }),
      film('Of its category (2024)', 2, { categoryIds: ['8'] }),
      film('Of a hidden one (2024)', 1, { categoryIds: ['9'] }),
    ];
    const visit = t.service.open(TOP);
    await t.run(SOON);
    expect(t.questions[0]?.request.excludeCategoryIds).toEqual(['8', '9']);
    expect(drawn(visit)).toEqual(['Tern 1']);
    // The next page starts after the four: these are all.
    expect(countOf(visit)).toBe('1 0 whole');
  });

  it('D6 the host comes back in the pictures, as in a hit of the search', async () => {
    const t = setupTitles({ accounts: [1] });
    t.at(1).titles = [film('Tern (2024)', 1, { image: 'http://source.invalid:8081/1.png' })];
    const visit = t.service.open(TOP);
    await t.run(SOON);
    expect(cardsOf(visit)[0]?.sources[0]).toMatchObject({
      accountId: id(1),
      item: { image: 'http://provider.example:8081/1.png' },
    });
  });

  it('D7 the next pages are asked of the accounts that the next cards wait for, and of no other', async () => {
    const t = setupTitles({ accounts: [1, 2], pages: SMALL });
    t.at(1).titles = films('Tern', 60, 1_000);
    t.at(2).titles = films('Quill', 60, 500);
    const visit = t.service.open(TOP);
    await t.run(SOON);
    expect(t.asked()).toEqual(['1 0', '2 0', '1 10']);
    expect(countOf(visit)).toBe('10 0 more');
    visit.need(8);
    await t.run(SOON);
    expect(t.asked()).toEqual(['1 20']);
    expect(countOf(visit)).toBe('20 0 more');
    // It has them already.
    visit.need(10);
    visit.need(2);
    await t.run(SOON);
    expect(t.asked()).toEqual([]);
    expect(countOf(visit)).toBe('20 0 more');
  });

  it('D8 40 cards stay ready below the last one on screen; 500 cards are the end', async () => {
    const t = setupTitles({ accounts: [1] });
    t.at(1).titles = films('Tern', 800, 1_000);
    const visit = t.service.open(TOP);
    await t.run(SOON);
    expect(countOf(visit)).toBe('40 0 more');
    for (let last = 12; last <= 500; last += 12) {
      visit.hold(last);
      await t.run(SOON);
      expect(cardsOf(visit).length).toBeGreaterThanOrEqual(Math.min(500, last + 40));
    }
    expect(countOf(visit)).toBe('500 0 cut');
    expect(t.asked()).toEqual(['1 0', '1 100', '1 200', '1 300', '1 400']);
    expect(t.asking.most).toBe(1);
  });

  it('D8 says that 500 are all when they are', async () => {
    const t = setupTitles({ accounts: [1] });
    t.at(1).titles = films('Tern', 500, 1_000);
    const visit = t.service.open(TOP);
    visit.need(500);
    await t.run(SECOND);
    expect(countOf(visit)).toBe('500 0 whole');
  });

  it('D8 reads no account further than `maxTitles`, however few cards they make', async () => {
    const t = setupTitles({ accounts: [1, 2], pages: { ...SMALL, maxTitles: 30 } });
    t.at(1).titles = Array.from({ length: 90 }, (_, at) => film('Tern (2024)', 100 - at));
    t.at(2).titles = [film('Quill (2024)', 1)];
    const visit = t.service.open(TOP);
    await t.run(SECOND);
    expect(t.asked()).toEqual(['1 0', '2 0', '1 10', '1 20']);
    expect(countOf(visit)).toBe('2 0 cut');
  });

  it('D9 the last three years are the home server’s, whatever the TV’s clock says', async () => {
    const inYear = (year: number) => ({ ...TITLES, serverTime: Date.UTC(year, 5, 1) });
    const t = setupTitles({ accounts: [1], capabilities: inYear(2031) });
    t.service.open(entryOf({ years: { last: 3 } }));
    await t.run(SOON);
    expect(t.questions[t.questions.length - 1]?.request.where).toEqual({ yearFrom: 2028 });
    // A TV that stays on for a year.
    await t.run(365 * DAY);
    t.service.open(entryOf({ years: { last: 2 } }));
    await t.run(SOON);
    expect(t.questions[t.questions.length - 1]?.request.where).toEqual({ yearFrom: 2030 });
  });

  it('D10 `together` is AccountsView’s: one account chosen, or one alone that takes part, has nothing joined, HD and 4K are two cards', async () => {
    const t = setupTitles({ accounts: [1, 2] });
    t.at(1).titles = [film('Tern HD (2024)', 3), film('Tern 4K (2024)', 2)];
    t.at(2).titles = [film('Tern (2024)', 1)];
    const visit = t.service.open(TOP);
    await t.run(SOON);
    expect(drawn(visit)).toEqual(['Tern 1 1 2']);
    t.isAll.set(false);
    await t.run(SOON);
    expect(drawn(visit)).toEqual(['Tern 1', 'Tern 1']);
    t.isAll.set(true);
    await t.run(SOON);
    expect(drawn(visit)).toEqual(['Tern 1 1 2']);
    t.asked();
    t.status(2, EXPIRED);
    await t.run(SOON);
    expect(drawn(visit)).toEqual(['Tern 1', 'Tern 1']);
    expect(t.asked()).toEqual(['1 0']);
  });
});

describe('an account that can’t answer (DESIGN.md §6)', () => {
  it('E1 one without an index is left out and named; a build is asked for once the list has stayed', async () => {
    const t = setupTitles({ indexed: [1, 2] });
    t.at(1).titles = [film('Tern (2024)', 1)];
    const visit = t.service.open(TOP);
    await t.run(stayMs - 1);
    expect(drawn(visit)).toEqual(['Tern 1']);
    expect([t.companion.calls, visit.line.get()]).toEqual([[], null]);
    await t.run(1);
    expect(t.companion.asked).toEqual(['ensure 3']);
    expect(visit.line.get()).toEqual({ say: 'soon-for', count: 1, accountId: id(3) });
    expect(t.asked()).toEqual(['1 0', '2 0']);
    expect(t.read).toEqual(['1', '2']);
  });

  it('E1 a passage over it on the rail asks for no build, and neither do a row of Home and a count', async () => {
    const t = setupTitles({ indexed: [] });
    const { signal } = new AbortController();
    for (const entry of [TOP, entryOf({ ratingMin: 7 }), TOP]) {
      const visit = t.service.open(entry);
      await t.run(stayMs - 100);
      visit.close();
    }
    const asked = [t.service.row(TOP, signal), t.service.count(TOP.filter, signal)];
    t.service.opened('movie');
    await t.run(HOUR);
    await Promise.all(asked);
    expect(t.companion.calls).toEqual([]);
  });

  it('E1 how long it has to stay is the root’s to say', async () => {
    const t = setupTitles({ indexed: [], pages: { stayMs: 5 * SECOND } });
    t.service.open(TOP);
    await t.run(5 * SECOND - 1);
    expect(t.companion.calls).toEqual([]);
    await t.run(1);
    expect(t.companion.asked).toEqual(['ensure 1']);
  });

  it('E1 by the rules of the search: the account in use first, one at a time, one of more than 24 h too', async () => {
    const t = setupTitles({ indexed: [1] });
    t.built(2, 25 * HOUR);
    t.at(2).titles = [film('Tern (2024)', 1)];
    const visit = t.service.open(TOP);
    await t.run(stayMs + SECOND);
    expect(t.companion.asked).toEqual(['ensure 2']);
    // The old one answers until the new one is there, and nothing moves then.
    expect(drawn(visit)).toEqual(['Tern 2']);
    await t.run(2 * BUILT);
    expect(t.companion.asked).toEqual(['ensure 2', 'ensure 3']);
    expect(t.companion.mostAtOnce).toBe(1);
    visit.close();
    expect(t.indexes.plan.get()).toEqual([]);
  });

  it('E2 its cards join once it is built: a card on screen keeps its place, its key and its picture', async () => {
    const t = setupTitles({ accounts: [1, 2], indexed: [1] });
    t.at(1).titles = [film('Tern (2024)', 9), film('Quill (2024)', 7), film('Saltmarsh (2024)', 2)];
    t.at(2).titles = [film('Newer (2024)', 12), film('Quill (2024)', 11), film('Later (2024)', 5)];
    const visit = t.service.open(TOP);
    await t.run(stayMs);
    visit.hold(2);
    const before = cardsOf(visit);
    await t.run(BUILT);
    expect(drawn(visit)).toEqual(['Tern 1', 'Quill 1 2', 'Later 2', 'Saltmarsh 1']);
    expect(cardsOf(visit)[0]).toBe(before[0]);
    expect(cardsOf(visit)[1]).toMatchObject({
      key: before[1]?.key,
      sources: [before[1]?.sources[0], { accountId: id(2) }],
    });
    expect(countOf(visit)).toBe('4 1 whole');
    expect(visit.line.get()).toBeNull();
    visit.settle();
    expect(drawn(visit)).toEqual(['Newer 2', 'Quill 2 1', 'Tern 1', 'Later 2', 'Saltmarsh 1']);
    expect(countOf(visit)).toBe('5 0 whole');
  });

  it('E2b it is read until its pages reach the last card held, 500 titles at most: five requests', async () => {
    const t = setupTitles({ accounts: [1, 2], indexed: [1] });
    t.at(1).titles = films('Tern', 60, 1_000);
    t.at(2).titles = films('Quill', 900, 5_000);
    const visit = t.service.open(TOP);
    await t.run(stayMs);
    visit.hold(12);
    const before = drawn(visit);
    t.asked();
    await t.run(BUILT);
    expect(t.asked()).toEqual(['2 0', '2 100', '2 200', '2 300', '2 400']);
    // None of its films has a place yet: they wait, and the list says that it isn't all.
    expect(drawn(visit).slice(0, 40)).toEqual(before.slice(0, 40));
    expect(countOf(visit)).toBe('60 500 cut');
    visit.settle();
    await t.run(SOON);
    expect(drawn(visit)[0]).toBe('Quill 1 2');
    expect(t.asked()).toEqual([]);

    // It stops at the card held when it gets there.
    const near = setupTitles({ accounts: [1, 2], indexed: [1] });
    near.at(1).titles = films('Tern', 60, 1_000);
    near.at(2).titles = films('Quill', 900, 1_150);
    const other = near.service.open(TOP);
    await near.run(stayMs);
    other.hold(12);
    near.asked();
    await near.run(BUILT);
    expect(near.asked()).toEqual(['2 0', '2 100']);
  });

  it('E2c a list shorter than the one shown isn’t shown while a page is awaited', async () => {
    const t = setupTitles({ accounts: [1, 2], indexed: [1], pages: SMALL });
    t.at(1).titles = films('Tern', 30, 1_000);
    // One a day too, so that its first ten end among the first twenty.
    t.at(2).titles = films('Quill', 60, 995);
    const visit = t.service.open(TOP);
    visit.need(20);
    await t.run(stayMs);
    visit.hold(4);
    const lengths = new Set<number>();
    visit.state.subscribe((now) => {
      if (now.s === 'ready') lengths.add(now.cards.length);
    });
    await t.run(BUILT);
    expect(countOf(visit)).toBe('30 0 more');
    expect(drawn(visit).slice(0, 8)).toEqual([
      ...['Tern 1 1', 'Tern 2 1', 'Tern 3 1', 'Tern 4 1', 'Tern 5 1'],
      ...['Tern 6 1', 'Quill 1 2', 'Tern 7 1'],
    ]);
    expect(Math.min(...lengths)).toBe(30);
  });

  it('E2d `settle` puts everything in order, also when nothing was said to wait', async () => {
    const t = setupTitles({ accounts: [1, 2], indexed: [1] });
    t.at(1).titles = [film('Tern (2024)', 9), film('Quill (2024)', 7)];
    t.at(2).titles = [film('Quill (2024)', 11)];
    const visit = t.service.open(TOP);
    await t.run(stayMs);
    visit.hold(2);
    await t.run(BUILT);
    expect(drawn(visit)).toEqual(['Tern 1', 'Quill 1 2']);
    expect(countOf(visit)).toBe('2 0 whole');
    visit.settle();
    expect(drawn(visit)).toEqual(['Quill 2 1', 'Tern 1']);
  });

  it('E2d takes none of the cards away below the last one that was shown', async () => {
    const t = setupTitles({ accounts: [1], pages: SMALL });
    t.at(1).titles = films('Tern', 60, 1_000);
    const visit = t.service.open(TOP);
    await t.run(SOON);
    visit.hold(10);
    await t.run(SOON);
    visit.hold(20);
    await t.run(SOON);
    expect(cardsOf(visit)).toHaveLength(30);
    // The remote is back in the rail, and the grid is where it was.
    visit.settle();
    expect(cardsOf(visit)).toHaveLength(30);
  });

  it('E2e a film shown below the screen stays in the list when a later account has a newer copy of it', async () => {
    const t = setupTitles({ accounts: [1, 2], indexed: [1] });
    t.at(1).titles = [film('Tern (2024)', 9), film('Quill (2024)', 7), film('Saltmarsh (2024)', 2)];
    t.at(2).titles = [film('Saltmarsh (2024)', 12)];
    const visit = t.service.open(TOP);
    await t.run(stayMs);
    visit.hold(1);
    await t.run(BUILT);
    expect(drawn(visit)).toEqual(['Tern 1', 'Quill 1', 'Saltmarsh 1 2']);
    expect(countOf(visit)).toBe('3 0 whole');
  });

  it('E3 one whose provider refuses an index is named, and nothing is asked again', async () => {
    const t = setupTitles({ indexed: [1, 2] });
    t.companion.refusals.set(3, 'PROVIDER_DOWN');
    t.at(1).titles = [film('Tern (2024)', 1)];
    const visit = t.service.open(TOP);
    await t.run(HOUR);
    expect(t.companion.asked).toEqual(['ensure 3']);
    expect(visit.line.get()).toEqual({ say: 'limited-for', count: 1, accountId: id(3) });
    expect(t.asked()).toEqual(['1 0', '2 0']);
    // Alone, it leaves nothing to show, and no error of ours to tell.
    t.remove(1);
    t.remove(2);
    await t.run(SOON);
    expect(visit.state.get()).toEqual({ s: 'failed' });
    expect(t.companion.asked).toEqual(['ensure 3']);
  });

  it('E4 the others are shown after 400 ms, and one that comes later joins; after 3 s it is named', async () => {
    const t = setupTitles();
    for (const n of [1, 2, 3]) t.at(n).titles = [film(`Tern ${String(n)} (2024)`, n)];
    t.at(2).ms.titles = SECOND;
    t.at(3).ms.lists = 4 * SECOND;
    const visit = t.service.open(TOP);
    await t.run(togetherMs - 1);
    expect(drawn(visit)).toEqual(['loading']);
    await t.run(1);
    expect(drawn(visit)).toEqual(['Tern 1 1']);
    expect(countOf(visit)).toBe('1 0 more');
    await t.run(SECOND);
    expect(drawn(visit)).toEqual(['Tern 2 2', 'Tern 1 1']);
    await t.run(answerMs - SECOND - togetherMs - 1);
    expect(visit.line.get()).toBeNull();
    await t.run(1);
    expect(visit.line.get()).toEqual({ say: 'limited-for', count: 1, accountId: id(3) });
    // Its list comes in the end: it is asked, and joins.
    await t.run(SECOND + SOON);
    expect(drawn(visit)).toEqual(['Tern 3 3', 'Tern 2 2', 'Tern 1 1']);
    expect(countOf(visit)).toBe('3 0 whole');
    expect(visit.line.get()).toBeNull();
  });

  it('E4b one whose next page fails keeps what it gave, and is named', async () => {
    const t = setupTitles({ accounts: [1, 2], pages: SMALL });
    t.at(1).titles = films('Tern', 30, 1_000);
    t.at(2).titles = films('Quill', 5, 995);
    const visit = t.service.open(TOP);
    await t.run(stayMs);
    t.asked();
    t.at(1).failures.titles = refused(503);
    visit.need(10);
    visit.need(20);
    await t.run(SOON);
    // Its first ten stay, and "all" is of those that answer.
    expect(countOf(visit)).toBe('15 0 whole');
    expect(visit.line.get()).toEqual({ say: 'limited-for', count: 1, accountId: id(1) });
    expect(t.asked()).toEqual(['1 10']);
    delete t.at(1).failures.titles;
    visit.retry();
    await t.run(SOON);
    expect(t.asked()).toEqual(['1 10', '1 20']);
    expect(countOf(visit)).toBe('30 0 more');
    expect(visit.line.get()).toBeNull();
  });

  it('E5 a 404 isn’t asked again of that index, and the search keeps it: the account is one without, for filters', async () => {
    const t = setupTitles({ accounts: [1, 2] });
    t.at(1).titles = [film('Tern (2024)', 1)];
    t.at(2).titles = [film('Quill (2024)', 2)];
    t.lacksFilters(2);
    const visit = t.service.open(TOP);
    await t.run(SOON);
    expect(t.asked()).toEqual(['1 0', '2 0']);
    expect(drawn(visit)).toEqual(['Tern 1']);
    // Another smart category knows it, and a row of Home too.
    t.service.open(entryOf({ ratingMin: 7 }));
    void t.service.row(TOP, new AbortController().signal);
    await t.run(SOON);
    expect(t.asked()).toEqual(['1 0', '1 0']);
    expect(t.indexes.refOf(id(2))).not.toBeNull();
    expect(t.kept).toEqual([]);

    // It is an hour old, and a build of it is asked for all the same: it has no filters.
    const again = t.service.open(TOP);
    await t.run(stayMs);
    expect(t.companion.asked).toEqual(['ensure 2']);
    expect(again.line.get()).toEqual({ say: 'soon-for', count: 1, accountId: id(2) });
    expect(t.indexes.refOf(id(2))).not.toBeNull();
    t.asked();
    await t.run(BUILT);
    expect(t.asked()).toEqual(['2 0']);
    expect(drawn(again)).toEqual(['Quill 2', 'Tern 1']);
    expect(t.kept.every(([, ref]) => ref !== null)).toBe(true);
  });

  it('E5 a companion that calls that index ready is asked for it once a visit, not again and again', async () => {
    const t = setupTitles({ accounts: [1, 2] });
    t.at(1).titles = [film('Tern (2024)', 1)];
    t.at(2).failures.titles = refused(404);
    const visit = t.service.open(TOP);
    await t.run(5 * HOUR);
    expect(t.companion.asked).toEqual(['ensure 2']);
    expect(t.asked()).toEqual(['1 0', '2 0']);
    expect(visit.line.get()).toEqual({ say: 'limited-for', count: 1, accountId: id(2) });
  });

  it('E5 a 404 while its next pages are read keeps what it gave', async () => {
    const t = setupTitles({ accounts: [1], pages: SMALL });
    t.at(1).titles = films('Tern', 30, 1_000);
    const visit = t.service.open(TOP);
    await t.run(stayMs);
    t.lacksFilters(1);
    visit.hold(10);
    await t.run(SOON);
    expect(countOf(visit)).toBe('20 0 whole');
    expect(visit.line.get()).toMatchObject({ say: 'soon' });
    await t.run(BUILT);
    // Read from the start by the new index, behind the cards that are held.
    expect(t.asked().slice(-3)).toEqual(['1 0', '1 10', '1 20']);
    expect(countOf(visit)).toBe('20 0 more');
    expect(visit.line.get()).toBeNull();
  });

  it('E6 none has an index: `preparing`, with the line that says when', async () => {
    const t = setupTitles({ indexed: [] });
    t.at(1).titles = [film('Tern (2024)', 1)];
    const visit = t.service.open(TOP);
    await t.run(stayMs - 1);
    expect([visit.state.get(), visit.line.get()]).toEqual([{ s: 'loading' }, null]);
    await t.run(SECOND);
    expect(visit.state.get()).toEqual({ s: 'preparing' });
    expect(visit.line.get()).toEqual({ say: 'soon', wait: 'minutes' });
    expect(t.asked()).toEqual([]);
    await t.run(BUILT);
    expect(drawn(visit)).toEqual(['Tern 1']);
    expect(visit.line.get()).toEqual({ say: 'soon-for', count: 2 });
  });

  it('E7 the companion is gone: `failed`, and Try again asks each account again', async () => {
    const t = setupTitles({ accounts: [1, 2] });
    for (const n of [1, 2]) t.at(n).failures.titles = silent();
    const visit = t.service.open(TOP);
    await t.run(SOON);
    expect(visit.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'COMPANION_UNAVAILABLE' },
    });
    t.asked();
    await t.run(HOUR);
    expect(t.asked()).toEqual([]);
    expect(visit.line.get()).toEqual({ say: 'limited' });
    for (const n of [1, 2]) {
      delete t.at(n).failures.titles;
      t.at(n).titles = [film(`Tern ${String(n)} (2024)`, n)];
    }
    visit.retry();
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await t.run(SOON);
    expect(t.asked()).toEqual(['1 0', '2 0']);
    expect(drawn(visit)).toEqual(['Tern 2 2', 'Tern 1 1']);

    // Gone again: the cards that are there stay.
    for (const n of [1, 2]) t.at(n).failures.titles = silent();
    await t.choices(1).setShowAdult(true);
    await t.run(SECOND);
    expect(drawn(visit)).toEqual(['Tern 2 2', 'Tern 1 1']);
    expect(visit.line.get()).toEqual({ say: 'limited' });
  });

  it('E8 an index built again between two pages: no title twice, and the list goes on', async () => {
    const t = setupTitles({ accounts: [1], pages: SMALL });
    t.at(1).titles = films('Tern', 30, 1_000);
    const visit = t.service.open(TOP);
    await t.run(SOON);
    const before = cardsOf(visit);
    t.at(1).titles = [film('New (2024)', 1_001), ...t.at(1).titles];
    t.built(1, 0);
    visit.need(30);
    await t.run(SECOND);
    const names = drawn(visit);
    expect(new Set(names).size).toBe(names.length);
    expect(cardsOf(visit).slice(0, before.length)).toEqual(before);
    expect(countOf(visit)).toBe('30 0 whole');
  });

  it('E9 nothing is built while something plays here (AGENTS.md rule 4)', async () => {
    const t = setupTitles({ indexed: [1] });
    t.playback.set(PLAYING);
    t.service.open(TOP);
    await t.run(HOUR);
    expect(t.companion.calls).toEqual([]);
    t.playback.set(IDLE);
    await t.run(SECOND);
    expect(t.companion.asked).toEqual(['ensure 2']);
    t.playback.set(PLAYING);
    await t.run(MINUTE);
    expect(t.companion.asked).toEqual(['ensure 2', 'cancel 2']);
  });
});

describe('the entry that is open', () => {
  it('O1 Back from a film finds the cards as they were left, without a request', async () => {
    const t = setupTitles({ accounts: [1, 2], pages: SMALL });
    t.at(1).titles = films('Tern', 30, 1_000);
    t.at(2).titles = films('Quill', 30, 1_000);
    const visit = t.service.open(TOP);
    visit.hold(10);
    visit.need(15);
    await t.run(SECOND);
    const before = visit.state.get();
    visit.close();
    t.asked();
    await t.run(HOUR);
    const again = t.service.open(TOP);
    expect(again.state.get()).toBe(before);
    await t.run(SECOND);
    expect(again.state.get()).toBe(before);
    expect(t.asked()).toEqual([]);
    // It goes on from there.
    again.need(25);
    await t.run(SOON);
    expect(countOf(again)).toBe('40 0 more');
  });

  it('O1 goes on with what was on its way when it was left, and asks again what had failed', async () => {
    const t = setupTitles({ indexed: [1, 2, 3] });
    t.at(1).titles = [film('Tern (2024)', 1)];
    t.at(2).titles = [film('Quill (2024)', 2)];
    t.at(2).ms.titles = SECOND;
    t.at(3).failures.titles = refused(503);
    const visit = t.service.open(TOP);
    await t.run(togetherMs);
    expect(drawn(visit)).toEqual(['Tern 1']);
    visit.close();
    expect(t.questions.map(({ isAborted }) => isAborted)).toEqual([false, true, false]);
    t.asked();
    delete t.at(3).failures.titles;
    const again = t.service.open(TOP);
    expect(drawn(again)).toEqual(['Tern 1']);
    await t.run(SECOND + SOON);
    expect(t.asked()).toEqual(['2 0', '3 0']);
    expect(drawn(again)).toEqual(['Quill 2', 'Tern 1']);
  });

  it('O1 asks again behind the cards when an index was built again meanwhile', async () => {
    const t = setupTitles({ accounts: [1] });
    t.at(1).titles = [film('Tern (2024)', 1), film('Quill (2024)', 2)];
    const visit = t.service.open(TOP);
    await t.run(SOON);
    visit.close();
    t.asked();
    t.at(1).titles = [film('New (2024)', 3), ...t.at(1).titles];
    t.built(1, 0);
    const again = t.service.open(TOP);
    expect(drawn(again)).toEqual(['Quill 1', 'Tern 1']);
    again.hold(1);
    await t.run(SOON);
    expect(t.asked()).toEqual(['1 0']);
    expect(drawn(again)).toEqual(['Quill 1', 'Tern 1']);
    expect(countOf(again)).toBe('2 1 whole');
  });

  it('O2 another entry closes the one before: its answers go nowhere', async () => {
    const t = setupTitles({ accounts: [1] });
    t.at(1).titles = [film('Tern (2024)', 1)];
    const first = t.service.open(TOP);
    await t.run(10);
    const second = t.service.open(entryOf({ ratingMin: 7 }));
    expect(t.questions.map(({ isAborted }) => isAborted)).toEqual([true]);
    await t.run(SOON);
    expect(first.state.get()).toEqual({ s: 'loading' });
    expect(drawn(second)).toEqual(['Tern 1']);
    t.asked();
    // What the screen before still says does nothing.
    first.need(100);
    first.retry();
    first.settle();
    first.close();
    await t.run(stayMs);
    expect(t.asked()).toEqual([]);
    expect(t.indexes.plan.get()).toHaveLength(1);
  });

  it('O3 a library’s choices that change ask again, from the first page; what they hide goes at once, held or not', async () => {
    const t = setupTitles({ accounts: [1, 2] });
    const [seven, eight] = [categoryOf('movie', '7'), categoryOf('movie', '8')];
    t.at(1).categories = [seven, eight];
    t.at(1).titles = [
      film('Tern (2024)', 9, { categoryIds: ['8'] }),
      film('Quill (2024)', 7),
      film('Larkhollow (2024)', 5, { categoryIds: ['8'] }),
    ];
    t.at(2).titles = [film('Larkhollow (2024)', 3), film('Saltmarsh (2024)', 1)];
    const visit = t.service.open(TOP);
    await t.run(SOON);
    expect(drawn(visit)).toEqual(['Tern 1', 'Quill 1', 'Larkhollow 1 2', 'Saltmarsh 2']);
    visit.hold(3);
    t.asked();
    const hidden = t.choices(1).setOverride('movie', eight, 'hide');
    await hidden;
    expect(drawn(visit)).toEqual(['Quill 1', 'Larkhollow 2', 'Saltmarsh 2']);
    await t.run(SOON);
    expect(t.asked()).toEqual(['1 0', '2 0']);
    expect(t.questions).toEqual([]);
    expect(drawn(visit)).toEqual(['Quill 1', 'Larkhollow 2', 'Saltmarsh 2']);

    // An account that is removed goes in the same way.
    t.remove(2);
    expect(drawn(visit)).toEqual(['Quill 1']);
    await t.run(SOON);
    expect(t.asked()).toEqual(['1 0']);
    // And one that is added is asked, with the others.
    t.at(3).titles = [film('Newcomer (2024)', 8)];
    t.add(3);
    t.built(3, HOUR);
    await t.run(SOON);
    expect(drawn(visit)).toContain('Quill 1');
  });

  it('O3 also what was changed while it was closed', async () => {
    const t = setupTitles({ accounts: [1] });
    const eight = categoryOf('movie', '8');
    t.at(1).categories = [categoryOf('movie', '7'), eight];
    t.at(1).titles = [film('Tern (2024)', 9, { categoryIds: ['8'] }), film('Quill (2024)', 7)];
    const visit = t.service.open(TOP);
    await t.run(SOON);
    visit.close();
    t.asked();
    await t.choices(1).setOverride('movie', eight, 'hide');
    await t.run(SOON);
    expect(t.asked()).toEqual([]);
    const again = t.service.open(TOP);
    expect(drawn(again)).toEqual(['Quill 1']);
    await t.run(SOON);
    expect(t.asked()).toEqual(['1 0']);
  });

  it('O4 no filter, no name and no index ID in a log line', async () => {
    const t = setupTitles({ indexed: [1, 2] });
    t.at(1).titles = [film('Tern (2024)', 1)];
    t.at(2).failures.titles = refused(500);
    t.companion.refusals.set(3, 'PROVIDER_DOWN');
    const visit = t.service.open({ ...entryOf({ leaveOut: ['Concerts'] }), name: 'Evenings' });
    await t.run(MINUTE);
    visit.retry();
    await t.run(MINUTE);
    t.lacksFilters(1);
    t.service.open(TOP);
    await t.run(MINUTE);
    const said = JSON.stringify(t.log.lines);
    expect(said).toContain('smart: the accounts have answered');
    // Once, until it answers.
    expect(said.split('smart: an account was left out')).toHaveLength(3);
    expect(said).toContain('smart: an index answers no filter');
    expect(said).not.toMatch(
      /Tern|Evenings|Concerts|own-|movies-|rating|0000|provider\.|USER|PASS/,
    );
    expect(said).not.toContain(id(1));
  });

  it('O5 a card that didn’t change is the same object: the grid draws nothing again', async () => {
    const t = setupTitles({ accounts: [1, 2], pages: SMALL });
    t.at(1).titles = films('Tern', 30, 1_000);
    t.at(2).titles = [film('Tern 3 (2024)', 995), film('Quill (2024)', 1)];
    const visit = t.service.open(TOP);
    await t.run(SOON);
    const before = cardsOf(visit);
    let changes = 0;
    visit.state.subscribe(() => (changes += 1));
    visit.settle();
    expect(changes).toBe(0);
    visit.need(10);
    await t.run(SOON);
    expect(
      cardsOf(visit)
        .slice(0, 10)
        .every((card, at) => card === before[at]),
    ).toBe(true);
    // Read again from the start, they are as they were.
    const all = cardsOf(visit);
    await t.choices(1).setShowAdult(true);
    await t.run(SECOND);
    expect(t.asked().filter((what) => what === '1 0')).toHaveLength(2);
    expect(cardsOf(visit)).toHaveLength(all.length);
    expect(cardsOf(visit).every((card, at) => card === all[at])).toBe(true);
  });

  describe('the pages of many accounts, put together a slice at a time', () => {
    const twelve = Array.from({ length: 12 }, (_, at) => at + 1);
    function ofTwelve(isSlow: boolean): ReturnType<typeof setupTitles> {
      const t = setupTitles({ accounts: twelve, pages: SMALL, isSlow });
      for (const n of twelve) {
        t.at(n).titles = films(`Tern ${String(n % 5)}`, 25, 1_000 + n, 1 + (n % 3));
        t.at(n).ms.titles = 20 + n * 40;
      }
      return t;
    }

    it('gives the cards that one go gives, and asks the same pages', async () => {
      const [t, plain] = [ofTwelve(true), ofTwelve(false)];
      const both = [t, plain].map((one) => ({ one, visit: one.service.open(TOP) }));
      for (const count of [0, 6, 18, 30]) {
        for (const { one, visit } of both) {
          visit.hold(count);
          await one.run(2 * SECOND);
        }
        const [mine, whole] = both.map(({ visit }) => [drawn(visit), countOf(visit)]);
        expect(mine).toEqual(whole);
      }
      expect(t.asked().sort()).toEqual(plain.asked().sort());
    });

    it('shows the cards of before until it is whole, and loads while there is none', async () => {
      const t = ofTwelve(true);
      const visit = t.service.open(TOP);
      const seen = new Set<number>();
      visit.state.subscribe(() => seen.add(cardsOf(visit).length));
      await t.run(2 * SECOND);
      // Never an empty list that is ready, nor a part of one.
      expect([...seen]).toEqual([10]);
    });

    it('left in the middle: it stops, and what came is there on the way back', async () => {
      const t = ofTwelve(true);
      const visit = t.service.open(TOP);
      await t.run(togetherMs);
      // The join has begun, and no slice after its first one has run.
      expect(drawn(visit)).toEqual(['loading']);
      visit.close();
      await t.run(HOUR);
      expect(visit.state.get()).toEqual({ s: 'loading' });
      const again = t.service.open(TOP);
      await t.run(2 * SECOND);
      expect(drawn(again)).toHaveLength(10);
    });

    it('the person who goes down meanwhile keeps the cards up to there; settled, they are in order', async () => {
      const t = ofTwelve(true);
      t.at(12).ms.titles = SECOND;
      t.at(12).titles = films('Quill', 25, 1_005);
      const visit = t.service.open(TOP);
      await t.run(SECOND - 100);
      const before = drawn(visit);
      await t.run(105);
      // The late account has answered, and its titles are being put in.
      visit.hold(8);
      await t.run(SECOND);
      expect(drawn(visit).slice(0, 8)).toEqual(before.slice(0, 8));
      visit.settle();
      await t.run(SECOND);
      expect(drawn(visit)).not.toEqual(before);
      expect(drawn(visit).some((name) => name.startsWith('Quill'))).toBe(true);
    });

    it('what a library hides goes at once, in the middle too', async () => {
      const t = ofTwelve(true);
      const visit = t.service.open(TOP);
      await t.run(2 * SECOND);
      visit.need(30);
      t.remove(3);
      expect(drawn(visit).some((name) => name.split(' ').slice(-1)[0] === '3')).toBe(false);
      await t.run(2 * SECOND);
      expect(cardsOf(visit).length).toBeGreaterThanOrEqual(30);
      t.service.dispose();
      expect(t.time.pending()).toBe(0);
    });
  });

  it('lets everything go when the app stops', async () => {
    const t = setupTitles({ indexed: [1] });
    const visit = t.service.open(TOP);
    await t.run(10);
    t.service.dispose();
    expect(t.questions.map(({ isAborted }) => isAborted)).toEqual([true]);
    // The companion of the test ends its answer; nothing of the service is left.
    await t.run(SOON);
    expect(visit.state.get()).toEqual({ s: 'loading' });
    expect(t.time.pending()).toBe(0);
  });
});

describe('a row of Home, and the counts of a filter', () => {
  const { signal } = new AbortController();

  it('the first cards of the accounts that have an index: 20, newest first, a film once', async () => {
    const t = setupTitles({ indexed: [1, 2] });
    t.at(1).titles = films('Tern', 30, 1_000);
    t.at(2).titles = [film('Quill (2024)', 2_000), film('Tern 1 (2024)', 1_500)];
    const row = t.service.row(TOP, signal);
    await t.run(SOON);
    const cards = await row;
    expect(cards).toHaveLength(20);
    expect(cards?.[1]?.sources.map(({ accountId }) => accountId)).toEqual([id(2), id(1)]);
    expect(t.questions.map(({ n, request }) => [n, request.limit])).toEqual([
      [1, 20],
      [2, 20],
    ]);
    expect(t.companion.calls).toEqual([]);
  });

  it('no row when nobody has a title, nobody answers in 3 s, or Home has gone', async () => {
    const t = setupTitles({ accounts: [1] });
    const empty = t.service.row(TOP, signal);
    await t.run(SOON);
    await expect(empty).resolves.toBeNull();
    t.at(1).titles = [film('Tern (2024)', 1)];
    t.at(1).ms.titles = HOUR;
    const late = t.service.row(TOP, signal);
    await t.run(answerMs);
    await expect(late).resolves.toBeNull();
    expect(t.questions[t.questions.length - 1]?.isAborted).toBe(true);
    const stop = new AbortController();
    const left = t.service.row(TOP, stop.signal);
    await t.run(10);
    stop.abort();
    await expect(left).resolves.toBeNull();
    await t.run(HOUR);
    expect(t.time.pending()).toBe(0);
  });

  it('counts by account, asks for one title each, and says nothing of one that can’t answer', async () => {
    const t = setupTitles({ indexed: [1, 2] });
    t.at(1).titles = films('Tern', 3, 9);
    t.at(2).titles = films('Quill', 5, 9);
    const counts = t.service.count({ v: 1, kind: 'movie', ratingMin: 7 }, signal);
    await t.run(SOON);
    await expect(counts).resolves.toEqual([
      { accountId: id(1), total: 3 },
      { accountId: id(2), total: 5 },
    ]);
    expect(t.questions.map(({ request }) => request.limit)).toEqual([1, 1]);
    const stop = new AbortController();
    const older = t.service.count(TOP.filter, stop.signal);
    stop.abort();
    const refusal = older.catch((caught: unknown) => caught);
    await t.run(SOON);
    await expect(refusal).resolves.toMatchObject({ error: { code: 'UNKNOWN' } });
  });
});

describe('the rail hears what the accounts have (DESIGN.md §6)', () => {
  const offers = (t: ReturnType<typeof setupTitles>): boolean => {
    t.service.opened('movie');
    return t.service.entries.movie.get().some((one) => one.id === TOP.id);
  };

  it('a preset for which each has answered 0 is gone the next time the section opens', async () => {
    const t = setupTitles({ indexed: [1, 2] });
    t.service.open(TOP);
    await t.run(SOON);
    // The third has no index: nobody knows.
    expect(offers(t)).toBe(true);
    await t.run(BUILT);
    expect(t.service.entries.movie.get().some((one) => one.id === TOP.id)).toBe(true);
    expect(offers(t)).toBe(false);
  });

  it('a row of Home says it too, and an account that failed says nothing', async () => {
    const t = setupTitles({ accounts: [1, 2] });
    const { signal } = new AbortController();
    t.at(2).failures.titles = refused(503);
    const failed = t.service.row(TOP, signal);
    await t.run(SOON);
    await failed;
    expect(offers(t)).toBe(true);
    delete t.at(2).failures.titles;
    const answered = t.service.row(TOP, signal);
    await t.run(SOON);
    await answered;
    expect(offers(t)).toBe(false);
  });

  it('a total of an index that was built again meanwhile proves nothing', async () => {
    const t = setupTitles({ accounts: [1, 2], indexed: [] });
    t.built(1, 25 * HOUR);
    const visit = t.service.open(TOP);
    await t.run(stayMs + SOON);
    // Both builds run, the first account's then the second's, which has no film either.
    t.at(1).titles = [film('Tern (2024)', 1)];
    await t.run(4 * BUILT);
    visit.close();
    expect(offers(t)).toBe(true);
    const again = t.service.open(TOP);
    await t.run(SOON);
    expect(drawn(again)).toEqual(['Tern 1']);
  });

  it('nor does it in a row of Home, when another account answers after that build', async () => {
    const t = setupTitles({ accounts: [1, 2] });
    t.at(2).ms.titles = SECOND;
    const row = t.service.row(TOP, new AbortController().signal);
    await t.run(SOON);
    t.built(1, 0);
    await t.run(SECOND);
    await expect(row).resolves.toBeNull();
    expect(offers(t)).toBe(true);
  });
});
