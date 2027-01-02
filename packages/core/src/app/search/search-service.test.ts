// The search's service (CORE-16; DESIGN.md §2, §3, §5 to §8; US-37, US-69): S1 to S20 and S22 to S26 of
// its specification. S21 is in ../companion/index-calls.test.ts. The real companion, provider and data
// worker's search: server/companion/dev/search.test.ts.
import { describe, expect, it } from 'vitest';
import { fail, type Account, type ErrorCode, type LibraryKey } from '../../domain/index.ts';
import { EXPIRED, LATER, logged } from '../sources/accounts-view.test-support.ts';
import { afterStopped } from './builds.ts';
import { SEARCH_LIMITS } from './limits.ts';
import {
  categoryOf,
  id,
  SECOND,
  setupSearch,
  shown,
  title,
} from './search-service.test-support.ts';
import type { SearchView } from './types.ts';

/** The pause, and time for every account of the tests to answer. */
const PAUSE = 300;
const ANSWERED = 1_000;
const refused = (httpStatus?: number, code: ErrorCode = 'COMPANION_UNAVAILABLE') =>
  fail(code, 'search', httpStatus === undefined ? {} : { httpStatus });

/** Each account has its own film, and all have Quill. */
function withFilms(t: ReturnType<typeof setupSearch>, ...numbers: number[]): void {
  for (const n of numbers) {
    t.at(n).titles = [title('movie', '1', 'Quill'), title('movie', '2', `Quill part ${String(n)}`)];
  }
}

/** A search open on accounts 1 to 3, all with their films. */
function opened(o: Parameters<typeof setupSearch>[0] = {}, again?: SearchView) {
  const t = setupSearch(o);
  withFilms(t, ...(o.accounts ?? [{ n: 1 }, { n: 2 }, { n: 3 }]).map(({ n }) => n));
  const visit = t.service.open(again);
  const films = (): string[] => shown(visit.view.get().cards.movie);
  /** Types it, and waits until everybody has answered. */
  const search = async (text: string): Promise<void> => {
    visit.type(text);
    await t.run(PAUSE + ANSWERED);
  };
  return { ...t, visit, films, search };
}

describe('the text', () => {
  it('S1 asks 300 ms after the last change, once; `submit` asks at once', async () => {
    const t = opened({ accounts: [{ n: 1 }] });
    t.visit.type('q');
    await t.run(200);
    t.visit.type('qu');
    await t.run(299);
    expect(t.asked()).toEqual([]);
    await t.run(1);
    expect(t.asked()).toEqual(['index 1 qu']);
    await t.run(ANSWERED);
    expect(t.asked()).toEqual([]);
    t.visit.type('quill');
    t.visit.submit();
    await t.run(0);
    expect(t.asked()).toEqual(['index 1 quill']);
    await t.run(ANSWERED);
    expect(t.asked()).toEqual([]);
    // The same text again.
    t.visit.submit();
    await t.run(0);
    expect(t.asked()).toEqual(['index 1 quill']);
  });

  it('S1 asks nothing for the same words, with a space after them', async () => {
    const t = opened({ accounts: [{ n: 1 }] });
    await t.search('quill');
    t.asked();
    await t.search(' quill ');
    expect(t.asked()).toEqual([]);
    expect(t.visit.view.get().busy).toBe(false);
  });

  it('S2 a text without a word empties the list and asks nobody', async () => {
    const t = opened();
    await t.search('quill');
    expect(t.films()).not.toEqual([]);
    t.asked();
    t.visit.type(' – ');
    expect(t.visit.view.get()).toEqual({
      query: '',
      cards: { live: [], movie: [], series: [] },
      busy: false,
    });
    t.visit.submit();
    await t.run(ANSWERED);
    expect(t.asked()).toEqual([]);
  });

  it('S3 one letter, and an Arabic text, are asked as typed', async () => {
    const t = opened({ accounts: [{ n: 1 }] });
    t.at(1).titles.push(title('movie', '9', 'مدينة الأنوار'));
    await t.search('q');
    await t.search(' مدينه انوار');
    expect(t.asked()).toEqual(['index 1 q', 'index 1 مدينه انوار']);
    expect(t.films()).toEqual(['مدينة الأنوار 1']);
    await t.search('x'.repeat(150));
    expect(t.asked()).toEqual([`index 1 ${'x'.repeat(100)}`]);
  });

  it('S4 a new text aborts the requests of the one before', async () => {
    const t = opened({ indexed: [1, 2] });
    for (const n of [1, 2, 3]) t.at(n).ms.index = t.at(n).ms.device = 5 * SECOND;
    t.visit.type('quill');
    await t.run(PAUSE + 100);
    const before = t.questions.filter(({ what }) => what.endsWith('quill'));
    expect(before.map(({ what }) => what)).toEqual([
      'index 1 quill',
      'index 2 quill',
      'device 3 quill',
    ]);
    t.visit.type('quill part');
    await t.run(10 * SECOND);
    expect(before.map(({ isAborted }) => isAborted)).toEqual([true, true, true]);
    // It is no silence of the companion's.
    expect(t.visit.line.get()).toEqual({ say: 'soon-for', count: 1, accountId: id(3) });
    // The same text asked again, by the Search key, stops the first time.
    t.questions.length = 0;
    t.visit.submit();
    await t.run(100);
    t.visit.submit();
    await t.run(10 * SECOND);
    const twice = t.questions.filter(({ what }) => what === 'index 1 quill part');
    expect(twice.map(({ isAborted }) => isAborted)).toEqual([true, false]);
  });

  it('S5 an answer to an older text is never shown, even when it comes last', async () => {
    const t = opened({ accounts: [{ n: 1 }] });
    const seen: string[] = [];
    t.visit.view.subscribe(({ query }) => seen.push(query));
    t.at(1).ms.index = 3 * SECOND;
    t.visit.type('quill');
    await t.run(PAUSE);
    t.at(1).ms.index = 10;
    await t.search('part');
    expect(t.films()).toEqual(['Quill part 1 1']);
    await t.run(5 * SECOND);
    expect(t.films()).toEqual(['Quill part 1 1']);
    expect(seen).not.toContain('quill');
  });

  it('S5 a field emptied while its cards are being made stays empty', async () => {
    // The answer comes 20 ms after the pause, and its kinds are merged in three tasks.
    for (const tasks of [0, 1, 2, 3]) {
      const t = opened({ accounts: [{ n: 1 }] });
      const { clock } = t.time;
      t.visit.type('quill');
      await t.run(PAUSE + 19);
      const empty = (left: number): void => {
        if (left === 0) t.visit.type('');
        else clock.after(0, () => empty(left - 1));
      };
      clock.after(1, () => empty(tasks));
      await t.run(ANSWERED);
      expect(t.visit.view.get()).toMatchObject({ query: '', cards: { movie: [] }, busy: false });
    }
  });

  it('S6 the same text asked again: a slow account keeps its cards until it answers', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }] });
    await t.search('quill');
    t.at(2).ms.index = 900;
    t.at(2).titles = [title('movie', '1', 'Quill')];
    t.visit.submit();
    await t.run(500);
    expect(t.films()).toEqual(['Quill 1 2', 'Quill part 1 1', 'Quill part 2 2']);
    await t.run(500);
    expect(t.films()).toEqual(['Quill 1 2', 'Quill part 1 1']);
  });

  it('S6 the cards before stay until the new text is answered; `query` says whose they are', async () => {
    const t = opened({ accounts: [{ n: 1 }] });
    await t.search('quill');
    t.at(1).ms.index = 2 * SECOND;
    t.visit.type('part');
    await t.run(PAUSE + SECOND);
    expect(t.visit.view.get()).toMatchObject({ query: 'quill', busy: true });
    expect(t.films()).toEqual(['Quill 1', 'Quill part 1 1']);
    await t.run(SECOND);
    expect(t.visit.view.get()).toMatchObject({ query: 'part', busy: false });
    expect(t.films()).toEqual(['Quill part 1 1']);
  });
});

