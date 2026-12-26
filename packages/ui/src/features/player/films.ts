// The films beside the one on screen (US-70, MOV-14; OD-17; 05 §4.11.8): what Previous film and
// Next film, CH± and the sideways swipe open.
// - The list is the grid the film was opened from, as it stood then: its category, its sort and
//   its filters, handed over with the film (`PlayContext.zapList`, as Live TV's channels are).
// - A film opened from elsewhere (Home, Continue watching, a favourite, a reload) has none: once
//   it plays, its own category is read through the CatalogueService (one category, never more:
//   AGENTS.md rule 5) in the provider's order, without what Movies hides (US-49 AC1; the grid's own
//   filter). A category too big for this device or one that didn't load, or a film Movies hides:
//   no list, and the player is as without this story (AC8).
// - The film on screen may be another copy of the first one, chosen in Sources (CORE-20): it stands in
//   that one's place in the list, and each film is played, and was left, in its own account.
// - A list doesn't start over (AC7): at its ends there is no neighbour, and a press there says so
//   for 2 s (`edge`).
// Framework-free. It asks for no stream and logs nothing; the model plays the film it names.
import {
  contextAt,
  type CatalogueService,
  type ContentLanguageService,
  type LibraryService,
  type listWith,
} from '@salon/core/app';
import { splitItemKey } from '@salon/core/domain';
import {
  derived,
  writable,
  type Clock,
  type PlayContext,
  type ReadableStore,
  type Unsubscribe,
} from '@salon/core/ports';
import type { FilmList } from '../browse/types.ts';
import { visibleItemsOf } from '../browse/visible-items.ts';
import { categoryEntriesOf, zapListIdOf } from '../live/lists.ts';

/** "This is the last film in this category" stays this long (05 §4.11.8). */
export const EDGE_MS = 2_000;

/** The films before and after the one on screen; null at an end, and with no list. */
export interface FilmsBeside {
  readonly previous: PlayContext | null;
  readonly next: PlayContext | null;
}

export type FilmEdge = 'first' | 'last';

/** A film as the end card and the starting seek bar need it: what the library knows of it. */
interface FilmFacts {
  /** Where it was left (US-40): it starts there. Absent: from its start. */
  readonly atSec?: number;
  /** Its length, once it was played on this device's library. */
  readonly durationSec?: number;
}

export interface Films {
  readonly beside: ReadableStore<FilmsBeside>;
  /** A press at an end of the list, for `EDGE_MS`: what the screen says. */
  readonly edge: ReadableStore<FilmEdge | null>;
  /** The list to step through (two films or more), the film on screen at its index; null without one. */
  readonly list: ReadableStore<FilmList | null>;
  /** There is a list to step through (two films or more). */
  listed(): boolean;
  /** The film at `index` of the list, as its neighbours come; null outside it. */
  at(index: number): PlayContext | null;
  /** The neighbour's context, where the household left it; null at an end, which `edge` then says. */
  step(step: 1 | -1): PlayContext | null;
  /** `film` from where the library says it was left (AC4), or from its start. */
  resumed(film: PlayContext): PlayContext;
  factsOf(film: PlayContext): FilmFacts;
  /** The film on screen plays: its own category is read now, once, when no list came with it. */
  read(): void;
  dispose(): void;
}

const ALONE: FilmsBeside = { previous: null, next: null };

/** The list that came with `film`, when the film is really in it. */
function handedList(film: PlayContext): FilmList | null {
  const list = film.zapList;
  return list?.entries[list.index]?.itemKey === film.itemKey ? list : null;
}

