// The cards met in this session, and when a film is left (CORE-20; DESIGN.md §7, §8, §11), by the
// names cards.spec.test.ts gave them. Placeholders only (AGENTS.md rule 2).
import { beforeEach, describe, expect, it } from 'vitest';
import type { ItemKey } from '../../../domain/index.ts';
import {
  writable,
  type PlaybackRoute,
  type PlaybackState,
  type PlayContext,
} from '../../../ports/index.ts';
import type { AccountItem } from '../types.ts';
import { CARDS_KEPT, createCardMemory, followLeft } from './card-memory.ts';
import { cardOf, copy } from './cards.test-support.ts';

const HD = copy(1, 'Larkhollow (2021)');
const UHD = copy(1, 'Larkhollow 4K (2021)');
const OTHERS = copy(2, 'Larkhollow (2021)');
const CARD = cardOf(HD, UHD, OTHERS);

describe('the cards met', () => {
  it('L13 the cards met are found again by any of their copies, 100 at most', () => {
    const memory = createCardMemory({ byTitle: () => true });
    expect(memory.of(HD.itemKey)).toBeUndefined();
    memory.note(CARD);
    for (const { itemKey } of CARD.sources) expect(memory.of(itemKey)).toBe(CARD);
    expect(memory.of(copy(3, 'Larkhollow (2021)').itemKey)).toBeUndefined();
    const films = Array.from({ length: CARDS_KEPT }, (_, i) =>
      cardOf(copy(1, `Example ${String(i)} (2020)`)),
    );
    for (const film of films.slice(1)) memory.note(film);
    expect(memory.of(HD.itemKey)).toBe(CARD);
    for (const film of films.slice(0, 1)) memory.note(film);
    expect(memory.of(HD.itemKey)).toBeUndefined();
    for (const film of films) expect(memory.of(film.sources[0].itemKey)).toBe(film);
  });

  it('a card noted again is the one found, and the older one of a copy goes', () => {
    const memory = createCardMemory({ byTitle: () => true });
    memory.note(CARD);
    const again = cardOf(OTHERS, copy(3, 'Larkhollow (2021)'));
    memory.note(again);
    expect(memory.of(OTHERS.itemKey)).toBe(again);
    expect(memory.of(HD.itemKey)).toBeUndefined();
  });

  it('the entry that is open answers for a film that no page opened: Next film in the grid', () => {
    let entry = [CARD];
    const memory = createCardMemory({ byTitle: () => true, entry: () => entry });
    expect(memory.of(OTHERS.itemKey)).toBe(CARD);
    const noted = cardOf(OTHERS);
    memory.note(noted);
    expect(memory.of(OTHERS.itemKey)).toBe(noted);
    entry = [];
    expect(memory.of(HD.itemKey)).toBeUndefined();
  });

  it('nothing is kept with one account, and what was noted before it doesn’t come back', () => {
    let byTitle = false;
    const memory = createCardMemory({ byTitle: () => byTitle, entry: () => [CARD] });
    memory.note(cardOf(HD));
    expect(memory.of(HD.itemKey)).toBeUndefined();
    byTitle = true;
    const noted = cardOf(UHD);
    memory.note(noted);
    byTitle = false;
    expect(memory.of(UHD.itemKey)).toBeUndefined();
    byTitle = true;
    expect(memory.of(UHD.itemKey)).toBe(CARD);
  });
});

describe('when a film is left', () => {
  const route: PlaybackRoute = { via: 'direct', engine: 'html5', confidence: 'verified' };
  const playback = writable<PlaybackState>({ s: 'idle' });
  let told: ItemKey[] = [];
  let stop = (): void => undefined;

  const contextOf = ({ accountId, item, itemKey }: AccountItem): PlayContext => ({
    accountId,
    item,
    itemKey,
  });
  const start = (ctx: PlayContext): void => playback.set({ s: 'starting', ctx, route, since: 0 });
  const plays = (ctx: PlayContext, paused = false): void =>
    playback.set({ s: 'playing', ctx, route, paused, muted: false });
  const follow = (): void => {
    const memory = createCardMemory({ byTitle: () => true });
    memory.note(CARD);
    const library = {
      left(itemKey: ItemKey) {
        told.push(itemKey);
        return Promise.resolve();
      },
    };
    stop();
    stop = followLeft({ playback, memory, library });
  };

  beforeEach(() => {
    told = [];
    playback.set({ s: 'idle' });
    follow();
  });

  it('is told once, when nothing plays any more: not at a pause, a recovery or the release', () => {
    const ctx = contextOf(HD);
    start(ctx);
    plays(ctx);
    plays(ctx, true);
    playback.set({ s: 'recovering', ctx, attempt: 1 });
    plays(ctx);
    playback.set({ s: 'releasing', reason: 'back' });
    expect(told).toEqual([]);
    playback.set({ s: 'idle' });
    expect(told).toEqual([HD.itemKey]);
    playback.set({ s: 'idle' });
    expect(told).toHaveLength(1);
  });

  it('another film’s first picture leaves it, not its start', () => {
    plays(contextOf(HD));
    const next = copy(2, 'Harrowmere (2019)');
    start(contextOf(next));
    expect(told).toEqual([]);
    plays(contextOf(next));
    expect(told).toEqual([HD.itemKey]);
    playback.set({ s: 'idle' });
    expect(told).toEqual([HD.itemKey, next.itemKey]);
  });

  it('L29 another copy of its card doesn’t: the one that played last is told', () => {
    plays(contextOf(HD));
    plays(contextOf(OTHERS));
    // Chosen, and it never showed a picture: the one before is the one that played.
    start(contextOf(UHD));
    playback.set({ s: 'idle' });
    expect(told).toEqual([OTHERS.itemKey]);
  });

  it('a copy that took a film’s place is told as the film chosen, whose record it writes', () => {
    plays(contextOf(HD));
    const { accountId, itemKey, item } = HD;
    plays({ ...contextOf(copy(3, 'Larkhollow')), origin: { accountId, itemKey, item } });
    playback.set({ s: 'idle' });
    expect(told).toEqual([HD.itemKey]);
  });

  it('a channel is never told, and leaves the film before it', () => {
    const channel: PlayContext = {
      ...contextOf(HD),
      item: { kind: 'live', id: '5', name: 'Example TV', title: 'Example TV', categoryIds: [] },
    };
    plays(contextOf(OTHERS));
    plays(channel);
    playback.set({ s: 'idle' });
    expect(told).toEqual([OTHERS.itemKey]);
  });

  it('one that already played when the parts were made is told too; nothing once stopped', () => {
    plays(contextOf(HD));
    told = [];
    follow();
    playback.set({ s: 'idle' });
    expect(told).toEqual([HD.itemKey]);
    plays(contextOf(HD));
    stop();
    playback.set({ s: 'idle' });
    expect(told).toHaveLength(1);
  });
});