describe('the indexes, opened before the first letter', () => {
  const ACCOUNTS = [1, 2, 3, 4, 5, 6].map((n) => ({ n }));
  const aheadOf = (t: ReturnType<typeof setupSearch>): string[] => t.ahead.map(({ what }) => what);

  it('S26 when Search opens each index is asked for nothing, once; four at a time', async () => {
    const t = opened({ accounts: ACCOUNTS, indexed: [1, 2, 3, 5, 6] });
    await t.run(1);
    expect(aheadOf(t)).toEqual(['index 1', 'index 2', 'index 3', 'index 5']);
    await t.run(ANSWERED);
    expect(aheadOf(t)).toEqual(['index 1', 'index 2', 'index 3', 'index 5', 'index 6']);
    expect(t.ahead[0]?.request).toMatchObject({ q: '', kinds: [], excludeCategoryIds: {} });
    expect(t.visit.view.get()).toMatchObject({ query: '', busy: false });
    // Not again after a choice that changes, nor after a text.
    t.isGrouped.set(false);
    await t.search('quill');
    t.visit.type('');
    t.isGrouped.set(true);
    await t.run(ANSWERED);
    expect(aheadOf(t)).toHaveLength(5);
    // The next visit asks once more: an open index answers at once.
    t.service.open();
    await t.run(ANSWERED);
    expect(aheadOf(t)).toHaveLength(10);
  });

  it('S26 a text doesn’t wait for them: what runs is aborted, the others aren’t asked', async () => {
    const t = opened({ accounts: ACCOUNTS });
    for (const { n } of ACCOUNTS) t.at(n).ms.index = SECOND;
    t.visit.type('q');
    await t.run(PAUSE + 1);
    expect(t.ahead.map(({ isAborted }) => isAborted)).toEqual([true, true, true, true]);
    expect(t.asked()).toEqual([1, 2, 3, 4].map((n) => `index ${String(n)} q`));
    // It is no silence of the companion's.
    expect(t.visit.line.get()).toBeNull();
  });

  it('S26 nobody is asked without a companion, nor with a text that comes back', async () => {
    const without = opened({ isAvailable: false });
    await without.run(ANSWERED);
    expect(without.ahead).toEqual([]);
    const cards = { live: [], movie: [], series: [] };
    const back = opened({}, { query: 'quill', cards, busy: false });
    await back.run(ANSWERED);
    expect(back.ahead).toEqual([]);
    expect(back.asked()).toHaveLength(3);
  });

  it('S26 a person who leaves at once: four were asked at most, and no other is', async () => {
    const t = opened({ accounts: ACCOUNTS });
    await t.run(1);
    t.visit.close();
    await t.run(10 * SECOND);
    expect(t.ahead.map(({ isAborted }) => isAborted)).toEqual([true, true, true, true]);
    expect(t.time.pending()).toBe(0);
  });

  it('S26 a companion known late, and an index built meanwhile, are asked then, once each', async () => {
    const t = opened({ indexed: [1, 2], isAvailable: false });
    await t.run(ANSWERED);
    expect(aheadOf(t)).toEqual([]);
    t.available.set(true);
    await t.run(ANSWERED);
    expect(aheadOf(t)).toEqual(['index 1', 'index 2']);
    // A build says how it goes every 3 s, which changes the plan each time.
    for (const step of ['live', 'movie', 'series', 'saving'] as const) {
      const since = t.time.clock.now();
      t.setPhase(3, { at: 'running', indexId: 'x', step, since, askAt: since } as never);
      await t.run(3 * SECOND);
    }
    expect(aheadOf(t)).toHaveLength(2);
    t.built(3);
    await t.run(ANSWERED);
    expect(aheadOf(t)).toEqual(['index 1', 'index 2', 'index 3']);
    t.setPhase(3, { at: 'rest' });
    await t.run(ANSWERED);
    expect(aheadOf(t)).toHaveLength(3);
  });

  it('S26 once a text was asked, an index that comes is not opened for nothing', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }], indexed: [1] });
    await t.search('quill');
    t.visit.type('');
    t.built(2);
    await t.run(ANSWERED);
    expect(aheadOf(t)).toEqual(['index 1']);
  });

  it('S26 an index that is gone, or refused, leaves the others theirs, and says nothing', async () => {
    const t = opened({ accounts: ACCOUNTS });
    t.at(1).failures.index = refused(404);
    t.at(2).failures.index = refused(500);
    await t.run(ANSWERED);
    expect(aheadOf(t)).toEqual(ACCOUNTS.map(({ n }) => `index ${String(n)}`));
    expect(t.visit.line.get()).toBeNull();
    expect([t.log.lines, t.told]).toEqual([[], ['follow 1 2 3 4 5 6']]);
  });

  it('S26 a text that comes while the later ones are opened asks the account in use first', async () => {
    const t = opened({ accounts: ACCOUNTS });
    for (const n of [3, 4, 5, 6]) t.at(n).ms.index = SECOND;
    t.visit.type('q');
    await t.run(PAUSE + 1);
    expect(t.ahead).toHaveLength(6);
    expect(t.asked()).toEqual([1, 2, 3, 4].map((n) => `index ${String(n)} q`));
  });

  it('S26 a companion that is away ends it, and says nothing: the next text asks and says', async () => {
    const t = opened({ accounts: ACCOUNTS });
    for (const { n } of ACCOUNTS) t.at(n).failures.index = refused();
    await t.run(ANSWERED);
    // The four, and the one that had the turn of the first to fail.
    expect(t.ahead).toHaveLength(5);
    expect(t.visit.line.get()).toBeNull();
    expect(t.log.lines).toEqual([]);
    await t.search('quill');
    expect(t.asked()).toContain('index 1 quill');
    expect(t.visit.line.get()).toEqual({ say: 'limited' });
  });
});