export function createFilms(host: {
  readonly clock: Clock;
  /** The film on screen, each step's target included. */
  readonly film: ReadableStore<PlayContext>;
  /** The catalogue of the first film's account; undefined: no list but the one handed over. */
  readonly catalogue: CatalogueService | undefined;
  readonly languages: ContentLanguageService | undefined;
  /** The library of a film's account. Absent before it opened: the film starts at its beginning. */
  readonly libraryOf: (
    film: PlayContext,
  ) => Pick<LibraryService, 'resumeAt' | 'progressOf'> | undefined;
  /** Other sources' `listWith`: a copy chosen there, in its film's list. */
  readonly listWith: typeof listWith | undefined;
}): Films {
  const { clock, film, catalogue, languages, libraryOf, listWith } = host;
  const first = film.get();
  /** The first film's own category, once read: the films stepped to carry their list themselves. */
  const own = writable<FilmList | null>(null);
  const edge = writable<FilmEdge | null>(null);
  const reading = new AbortController();
  let asked = false;
  let edgeTimer: Unsubscribe | undefined;

  /** The film on screen with its list; null with no list to step through. */
  const listed = (): PlayContext | null => {
    const on = film.get();
    let zapList = handedList(on);
    if (zapList === null) {
      zapList = own.get();
      // The first film, or the copy of it that other sources played.
      if (on !== first && zapList !== null && listWith !== undefined) {
        zapList = listWith(zapList, on, first.accountId);
      }
    }
    return zapList === null || zapList.entries.length < 2 ? null : { ...on, zapList };
  };
  const at = (index: number): PlayContext | null => {
    const on = listed();
    return on === null ? null : contextAt(on, index);
  };
  const besideAt = (step: 1 | -1): PlayContext | null => at((listed()?.zapList?.index ?? 0) + step);

  async function readOwn(from: CatalogueService): Promise<void> {
    const { item, itemKey } = first;
    const parts = splitItemKey(itemKey);
    if (parts === null || item.categoryIds.length === 0) return;
    const options = { priority: 'background', signal: reading.signal } as const;
    const all = (await from.categories('movie', options)).data;
    const shown = languages?.visibleCategories('movie', all) ?? all;
    const category = item.categoryIds
      .map((id) => shown.find((one) => one.id === id))
      .find((one) => one !== undefined);
    if (category === undefined || reading.signal.aborted) return;
    const items = (await from.items('movie', category.id, options)).data;
    if (reading.signal.aborted) return;
    const kept = visibleItemsOf(languages, 'movie')(items, category);
    const index = kept.findIndex((each) => each.id === item.id);
    if (index < 0) return;
    own.set({
      listId: zapListIdOf(category.id),
      entries: categoryEntriesOf(parts.libraryKey, category, kept),
      index,
    });
  }

  const factsOf = (item: PlayContext): FilmFacts => {
    const library = libraryOf(item);
    const atSec = library?.resumeAt(item.itemKey);
    const durationSec = library?.progressOf(item.itemKey)?.durationSec;
    return {
      ...(atSec === undefined ? {} : { atSec }),
      ...(durationSec === undefined || durationSec <= 0 ? {} : { durationSec }),
    };
  };

  return {
    beside: derived([film, own], () => {
      const previous = besideAt(-1);
      const next = besideAt(1);
      return previous === null && next === null ? ALONE : { previous, next };
    }),
    edge,
    list: derived([film, own], () => listed()?.zapList ?? null),
    at,
    listed: () => listed() !== null,
    step(step) {
      const target = besideAt(step);
      edgeTimer?.();
      edgeTimer = undefined;
      edge.set(target !== null ? null : step === 1 ? 'last' : 'first');
      if (target === null) edgeTimer = clock.after(EDGE_MS, () => edge.set(null));
      return target;
    },
    resumed(item) {
      const { atSec } = factsOf(item);
      if (atSec !== undefined) return { ...item, startAtSec: atSec };
      const fresh = { ...item };
      delete fresh.startAtSec;
      return fresh;
    },
    factsOf,
    read() {
      if (asked || catalogue === undefined || handedList(film.get()) !== null) return;
      asked = true;
      // Too big for this device, not loaded, stopped: no list, and nothing to say (AC8).
      void readOwn(catalogue).catch(() => undefined);
    },
    dispose() {
      reading.abort();
      edgeTimer?.();
    },
  };
}
