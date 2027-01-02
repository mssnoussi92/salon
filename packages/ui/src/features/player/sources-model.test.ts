// The player's reading of other sources (US-65; ./sources-model.ts): why a copy isn't a sure match,
// whether a run is this screen's, the account a pressed zap plays from, and the sheet's rows with
// keys that stay while results fill in. Placeholders only (AGENTS.md rule 2).
import type { FailedPlay, OtherSourcesState, SourceCandidate } from '@salon/core/app';
import {
  accountIdFromBytes,
  appError,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type ItemSummary,
} from '@salon/core/domain';
import { bannerOf } from '@salon/core/app';
import type { PlayContext } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { copyLabel, isOurs, ownRun, pressAccount, sheetRows } from './sources-model.ts';

const idOf = (byte: number): AccountId => accountIdFromBytes(new Array<number>(16).fill(byte));
const A = idOf(1);
const B = idOf(2);
const C = idOf(3);
const libraryOf = (id: AccountId) =>
  libraryKeyOf(
    sourceKeyOf('xtream', {
      scheme: 'http',
      host: 'provider.example',
      port: 9000 + parseInt(id.slice(-2), 16),
    }),
  );

const FILM: ItemSummary = {
  kind: 'movie',
  id: '7001',
  name: 'The Long Film Title (2019)',
  title: 'The Long Film Title',
  year: 2019,
  categoryIds: ['1'],
};

const own = (id: AccountId, item: ItemSummary = FILM): PlayContext => ({
  accountId: id,
  item,
  itemKey: itemKeyOf(libraryOf(id), item.kind, item.id),
  langHint: ['fr'],
});

function copy(
  id: AccountId,
  level: SourceCandidate['level'],
  item: Partial<ItemSummary> = {},
  langHint: SourceCandidate['langHint'] = ['fr'],
): SourceCandidate {
  const whole = { ...FILM, ...item, id: `${FILM.id}-${id.slice(-1)}` };
  return {
    accountId: id,
    item: whole,
    itemKey: itemKeyOf(libraryOf(id), whole.kind, whole.id),
    level,
    langHint,
  };
}

/** `candidate` with its item's year left out (exactOptionalPropertyTypes: no key, not undefined). */
function yearless(candidate: SourceCandidate): SourceCandidate {
  const item = { ...candidate.item };
  Reflect.deleteProperty(item, 'year');
  return { ...candidate, item };
}

/** A copy from `copyOf` playing for `origin`. */
const copyContext = (candidate: SourceCandidate, origin: PlayContext): PlayContext => ({
  accountId: candidate.accountId,
  item: candidate.item,
  itemKey: candidate.itemKey,
  langHint: candidate.langHint,
  origin: {
    accountId: origin.accountId,
    itemKey: origin.itemKey,
    item: origin.item,
  },
});

const failure = (ctx: PlayContext): FailedPlay => ({
  ctx,
  error: appError('STREAM_FAILED', 'play'),
  external: [],
});

describe('copyLabel: why a copy is not a sure match (05 §4.11.7 "The labels")', () => {
  const origin = own(A);

  it('a sure match has none; another language version says so', () => {
    expect(copyLabel(copy(B, 'exact'), origin)).toBeNull();
    expect(copyLabel(copy(B, 'differs', { name: 'The Long Film Title VOSTFR' }), origin)).toBe(
      'version',
    );
  });

  it('likely: "Year unknown" when one side has no year, else "Language not stated"', () => {
    const noYear = yearless(copy(B, 'likely', { name: 'The Long Film Title' }));
    expect(copyLabel(noYear, origin)).toBe('year');
    const noLanguage = copy(B, 'likely', {}, []);
    expect(copyLabel(noLanguage, origin)).toBe('language');
  });

  it('likely though the two agree, because neither gives the one or the other (ADR-0020 §2.3)', () => {
    const undated = yearless(copy(B, 'likely', { name: 'The Long Film Title' }));
    expect(copyLabel(undated, { ...undated, langHint: ['fr'] })).toBe('year');
    expect(copyLabel(copy(B, 'likely', {}, []), { item: FILM })).toBe('language');
    const [mine, theirs] = ['VOSTFR', '[مترجم]'].map((end) => `${FILM.name} ${end}`);
    const subtitled = { item: { ...FILM, name: mine as string }, langHint: ['fr' as const] };
    expect(copyLabel(copy(B, 'likely', { name: theirs as string }, ['ar']), subtitled)).toBe(
      'language',
    );
    // A second language on one side alone (CORE-21b): nobody knows which one it is in.
    const inTwo = copy(B, 'likely', { name: FILM.name }, ['en', 'fr']);
    expect(copyLabel(inTwo, { item: FILM, langHint: ['fr'] })).toBe('language');
  });

  it('a channel has no year: "May be another channel" when both name one language, else the language (CORE-21c)', () => {
    const channel = { kind: 'live' as const, name: 'AR: Channel 1' };
    const inList = yearless(copy(B, 'likely', channel, ['ar']));
    expect(copyLabel(inList, { item: inList.item })).toBe('channel');
    const unstated = yearless(copy(B, 'likely', { ...channel, name: 'Channel 1' }, []));
    expect(copyLabel(unstated, { item: inList.item })).toBe('language');
    expect(copyLabel(unstated, { item: unstated.item })).toBe('language');
    expect(copyLabel({ ...inList, level: 'differs' }, { item: FILM })).toBe('version');
  });

  it('an episode\'s facts are its series\': "Language not stated"', () => {
    const episode = yearless(copy(B, 'likely', { kind: 'episode', name: 'Episode 1' }));
    expect(copyLabel(episode, { item: episode.item })).toBe('language');
  });
});