describe('several accounts, one list', () => {
  it('S7 one request per account, naming one index; four at once, the account in use first', async () => {
    const accounts = [1, 2, 3, 4, 5, 6].map((n) => ({ n }));
    const t = opened({ accounts });
    await t.session.activate(id(3));
    await t.search('quill');
    expect(t.asked()).toEqual([3, 1, 2, 4, 5, 6].map((n) => `index ${String(n)} quill`));
    expect(t.most.atOnce).toBe(4);
    expect(t.films()[0]).toBe('Quill 3 1 2 4 5 6');
  });

  it('S8 shows the accounts together, or after 400 ms those that are in; later ones join', async () => {
    const t = opened();
    const seen: string[][] = [];
    let last = t.visit.view.get().cards;
    t.visit.view.subscribe(({ query, cards }) => {
      if (query === 'quill' && cards !== last) seen.push(shown(cards.movie));
      last = cards;
    });
    t.at(2).ms.index = 200;
    t.at(3).ms.index = 900;
    t.visit.type('quill');
    await t.run(PAUSE + 399);
    expect(seen).toEqual([]);
    await t.run(1);
    expect(seen).toEqual([['Quill 1 2', 'Quill part 1 1', 'Quill part 2 2']]);
    expect(t.visit.view.get().busy).toBe(true);
    await t.run(500);
    expect(seen).toHaveLength(2);
    expect(t.films()).toEqual([
      'Quill 1 2 3',
      'Quill part 1 1',
      'Quill part 2 2',
      'Quill part 3 3',
    ]);
    expect(t.visit.view.get().busy).toBe(false);
    // All of them within 400 ms: once.
    seen.length = 0;
    t.at(3).ms.index = 20;
    await t.search('part');
    await t.search('quill');
    expect(seen).toEqual([['Quill 1 2 3', 'Quill part 1 1', 'Quill part 2 2', 'Quill part 3 3']]);
  });

  it('S8 accounts asked again are waited for together too, and 400 ms at most', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }], isAvailable: false });
    for (const n of [1, 2]) {
      t.at(n).titles.push(title('movie', '3', `Quill whole ${String(n)}`, { categoryIds: ['8'] }));
    }
    const opened1 = ['Quill 1 2', 'Quill part 1 1', 'Quill part 2 2'];
    // This one was late: the next wait starts anew all the same.
    t.at(2).ms.device = 900;
    await t.search('quill');
    expect(t.films()).toEqual(opened1);
    let changes = 0;
    let last = t.visit.view.get().cards;
    t.visit.view.subscribe(({ cards }) => {
      if (cards !== last) changes += 1;
      last = cards;
    });
    // The companion comes, and both have an index.
    t.at(2).ms.index = 2_900;
    t.available.set(true);
    await t.run(399);
    expect(changes).toBe(0);
    await t.run(1);
    expect(t.films()).toEqual([...opened1.slice(0, 2), 'Quill whole 1 1', 'Quill part 2 2']);
    expect(t.visit.view.get().busy).toBe(true);
    await t.run(2_500);
    expect(t.films()).toEqual([
      ...opened1.slice(0, 2),
      'Quill whole 1 1',
      'Quill part 2 2',
      'Quill whole 2 2',
    ]);
    expect(t.visit.view.get().busy).toBe(false);
    expect(changes).toBe(2);
  });

  it('S8 indexes that come one after another don’t push the 400 ms back', async () => {
    const t = opened({ indexed: [] });
    for (const n of [1, 2]) {
      t.at(n).titles.push(title('movie', '3', `Quill whole ${String(n)}`, { categoryIds: ['8'] }));
    }
    await t.search('quill');
    expect(t.films()).not.toContain('Quill whole 1 1');
    // The second one comes before the first has answered, and takes a while.
    t.at(1).ms.index = 200;
    t.at(2).ms.index = 3 * SECOND;
    t.built(1);
    await t.run(100);
    t.built(2);
    await t.run(299);
    expect(t.films()).not.toContain('Quill whole 1 1');
    await t.run(1);
    expect(t.films()).toContain('Quill whole 1 1');
    expect(t.visit.view.get().busy).toBe(true);
    await t.run(3 * SECOND);
    expect(t.films()).toContain('Quill whole 2 2');
    expect(t.visit.view.get().busy).toBe(false);
  });

  it('S9 an answer that comes while the others are being merged joins them: one list, once', async () => {
    const t = opened();
    const seen: string[][] = [];
    let last = t.visit.view.get().cards;
    t.visit.view.subscribe(({ cards }) => {
      if (cards !== last) seen.push(shown(cards.movie));
      last = cards;
    });
    // Its time comes with the end of the wait, after the merge has begun and before its first task.
    t.at(3).ms.index = 400;
    await t.search('quill');
    expect(seen).toEqual([['Quill 1 2 3', 'Quill part 1 1', 'Quill part 2 2', 'Quill part 3 3']]);
    expect(t.log.lines.filter(({ message }) => message === 'search: answered')).toHaveLength(1);
  });

  it('S9 each kind is merged in a task of its own', async () => {
    const t = opened({ accounts: [{ n: 1 }] });
    t.visit.type('quill');
    await t.run(PAUSE);
    // Its answer is in, and none of the three tasks has run.
    await t.run(20 - 1);
    const { clock } = t.time;
    let tasks = 0;
    const count = (): void => {
      if (t.visit.view.get().query === 'quill') return;
      tasks += 1;
      clock.after(0, count);
    };
    clock.after(1, count);
    await t.run(1);
    expect(t.films()).toEqual(['Quill 1', 'Quill part 1 1']);
    expect(tasks).toBeGreaterThanOrEqual(3);
  });

  it('S10 `hold` keeps the first cards in place when an answer joins; a new text lets go', async () => {
    const t = opened();
    // The third has the exact title, and comes last.
    t.at(1).titles = [title('movie', '1', 'Quill one'), title('movie', '2', 'Quill two')];
    t.at(2).titles = [];
    t.at(3).titles = [title('movie', '1', 'Quill')];
    t.at(3).ms.index = 900;
    t.visit.type('quill');
    await t.run(PAUSE + 500);
    expect(t.films()).toEqual(['Quill one 1', 'Quill two 1']);
    t.visit.hold('movie', 1);
    await t.run(SECOND);
    expect(t.films()).toEqual(['Quill one 1', 'Quill 3', 'Quill two 1']);
    await t.search('two');
    await t.search('quill');
    expect(t.films()).toEqual(['Quill 3', 'Quill one 1', 'Quill two 1']);
  });

  it('S11 one account chosen: that one alone, nothing grouped', async () => {
    const t = opened({ accounts: [{ n: 1, status: EXPIRED }, { n: 2 }, { n: 3 }] });
    t.at(1).titles = [title('live', '1', 'Channel A'), title('live', '2', 'Channel A HD')];
    t.at(2).titles = [title('live', '1', 'Channel A'), title('live', '2', 'Channel A HD')];
    await t.search('channel a');
    // Under All accounts the expired one is left out (US-69 AC5), and channels are Live TV's rows.
    expect(t.asked()).toEqual(['index 2 channel a', 'index 3 channel a']);
    expect(shown(t.visit.view.get().cards.live)).toEqual(['Channel A 2 2']);
    // Chosen by itself, it is searched.
    t.isAll.set(false);
    await t.run(ANSWERED);
    expect(t.asked()).toEqual(['index 1 channel a']);
    expect(shown(t.visit.view.get().cards.live)).toEqual(['Channel A 1', 'Channel A HD 1']);
    expect(t.told).toEqual(['follow 2 3', 'follow 1']);
  });

  it('S11b the account in use has ended and one other is left: that one is searched, HD and 4K two cards (US-71 AC12)', async () => {
    const t = opened({ accounts: [{ n: 1, status: EXPIRED }, { n: 2 }] });
    for (const n of [1, 2]) {
      t.at(n).titles = ['Brivo (2020)', 'Brivo 4K (2020)'].map((name, i) =>
        title('movie', String(i), name),
      );
      t.at(n).titles.push(title('live', '5', 'Brivo'));
    }
    // Whatever "Live TV from every account" says: its channels are the only ones there are.
    t.isGrouped.set(false);
    await t.search('brivo');
    expect(t.asked()).toEqual(['index 2 brivo']);
    const { live, movie } = t.visit.view.get().cards;
    expect(live.map(({ sources }) => sources.length)).toEqual([1]);
    expect(movie.map(({ sources }) => sources.length)).toEqual([1, 1]);
    // Ended while the search is open, it is the same; renewed, it is searched with the other.
    t.status(1, LATER);
    await t.run(ANSWERED);
    expect(t.asked()).toEqual(['index 1 brivo', 'index 2 brivo']);
    t.status(1, EXPIRED);
    await t.run(ANSWERED);
    expect(t.asked()).toEqual(['index 2 brivo']);
  });

  it('S12 channels of the other accounts only while Live TV shows them', async () => {
    const t = opened();
    for (const n of [1, 2, 3]) {
      t.at(n).titles = ['Brivo', 'Brivo HD'].map((name, i) => title('live', String(i), name));
      t.at(n).titles.push(title('movie', '1', 'Brivo'));
    }
    t.isGrouped.set(false);
    await t.search('brivo');
    const { live, movie } = t.visit.view.get().cards;
    expect([shown(live), shown(movie)]).toEqual([['Brivo 1', 'Brivo HD 1'], ['Brivo 1 2 3']]);
    const kinds = t.questions.map(({ what, request }) => [what, request.kinds.join(' ')]);
    expect(kinds).toEqual([
      ['index 1 brivo', 'live movie series'],
      ['index 2 brivo', 'movie series'],
      ['index 3 brivo', 'movie series'],
    ]);
  });
});

