// Search's model (US-37; 05 §4.10): one visit however it opens, what holds the results still under a
// finger and what lets go, the slow bar, what a card opens, and what Back brings back.
import type { ScopeLine, SearchCard } from '@salon/core/app';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppContext, Navigation } from '../../shell/types.ts';
import { manualClock } from '../player/test-support.tsx';
import { createSearchModel, SEARCH_SLOW_MS, type SearchModel } from './search-model.ts';
import { BACKUP, card, cards, fakeDeps, fakeSearch, found, MAIN } from './test-support.tsx';

const open: SearchModel[] = [];
afterEach(() => {
  for (const model of open.splice(0)) model.dispose();
});

const navigation = { navigate: () => undefined } as unknown as Navigation;

function start(restored?: unknown, said: ScopeLine | null = null, across?: unknown) {
  const clock = manualClock();
  const search = fakeSearch(said);
  const deps = fakeDeps();
  const ctx = { clock, navigation, services: { across } } as unknown as AppContext;
  const model = createSearchModel(ctx, deps, search.service);
  open.push(model);
  if (restored !== undefined) model.restore?.(restored);
  clock.advance(0);
  const kinds = () => model.groups.get().map(({ kind }) => kind);
  return { clock, search, deps, model, kinds };
}

describe('the visit', () => {
  it('opens once, with the screen; a text typed at once opens it too', () => {
    const { search } = start();
    expect(search.opened).toEqual([undefined]);
    const clock = manualClock();
    const early = fakeSearch();
    const ctx = { clock, navigation, services: {} } as unknown as AppContext;
    const model = createSearchModel(ctx, fakeDeps(), early.service);
    open.push(model);
    model.type('a');
    clock.advance(0);
    expect(early.opened).toEqual([undefined]);
    expect(early.type).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('hears each text once, 100 characters at most, and the Search key', () => {
    const { model, search } = start();
    model.type('film');
    model.type('film');
    model.type('é'.repeat(140));
    expect(search.type.mock.calls.map(([text]) => text)).toEqual(['film', 'é'.repeat(100)]);
    expect(model.text.get()).toHaveLength(100);
    model.submit();
    expect(search.submit).toHaveBeenCalledOnce();
  });

  it('says nothing to a visit that the screen has left', () => {
    const { model, search } = start();
    model.dispose();
    open.length = 0;
    expect(search.close).toHaveBeenCalledOnce();
    search.view.set(found('film', { movie: cards('movie', 1) }));
    expect(model.groups.get()).toEqual([]);
  });
});

describe('nothing moves under a finger (05 §4.10)', () => {
  it('holds the cards seen, more as they come into view, and lets go in the field', () => {
    const { model, search } = start();
    search.view.set(found('film', { movie: cards('movie', 50) }));
    model.seen('movie', 4);
    expect(search.hold).not.toHaveBeenCalled();
    model.among(true);
    expect(search.hold).toHaveBeenCalledWith('movie', 4);
    model.seen('movie', 9);
    // Back at the start of the rail: what was seen stays held.
    model.seen('movie', 4);
    expect(search.hold).toHaveBeenLastCalledWith('movie', 9);
    model.among(false);
    expect(search.hold).toHaveBeenCalledWith('movie', 0);
  });

  it('puts a group that comes late under the others, and doesn’t grow the rows; the field sorts it all', () => {
    const { model, search, kinds } = start();
    search.view.set(found('a', { live: cards('live', 2), series: cards('series', 3) }));
    model.among(true);
    search.view.set(
      found('a', {
        live: cards('live', 9),
        movie: cards('movie', 5),
        series: cards('series', 3),
      }),
    );
    expect(kinds()).toEqual(['live', 'series', 'movie']);
    expect(model.groups.get()[0]?.rows).toBe(2);
    model.among(false);
    expect(kinds()).toEqual(['live', 'movie', 'series']);
    expect(model.groups.get()[0]?.rows).toBe(6);
  });

  it('another text starts afresh, wherever the person is', () => {
    const { model, search, kinds } = start();
    search.view.set(found('a', { series: cards('series', 3) }));
    model.among(true);
    search.view.set(found('ab', { live: cards('live', 1), series: cards('series', 1) }));
    expect(kinds()).toEqual(['live', 'series']);
  });

  it('keeps the status line’s words, or its room, and has one that comes wait', () => {
    const { model, search } = start();
    const limited = { say: 'limited' } as const;
    search.line.set(limited);
    expect(model.status.get()).toEqual({ line: limited, room: true });
    model.among(true);
    search.line.set(null);
    expect(model.status.get()).toEqual({ line: null, room: true });
    model.among(false);
    expect(model.status.get()).toEqual({ line: null, room: false });
    model.among(true);
    search.line.set(limited);
    expect(model.status.get()).toEqual({ line: null, room: false });
    model.among(false);
    expect(model.status.get()).toEqual({ line: limited, room: true });
  });
});

describe('the thin bar (05 §4.15.1)', () => {
  it('shows after 500 ms of a search, once, and goes with the answer', () => {
    const { model, search, clock } = start();
    search.view.set(found('a', {}, { busy: true }));
    clock.advance(SEARCH_SLOW_MS - 1);
    expect(model.slow.get()).toBe(false);
    // An account's answer in the meantime doesn't start the wait again.
    search.view.set(found('a', { movie: cards('movie', 1) }, { busy: true }));
    clock.advance(1);
    expect(model.slow.get()).toBe(true);
    search.view.set(found('a', { movie: cards('movie', 1) }));
    expect(model.slow.get()).toBe(false);
    search.view.set(found('ab', {}, { busy: true }));
    clock.advance(100);
    search.view.set(found('ab'));
    clock.advance(SEARCH_SLOW_MS);
    expect(model.slow.get()).toBe(false);
  });
});

describe('a card', () => {
  it('by title, opens the copy that the grids open, and is known from then on (US-71 AC5)', () => {
    const film = card('movie', '3', {}, [BACKUP, MAIN]);
    const note = vi.fn();
    const lists = { byTitle: writable(true), copyOf: () => film.sources[1], cardMemory: { note } };
    const { model, deps } = start(undefined, null, { loaded: () => lists });
    model.open('movie', film);
    expect(deps.movies.open.mock.lastCall?.[2]).toBe(MAIN);
    expect(note).toHaveBeenCalledExactlyOnceWith(film);
  });

  it('opens the page of the copy it shows, in its account (AC7)', () => {
    const { model, deps } = start();
    const film = card('movie', '3', {}, [BACKUP, MAIN]);
    const show = card('series', '4');
    model.open('movie', film);
    model.open('series', show);
    expect(deps.movies.open).toHaveBeenCalledExactlyOnceWith(
      navigation,
      film.sources[0].item,
      BACKUP,
    );
    expect(deps.series.open).toHaveBeenCalledExactlyOnceWith(
      navigation,
      show.sources[0].item,
      MAIN,
    );
    expect(deps.player.play).not.toHaveBeenCalled();
  });

  it('plays a channel; CH+ and CH− go through the others found, kept with their sources (US-67b)', () => {
    const { model, search, deps } = start();
    const live: SearchCard[] = [
      card('live', '1'),
      card('live', '2', { langHint: ['fr'] }, [BACKUP, MAIN]),
    ];
    search.view.set(found('a', { live }));
    model.open('live', live[1] as SearchCard);
    const [, played] = deps.player.play.mock.calls[0] ?? [];
    expect(played).toMatchObject({
      accountId: BACKUP,
      item: { id: '2' },
      langHint: ['fr'],
      zapList: { listId: 'search', index: 1 },
    });
    const entries = played?.zapList?.entries;
    expect(entries).toHaveLength(2);
    expect(deps.zap.keep).toHaveBeenCalledExactlyOnceWith(entries, live);
  });
});

describe('Back (05 §5.2)', () => {
  it('brings the text, the results, the filter, the line and the place back, all held until a new text', () => {
    const first = start();
    first.model.type('film');
    const line = { say: 'soon', wait: 'minutes' } as const;
    first.search.line.set(line);
    const view = found('film', { movie: cards('movie', 9), live: cards('live', 2) });
    first.search.view.set(view);
    first.model.choose('movie');
    first.model.place.top = 420;
    // A text nobody has answered yet isn't what is on the page.
    first.model.type('films');
    const saved = first.model.snapshot?.();

    // The line has moved on since: under a finger it keeps its words, then its room.
    const { model, search, kinds } = start(saved, { say: 'late', step: undefined });
    expect(search.opened).toEqual([view]);
    expect(model.text.get()).toBe('film');
    expect(model.part.get()).toBe('movie');
    expect(model.status.get()).toEqual({ line, room: true });
    search.line.set(null);
    expect(model.status.get()).toEqual({ line: null, room: true });
    expect(model.place.top).toBe(420);
    expect(kinds()).toEqual(['live', 'movie']);
    // The account that wasn't there yet answers: its films go after, its group under.
    search.view.set({ ...view, cards: { ...view.cards, series: cards('series', 1) } });
    expect(kinds()).toEqual(['live', 'movie', 'series']);
    model.type('f');
    expect(search.hold).toHaveBeenCalledWith('movie', 0);
  });

  it('an empty search comes back empty, and nobody is among results', () => {
    const { model, search } = start(start().model.snapshot?.());
    expect(model.text.get()).toBe('');
    search.line.set({ say: 'limited' });
    expect(model.status.get().room).toBe(true);
  });
});