describe("ownRun and isOurs: the run of this screen's item", () => {
  const origin = own(A);
  const candidate = copy(B, 'exact');
  const tried = copyContext(candidate, origin);

  it('a copy counts as the item the person chose', () => {
    expect(isOurs(tried, origin.itemKey)).toBe(true);
    expect(isOurs(own(C, { ...FILM, id: '9' }), origin.itemKey)).toBe(false);
  });

  it("the run of the item on screen, its copy's failure included; idle and others' are not", () => {
    const looking: OtherSourcesState = { s: 'looking', failure: failure(origin) };
    expect(ownRun(looking, null, origin)).toBe(looking);
    expect(ownRun(looking, null, tried)).toBe(looking);
    const fromCopy: OtherSourcesState = { s: 'none', failure: failure(tried), tried: [B] };
    expect(ownRun(fromCopy, null, origin)).toBe(fromCopy);
    expect(ownRun({ s: 'idle' }, null, origin)).toBeNull();
    expect(ownRun(looking, null, own(A, { ...FILM, id: '9' }))).toBeNull();
  });

  it('a zap pressed leaves its run behind', () => {
    const offers: OtherSourcesState = {
      s: 'offers',
      failure: failure(origin),
      offers: [candidate],
    };
    expect(ownRun(offers, offers.failure, origin)).toBeNull();
  });
});

describe("pressAccount: the account a zap's target plays from, while it waits", () => {
  const channels = [1, 2, 3].map((n): ItemSummary => ({
    ...FILM,
    kind: 'live',
    id: String(n),
    name: `Channel ${String(n)}`,
  }));
  const entries = channels.map((item, i) => ({
    item,
    itemKey: own(A, item).itemKey,
    ...(i === 2 ? { accountId: C } : {}),
  }));
  const zapList = { listId: 'category:1', entries, index: 0 };
  const base: PlayContext = { ...own(A, channels[0] ?? FILM), zapList };

  it("its entry's account, else the list's; null when it is not in the list", () => {
    const [, second, third] = entries;
    if (second === undefined || third === undefined) throw new Error('no entries');
    expect(pressAccount(bannerOf(second), base)).toBe(A);
    expect(pressAccount(bannerOf(third), base)).toBe(C);
    expect(pressAccount(bannerOf(own(B, channels[1] ?? FILM)), base)).toBeNull();
  });

  it("from a copy playing, the list is its origin's account's", () => {
    const second = entries[1];
    if (second === undefined) throw new Error('no entry');
    const fromCopy: PlayContext = {
      ...copyContext(copy(B, 'exact'), base),
      zapList,
    };
    expect(pressAccount(bannerOf(second), fromCopy)).toBe(A);
  });
});

describe('sheetRows: the sheet top to bottom (05 §4.11.7)', () => {
  const origin = own(A);
  const likely = yearless(copy(B, 'likely', { name: 'The Long Film Title' }));
  const exact = { ...copy(B, 'exact'), itemKey: itemKeyOf(libraryOf(B), 'movie', 'hd') };

  it('the first source, then each account with its copies or its word; the one playing marked', () => {
    const rows = sheetRows({ origin, playing: { accountId: B, itemKey: exact.itemKey } }, [
      { accountId: B, copies: [exact, likely], word: null, busy: true },
      { accountId: C, copies: [], word: 'not-found', busy: false },
    ]);
    expect(rows.map((row) => row.key)).toEqual([
      'origin',
      'account-0',
      'copy-0-0',
      'copy-0-1',
      'account-1',
    ]);
    expect(rows[0]).toEqual({ kind: 'origin', key: 'origin', accountId: A, playing: false });
    expect(rows[1]).toMatchObject({ kind: 'account', accountId: B, busy: true, word: null });
    expect(rows[2]).toMatchObject({ kind: 'copy', playing: true, label: null });
    expect(rows[3]).toMatchObject({ kind: 'copy', playing: false, label: 'year' });
    expect(rows[4]).toMatchObject({ kind: 'account', accountId: C, word: 'not-found' });
  });

  it('the first source playing reads Playing; keys stay as results come', () => {
    const looking = sheetRows({ origin, playing: { accountId: A, itemKey: origin.itemKey } }, [
      { accountId: B, copies: [], word: 'looking', busy: false },
      { accountId: C, copies: [], word: 'looking', busy: false },
    ]);
    expect(looking[0]).toMatchObject({ kind: 'origin', playing: true });
    const found = sheetRows({ origin, playing: null }, [
      { accountId: B, copies: [], word: 'looking', busy: false },
      { accountId: C, copies: [copy(C, 'exact')], word: null, busy: false },
    ]);
    expect(found.map((row) => row.key)).toEqual(['origin', 'account-0', 'account-1', 'copy-1-0']);
  });
});