describe('an account that has no index, and a companion that doesn’t answer', () => {
  it('S13 an account without an index: its opened categories; again, whole, once it has one', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }], indexed: [1] });
    t.at(2).titles = [
      title('movie', '1', 'Quill'),
      title('movie', '3', 'Quill and ink', { categoryIds: ['8'] }),
    ];
    t.at(2).categories.push(categoryOf('movie', '8'));
    await t.run(100);
    // Made ready before the first letter, and only for that one (DESIGN.md §9).
    expect(t.questions.map(({ what }) => what)).toEqual(['device 2']);
    await t.search('quill');
    expect(t.asked()).toEqual(['index 1 quill', 'device 2 quill']);
    expect(t.films()).toEqual(['Quill 1 2', 'Quill part 1 1']);
    expect(t.visit.line.get()).toEqual({ say: 'soon-for', count: 1, accountId: id(2) });
    expect(t.holds.now).toBe(0);
    t.built(2);
    expect(t.visit.line.get()).toBeNull();
    expect(t.visit.view.get().busy).toBe(true);
    await t.run(ANSWERED);
    expect(t.asked()).toEqual(['index 2 quill']);
    expect(t.films()).toEqual(['Quill 1 2', 'Quill part 1 1', 'Quill and ink 2']);
  });

  it('S13 an index that comes while the opened categories are still searched is asked right after', async () => {
    const t = opened({ accounts: [{ n: 1 }], indexed: [] });
    t.at(1).ms.device = 200;
    t.visit.type('quill');
    await t.run(PAUSE + 100);
    t.built(1);
    await t.run(ANSWERED);
    expect(t.asked()).toEqual(['device 1 quill', 'index 1 quill']);
    expect(t.visit.view.get().busy).toBe(false);
  });

  it('S13 opened categories that couldn’t answer: the index does, once it is there', async () => {
    const t = opened({ accounts: [{ n: 1 }], indexed: [] });
    t.at(1).failures.device = fail('PROVIDER_DOWN', 'search');
    await t.search('quill');
    expect(t.visit.view.get()).toMatchObject({ query: '', error: { code: 'PROVIDER_DOWN' } });
    t.built(1);
    await t.run(ANSWERED);
    expect(t.asked()).toEqual(['device 1 quill', 'index 1 quill']);
    expect(t.films()).toEqual(['Quill 1', 'Quill part 1 1']);
    expect(t.visit.view.get()).not.toHaveProperty('error');
  });

  it('S14 no answer from the companion: the opened categories, no other try for 30 s, and each account is `limited` until it answers again', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }] });
    for (const n of [1, 2]) {
      t.at(n).ms.index = 3 * SECOND;
      t.at(n).failures.index = refused();
    }
    expect(t.visit.line.get()).toBeNull();
    t.visit.type('quill');
    await t.run(PAUSE + 3 * SECOND);
    expect(t.visit.line.get()).toEqual({ say: 'limited' });
    await t.run(SECOND);
    expect(t.asked()).toEqual([
      'index 1 quill',
      'index 2 quill',
      'device 1 quill',
      'device 2 quill',
    ]);
    expect(t.films()).toEqual(['Quill 1 2', 'Quill part 1 1', 'Quill part 2 2']);
    // It is back, and nobody asks it for 30 s: the next text doesn't wait 3 s.
    for (const n of [1, 2]) {
      t.at(n).ms.index = 20;
      delete t.at(n).failures.index;
    }
    await t.search('part');
    expect(t.asked()).toEqual(['device 1 part', 'device 2 part']);
    await t.run(30 * SECOND);
    // Time alone asks nothing, and proves nothing.
    expect(t.asked()).toEqual([]);
    expect(t.visit.line.get()).toEqual({ say: 'limited' });
    t.visit.submit();
    await t.run(ANSWERED);
    expect(t.asked()).toEqual(['index 1 part', 'index 2 part']);
    expect(t.visit.line.get()).toBeNull();
  });

  it.each([502, 504])('S14 a %i in its place is no answer: it is Caddy’s', async (status) => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }], limits: { accountsAtOnce: 1 } });
    t.at(1).failures.index = refused(status);
    await t.search('quill');
    // The second one's turn came after: it isn't asked for.
    expect(t.asked()).toEqual(['index 1 quill', 'device 1 quill', 'device 2 quill']);
    expect(t.visit.line.get()).toEqual({ say: 'limited' });
  });

  it('S15 a 404: that index is forgotten, and the opened categories answer', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }] });
    t.at(2).failures.index = refused(404);
    await t.search('quill');
    expect(t.told).toEqual(['follow 1 2', 'gone 2']);
    expect(t.asked()).toEqual(['index 1 quill', 'index 2 quill', 'device 2 quill']);
    // A build is asked for: "for now".
    expect(t.visit.line.get()).toEqual({ say: 'soon-for', count: 1, accountId: id(2) });
    delete t.at(2).failures.index;
    t.built(2);
    await t.run(ANSWERED);
    expect(t.asked()).toEqual(['index 2 quill']);
    // Refused, then gone, then there again while no text is on screen: nothing is limited.
    t.at(2).failures.index = refused(500);
    await t.search('part');
    t.at(2).failures.index = refused(404);
    await t.search('quill');
    t.visit.type('');
    t.built(2);
    expect(t.visit.line.get()).toBeNull();
  });

  it.each([429, 503, 500])(
    'S23 a %i is that account’s, for that text: the next text asks again',
    async (status) => {
      const t = opened({ accounts: [{ n: 1 }, { n: 2 }] });
      t.at(2).failures.index = refused(status);
      await t.search('quill');
      expect(t.asked()).toEqual(['index 1 quill', 'index 2 quill', 'device 2 quill']);
      expect(t.visit.line.get()).toEqual({ say: 'limited-for', count: 1, accountId: id(2) });
      delete t.at(2).failures.index;
      await t.search('part');
      expect(t.asked()).toEqual(['index 1 part', 'index 2 part']);
      expect(t.visit.line.get()).toBeNull();
    },
  );

  it('S23 a refused one whose index then goes is waited for: the line speaks of its build', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }] });
    t.at(2).failures.index = refused(500);
    await t.search('quill');
    expect(t.visit.line.get()).toEqual({ say: 'limited-for', count: 1, accountId: id(2) });
    // No search says so: the question about its build does.
    t.lost(2);
    expect(t.visit.line.get()).toEqual({ say: 'soon-for', count: 1, accountId: id(2) });
  });

  it('S25 a companion that comes while a text is on screen: the text is asked again', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }], indexed: [1], isAvailable: false });
    await t.search('quill');
    expect(t.asked()).toEqual(['device 1 quill', 'device 2 quill']);
    expect(t.visit.line.get()).toEqual({ say: 'limited' });
    t.available.set(true);
    await t.run(ANSWERED);
    // Whoever has an index: the opened categories of the other one are the same as before.
    expect(t.asked()).toEqual(['index 1 quill']);
    expect(t.visit.line.get()).toMatchObject({ say: 'soon-for', accountId: id(2) });
  });
});

describe('what a household doesn’t want to see', () => {
  it('S16 leaves out what each account’s own library hides, and checks the answers again', async () => {
    const t = setupSearch({ accounts: [{ n: 1 }, { n: 2 }] });
    for (const n of [1, 2]) {
      t.at(n).categories = [
        categoryOf('movie', '7'),
        categoryOf('movie', '8', 'Films EN', ['en']),
        categoryOf('movie', '9', 'Films XXX'),
      ];
      t.at(n).titles = [
        title('movie', '1', 'Quill'),
        title('movie', '2', 'Quill in English', { categoryIds: ['8'] }),
        title('movie', '3', 'Quill for adults', { categoryIds: ['9'] }),
        // The provider has moved it there since the list was read.
        title('movie', '4', 'Quill flagged', { categoryIds: ['99'], adult: true }),
        title('movie', '5', 'Quill moved', { categoryIds: ['98'] }),
      ];
    }
    await t.choices(2).setSelection({ fr: true, ar: true, en: false, sub: false });
    const visit = t.service.open();
    await t.run(100);
    // A category in English that only the index knows.
    for (const n of [1, 2]) t.at(n).categories.push(categoryOf('movie', '98', 'New EN', ['en']));
    visit.type('quill');
    await t.run(PAUSE + ANSWERED);
    expect(t.questions.map(({ request }) => request)).toEqual([
      {
        q: 'quill',
        kinds: ['live', 'movie', 'series'],
        excludeCategoryIds: { movie: ['9'] },
        includeAdultItems: false,
        limitPerKind: 50,
      },
      expect.objectContaining({ excludeCategoryIds: { movie: ['8', '9'] } }),
    ]);
    const films = (): string[] => shown(visit.view.get().cards.movie);
    expect(films()).toEqual(['Quill 1 2', 'Quill in English 1', 'Quill moved 1']);
    // A tick changed meanwhile: asked again.
    await t.choices(1).setShowAdult(true);
    await t.run(ANSWERED);
    expect(films()).toEqual([
      'Quill 1 2',
      'Quill in English 1',
      'Quill for adults 1',
      'Quill flagged 1',
      'Quill moved 1',
    ]);
    const adult = visit.view.get().cards.movie.map(({ sources }) => sources[0].item.adult === true);
    expect(adult).toEqual([false, false, true, true, false]);
  });

  it('S16 two accounts on one server share its choices, and each is judged by its own list', async () => {
    const t = setupSearch({ accounts: [{ n: 1 }, { n: 2, host: 1 }] });
    for (const n of [1, 2]) {
      t.at(n).categories = [categoryOf('movie', String(7 + n))];
      t.at(n).titles = [
        title('movie', String(n), `Quill ${String(n)}`, { categoryIds: [String(7 + n)] }),
      ];
    }
    t.at(1).ms.index = 50;
    await t.choices(1).setSelection({ fr: true, ar: true, en: false, sub: false });
    const visit = t.service.open();
    await t.run(100);
    // Their indexes say English, and their lists don't: the wall of films shows both.
    for (const n of [1, 2]) {
      t.at(n).categories = [categoryOf('movie', String(7 + n), 'Films', ['en'])];
    }
    visit.type('quill');
    await t.run(PAUSE + ANSWERED);
    expect(shown(visit.view.get().cards.movie)).toEqual(['Quill 1 1', 'Quill 2 2']);
  });

  it('S17 a kind whose category list couldn’t be read isn’t asked for', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }] });
    t.at(1).failures.series = fail('PROVIDER_DOWN', 'load-categories');
    await t.search('quill');
    expect(t.questions.map(({ request }) => request.kinds.join(' '))).toEqual([
      'live movie',
      'live movie series',
    ]);
    // The provider is back. The Search key reads the list again at once; a text, after 30 s.
    delete t.at(1).failures.series;
    t.read.length = 0;
    await t.search('part');
    expect(t.read).toEqual([]);
    t.visit.submit();
    await t.run(ANSWERED);
    expect(t.read).toEqual(['live 1', 'movie 1', 'series 1']);
    expect(t.questions[t.questions.length - 2]?.request.kinds).toEqual(['live', 'movie', 'series']);
  });
});

describe('what goes wrong', () => {
  it('S18 one account that fails leaves the others’ cards; `error` only when all of them do', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }], indexed: [2] });
    t.at(1).failures.device = fail('STORAGE_LOST', 'search');
    await t.search('quill');
    expect(t.films()).toEqual(['Quill 2', 'Quill part 2 2']);
    expect(t.visit.view.get()).not.toHaveProperty('error');
    t.at(2).failures.index = refused();
    t.at(2).failures.device = fail('PROVIDER_DOWN', 'search');
    await t.search('part');
    expect(t.visit.view.get()).toMatchObject({
      query: 'quill',
      busy: false,
      error: { code: 'STORAGE_LOST', op: 'search' },
    });
    // The cards before it stay.
    expect(t.films()).toEqual(['Quill 2', 'Quill part 2 2']);
    delete t.at(1).failures.device;
    t.visit.submit();
    await t.run(ANSWERED);
    expect(t.films()).toEqual(['Quill part 1 1']);
    expect(t.visit.view.get()).not.toHaveProperty('error');
    // All of them again, for the text whose cards are there.
    t.at(1).failures.device = fail('PROVIDER_DOWN', 'search');
    t.visit.submit();
    await t.run(ANSWERED);
    expect(t.visit.view.get()).toMatchObject({ query: 'part', error: { code: 'PROVIDER_DOWN' } });
    expect(t.films()).toEqual(['Quill part 1 1']);
  });

  it('S18 an account whose lists can’t be read has nothing to say, and is read again later', async () => {
    const t = opened({ accounts: [{ n: 1 }] });
    t.at(1).failures.lists = fail('PROVIDER_DOWN', 'load-categories');
    await t.search('quill');
    expect(t.asked()).toEqual([]);
    expect(t.visit.view.get()).toMatchObject({
      error: { code: 'PROVIDER_DOWN', op: 'load-categories' },
    });
    delete t.at(1).failures.lists;
    await t.run(30 * SECOND);
    await t.search('part');
    expect(t.films()).toEqual(['Quill part 1 1']);
  });

  it('S22 logs counts, codes and times: no text typed, no title', async () => {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }, { n: 3 }], indexed: [1, 2] });
    t.at(2).failures.index = refused(500);
    t.at(3).failures.device = fail('PROVIDER_DOWN', 'search');
    await t.search('quill');
    await t.search('part');
    expect(t.log.lines.map(({ message, fields }) => [message, fields])).toEqual([
      ['search: no answer from an index', { code: 'COMPANION_UNAVAILABLE', status: 500 }],
      ['search: an account was left out', { code: 'PROVIDER_DOWN' }],
      [
        'search: answered',
        { ms: expect.any(Number) as number, accounts: 3, failed: 1, live: 0, movie: 3, series: 0 },
      ],
      [
        'search: answered',
        { ms: expect.any(Number) as number, accounts: 3, failed: 1, live: 0, movie: 2, series: 0 },
      ],
    ]);
    expect(logged(t.log)).not.toMatch(/quill|part|example|0000/i);
  });
});

describe('the line and the visit', () => {
  it('S19 `line` follows the builds, the view, the accounts, and whether the companion answers each of them', async () => {
    const t = opened({ indexed: [] });
    const { line } = t.visit;
    expect(line.get()).toEqual({ say: 'soon', wait: 'minutes' });
    const since = t.time.clock.now();
    const running = { at: 'running', indexId: 'x', step: 'movie', since, askAt: since } as never;
    // One account chosen: its build is the only one the line speaks of.
    t.isAll.set(false);
    expect(line.get()).toEqual({ say: 'soon', wait: 'a-minute' });
    t.setPhase(1, running);
    expect(line.get()).toEqual({ say: 'soon', wait: 'a-minute' });
    // Time alone makes the promise untrue.
    await t.run(125 * SECOND);
    expect(line.get()).toEqual({ say: 'late', step: 'movie' });
    t.setPhase(1, { at: 'gave-up', error: 'AUTH_REFUSED' });
    expect(line.get()).toEqual({ say: 'limited' });
    t.isAll.set(true);
    t.built(1);
    expect(line.get()).toEqual({ say: 'soon-for', count: 2 });
    t.status(3, EXPIRED);
    expect(line.get()).toEqual({ say: 'soon-for', count: 1, accountId: id(2) });
    t.built(2);
    expect(line.get()).toBeNull();
    t.at(2).failures.index = refused(500);
    await t.search('quill');
    expect(line.get()).toEqual({ say: 'limited-for', count: 1, accountId: id(2) });
    // With the companion away, an account without an index is limited too, for 30 s.
    t.status(3, { state: 'active', checkedAt: 0 });
    t.at(1).failures.index = refused();
    await t.search('part');
    expect(line.get()).toEqual({ say: 'limited' });
    await t.run(30 * SECOND);
    expect(line.get()).toEqual({ say: 'soon', wait: 'a-minute' });
  });

  it('S19 a build that a film stopped rests first: `line` says it from the start', async () => {
    const t = opened({ accounts: [{ n: 1 }], indexed: [] });
    const { line } = t.visit;
    expect(line.get()).toEqual({ say: 'soon', wait: 'a-minute' });
    // The companion wasn't asked yet: only the plan knows of the rest.
    t.plan.update((plan) => afterStopped(plan, id(1), t.time.clock.now(), SEARCH_LIMITS));
    expect(line.get()).toEqual({ say: 'soon', wait: 'minutes' });
    await t.run(SEARCH_LIMITS.stoppedRestMs);
    expect(line.get()).toEqual({ say: 'soon', wait: 'a-minute' });
  });

  it('S20 `close` aborts what runs and leaves the indexes', async () => {
    const t = opened({ indexed: [1, 2] });
    for (const n of [1, 2, 3]) t.at(n).ms.index = t.at(n).ms.device = SECOND;
    t.visit.type('quill');
    await t.run(PAUSE + 100);
    const view = t.visit.view.get();
    t.visit.close();
    expect(t.told).toEqual(['follow 1 2 3', 'leave']);
    await t.run(ANSWERED);
    const asked = t.questions.filter(({ what }) => what.endsWith('quill'));
    expect(asked.map(({ isAborted }) => isAborted)).toEqual([true, true, true]);
    t.visit.type('part');
    t.visit.submit();
    t.session.answer(2, EXPIRED);
    t.built(3);
    await t.run(10 * SECOND);
    expect(t.visit.view.get()).toBe(view);
    expect(t.questions.some(({ what }) => what.endsWith('part'))).toBe(false);
    expect(t.told).toEqual(['follow 1 2 3', 'leave']);
    expect(t.time.pending()).toBe(0);
    t.visit.close();
    // One visit at a time.
    t.service.open();
    t.service.open();
    t.service.dispose();
    expect(t.told.slice(2)).toEqual(['follow 1 3', 'leave', 'follow 1 3', 'leave']);
  });

  it('S20 closed before anything is asked: what was made ready stops, and no timer is left', async () => {
    const t = opened({ indexed: [] });
    for (const n of [1, 2, 3]) t.at(n).ms.device = 5 * SECOND;
    expect(t.visit.line.get()).toMatchObject({ say: 'soon' });
    t.visit.type('quill');
    await t.run(100);
    t.visit.close();
    expect(t.questions.map(({ isAborted }) => isAborted)).toEqual([true, true, true]);
    await t.run(10 * SECOND);
    expect(t.asked()).toEqual([]);
    expect(t.time.pending()).toBe(0);
  });

  it('S20 `dispose` leaves no timer, a companion that is away included', async () => {
    const t = opened({ accounts: [{ n: 1 }] });
    t.at(1).failures.index = refused();
    await t.search('quill');
    t.service.dispose();
    expect(t.time.pending()).toBe(0);
  });

  it('S24 `open(again)` starts from the view, with all its cards held from the first moment', async () => {
    const t = opened();
    await t.search('quill');
    const before = t.visit.view.get();
    // Something better was added meanwhile.
    t.at(1).titles.push(title('movie', '9', 'Quill', { addedAt: 5, year: 2_020 }));
    t.asked();
    const visit = t.service.open(before);
    expect(visit.view.get()).toMatchObject({ query: 'quill', cards: before.cards });
    await t.run(ANSWERED);
    expect(t.asked()).toEqual(['index 1 quill', 'index 2 quill', 'index 3 quill']);
    const names = shown(before.cards.movie);
    expect(shown(visit.view.get().cards.movie)).toEqual([...names, 'Quill 1']);
    // Another text is another list.
    visit.type('quil');
    await t.run(PAUSE + ANSWERED);
    expect(shown(visit.view.get().cards.movie)[0]).toBe('Quill 1');
  });

  /** Search closed on `quill` in accounts 1 and 2; `meanwhile`; then Back. */
  async function comeBack(meanwhile: (t: ReturnType<typeof opened>) => unknown) {
    const t = opened({ accounts: [{ n: 1 }, { n: 2 }] });
    for (const n of [1, 2]) {
      const own = String(n);
      t.at(n).categories.push(categoryOf('movie', '9', 'Films XXX'), categoryOf('movie', '8'));
      t.at(n).titles.push(
        title('live', '1', 'Quill TV'),
        title('movie', '3', `Quill three ${own}`, { categoryIds: ['8'] }),
        title('movie', '4', `Quill four ${own}`, { categoryIds: ['9'] }),
      );
    }
    await t.choices(1).setShowAdult(true);
    t.visit.close();
    const visit = t.service.open();
    visit.type('quill');
    await t.run(PAUSE + ANSWERED);
    const before = visit.view.get();
    expect(shown(before.cards.movie)).toEqual([
      ...['Quill 1 2', 'Quill part 1 1', 'Quill three 1 1', 'Quill four 1 1'],
      ...['Quill part 2 2', 'Quill three 2 2'],
    ]);
    expect(shown(before.cards.live)).toEqual(['Quill TV 1 2']);
    visit.close();
    await meanwhile(t);
    const next = t.service.open(before);
    const now = () => {
      const { movie, live } = next.view.get().cards;
      return { movie: shown(movie), live: shown(live) };
    };
    return { ...t, visit: next, now };
  }
  const ALL_OF_1 = ['Quill 1', 'Quill part 1 1', 'Quill three 1 1', 'Quill four 1 1'];

  it.each<[string, (t: ReturnType<typeof opened>) => unknown]>([
    ['has expired', (t) => t.status(2, EXPIRED)],
    ['isn’t in the view chosen', (t) => t.isAll.set(false)],
    [
      'is on another server',
      (t) => {
        const account = t.session.records.get(id(2)) as Account;
        const libraryKey = `${account.libraryKey}-new` as LibraryKey;
        t.session.records.set(id(2), { ...account, libraryKey });
        t.at(2).titles = [];
      },
    ],
  ])('S24 no card, and no copy, of an account that %s', async (_, meanwhile) => {
    const t = await comeBack(meanwhile);
    // At once, and when everybody has answered.
    expect(t.now()).toEqual({ movie: ALL_OF_1, live: ['Quill TV 1'] });
    await t.run(2 * SECOND);
    expect(t.now()).toEqual({ movie: ALL_OF_1, live: ['Quill TV 1'] });
    expect(t.visit.view.get().busy).toBe(false);
  });

  it('S24 a card whose first copy has gone is the next one’s, and keeps its place', async () => {
    const t = await comeBack(async (all) => {
      all.isAll.set(false);
      await all.session.activate(id(2));
    });
    const of2 = ['Quill 2', 'Quill part 2 2', 'Quill three 2 2'];
    expect(t.now()).toEqual({ movie: of2, live: ['Quill TV 2'] });
    const keys = t.visit.view.get().cards.movie.map(({ key }) => key);
    expect(keys[0]).toBe(`${id(2)}|1`);
    await t.run(2 * SECOND);
    expect(t.now().movie).toEqual(of2);
    expect(t.visit.view.get().cards.movie.map(({ key }) => key)).toEqual(keys);
  });

  it('S24 no channel of the others once Live TV doesn’t show them', async () => {
    const t = await comeBack((all) => all.isGrouped.set(false));
    expect(t.now().live).toEqual(['Quill TV 1']);
    await t.run(2 * SECOND);
    expect(t.now().live).toEqual(['Quill TV 1']);
    expect(t.now().movie[0]).toBe('Quill 1 2');
  });

  it('S24 nothing that a choice hides now: adult categories, a category', async () => {
    const t = await comeBack(async (all) => {
      await all.choices(1).setShowAdult(false);
      await all.choices(2).setShown('movie', categoryOf('movie', '8'), false);
    });
    const left = ['Quill 1 2', 'Quill part 1 1', 'Quill three 1 1', 'Quill part 2 2'];
    expect(t.now().movie).toEqual(left);
    await t.run(2 * SECOND);
    expect(t.now().movie).toEqual(left);
  });

  it('S24 judged again by the lists of this visit; what is left keeps its place, and no more', async () => {
    const t = setupSearch();
    t.at(1).categories.push(categoryOf('movie', '8'));
    t.at(1).titles = [title('movie', '1', 'Quill one', { categoryIds: ['8'] })];
    t.at(2).titles = [title('movie', '1', 'Quill two')];
    const first = t.service.open();
    first.type('quill');
    await t.run(PAUSE + ANSWERED);
    // Renamed by the provider since. The second account has a new title, the third a better one.
    t.at(1).categories = [categoryOf('movie', '8', 'Films XXX')];
    t.at(2).titles.push(title('movie', '2', 'The quill'));
    t.at(3).titles = [title('movie', '1', 'Quill')];
    t.at(3).ms.index = 900;
    const { view } = t.service.open(first.view.get());
    const films = (): string[] => shown(view.get().cards.movie);
    expect(films()).toEqual(['Quill one 1', 'Quill two 2']);
    await t.run(500);
    expect(films()).toEqual(['Quill two 2', 'The quill 2']);
    await t.run(500);
    expect(films()).toEqual(['Quill two 2', 'Quill 3', 'The quill 2']);
  });

  it('S24 two accounts on one server: each one’s titles by its own state and its own list', async () => {
    const t = setupSearch({ accounts: [{ n: 1 }, { n: 2, host: 1 }, { n: 3 }] });
    for (const n of [1, 2]) t.at(n).titles = [title('movie', String(n), `Quill ${String(n)}`)];
    const first = t.service.open();
    first.type('quill');
    await t.run(PAUSE + ANSWERED);
    const before = first.view.get();
    expect(shown(before.cards.movie)).toEqual(['Quill 1 1', 'Quill 2 2']);
    t.status(2, EXPIRED);
    expect(shown(t.service.open(before).view.get().cards.movie)).toEqual(['Quill 1 1']);
    t.status(2, { state: 'active', checkedAt: 0 });
    t.at(1).categories = [categoryOf('movie', '7', 'Films XXX')];
    const { view } = t.service.open(before);
    await t.run(ANSWERED);
    expect(shown(view.get().cards.movie)).toEqual(['Quill 2 2']);
  });

  it('S24 judged by them too when the account then can’t answer', async () => {
    const t = await comeBack((all) => {
      // The provider has renamed the category since.
      for (const n of [1, 2]) {
        const { categories } = all.at(n);
        const others = categories.filter(({ kind, id: one }) => kind !== 'movie' || one !== '8');
        all.at(n).categories = [...others, categoryOf('movie', '8', 'Films XXX 2')];
      }
      all.at(2).ms.lists = 600;
      all.at(2).failures.index = refused(500);
      all.at(2).failures.device = fail('PROVIDER_DOWN', 'search');
    });
    expect(t.now().movie).toHaveLength(6);
    await t.run(500);
    // The first account shows adult categories; the second doesn't, and is still reading its lists.
    expect(t.now().movie).toEqual([...ALL_OF_1, 'Quill part 2 2', 'Quill three 2 2']);
    await t.run(2 * SECOND);
    expect(t.now().movie).toEqual([...ALL_OF_1, 'Quill part 2 2']);
    expect(t.visit.view.get().busy).toBe(false);
  });

  it('an account that comes, goes or is replaced meanwhile: the text is asked again, of who is there', async () => {
    const t = opened();
    await t.search('quill');
    t.visit.hold('movie', 4);
    t.asked();
    t.read.length = 0;
    t.session.records.delete(id(1));
    await t.session.activate(id(2));
    await t.run(ANSWERED);
    expect(t.asked()).toEqual(['index 2 quill', 'index 3 quill']);
    expect(t.read).toHaveLength(6);
    // None of its cards stays, held or not.
    expect(t.films()).toEqual(['Quill 2 3', 'Quill part 2 2', 'Quill part 3 3']);
    // A check that says the same changes nothing, and a switch leaves nobody in use for a moment.
    t.session.answer(3, { state: 'active', checkedAt: 1 });
    t.isAll.set(false);
    await t.run(ANSWERED);
    t.told.length = 0;
    const views = t.session.accounts.get();
    t.session.accounts.set(views.map((one) => ({ ...one, isActive: false })));
    await t.session.activate(id(3));
    expect(t.told).toEqual(['follow 3']);
  });
});
