// Films and series of Salon's entries over the real data runtime behind the in-process RPC, the pool, the
// accounts' turns, each library's choices and Salon's rails (US-72), imported by tests only: by the
// lists (./title-reading.test.ts) and with indexes (./entry-titles.test.ts). Invented names and
// placeholders only (AGENTS.md rule 2).
import { flush } from '../../data/catalogue.test-support.ts';
import {
  createCategoryReader,
  type GenreId,
  type LangTag,
  type Origin,
  type SalonCategoryId,
  type SmartKind,
} from '../../domain/index.ts';
import { writable, type PlaybackState } from '../../ports/index.ts';
import { createSmartSetting } from '../smart/setting.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import {
  setupGrouped,
  type GroupedSetup,
  type TestGrouped,
} from '../sources/grouped-live.test-support.ts';
import type { CategoryGroup, TitleKind } from '../sources/types.ts';
import { createSalonChoices } from './choices.ts';
import { createSalonRails } from './rails.ts';
import { entryOn } from './salon.test-support.ts';
import { createSalonTitles, type SalonTitlesDeps } from './title-reading.ts';
import type {
  IndexEntries,
  SalonEntry,
  SalonRails,
  SalonTitlesState,
  SalonTitlesVisit,
} from './types.ts';

export const ACTION: SalonCategoryId = 'movie/fr/action';

/** A title: its name, and its ID when it isn't by its place. */
export type Title =
  | string
  | {
      readonly id: string;
      readonly name: string;
      readonly adult?: boolean;
      /** What its index says of it, besides its list's name. */
      readonly genre?: GenreId;
      readonly langTags?: readonly LangTag[];
      readonly year?: number;
      /** Days: the newest is the largest. */
      readonly added?: number;
      /** What the film database says, in an index that it has been through (US-74). */
      readonly origin?: Origin;
      readonly score?: number;
      /** Who plays in it: the number of somebody of `IndexedOptions.people`, with the role (US-75). */
      readonly cast?: readonly (readonly [who: number, role?: string])[];
      /** A panel is that of the films and of the series: its index has this one for one of the two alone. */
      readonly only?: SmartKind;
    };
/** An account's lists by name, in order. The list `n` has the ID `n`, its titles `n001`, `n002`… */
export type Panel = Readonly<Record<string, readonly Title[]>>;

/** `count` films that nobody else has, from the number `from`. */
export const films = (from: number, count: number): Title[] =>
  Array.from({ length: count }, (_, at) => ({
    id: String(from + at),
    name: `Example ${String(from + at)} (2021)`,
  }));

/** Account `n`'s: `lists` lists of `count` films each, none of them in another list. */
export const panelOf = (n: number, lists: number, count: number): Panel =>
  Object.fromEntries(
    Array.from({ length: lists }, (_, at) => [
      `FR | ACTION ${String(at + 1)}`,
      films(n * 100_000 + (at + 1) * 1_000, count),
    ]),
  );

let current: { readonly t: TestGrouped; readonly close: () => void } | undefined;

/** After each test: what was set up goes. */
export function closeTitles(): void {
  // AGENTS.md rule 5: one category at a time, never a whole catalogue.
  const whole = current?.t.transport.requests.filter((request) => request.whole) ?? [];
  current?.close();
  current = undefined;
  if (whole.length > 0) throw new Error(`a whole catalogue was listed: ${whole[0]?.call ?? ''}`);
}

export async function setupTitles(
  panels: Readonly<Record<number, Panel>>,
  o: Omit<GroupedSetup, 'answer' | 'limits'> &
    Partial<Pick<SalonTitlesDeps, 'maxCopies'>> & {
      /** What the indexes add to each rail. */
      readonly byIndex?: (
        kind: TitleKind,
        t: TestGrouped,
        rail: Pick<SalonRails, 'categories' | 'placed'>,
      ) => IndexEntries;
    } = {},
) {
  const now: Record<number, Panel> = { ...panels };
  const { maxCopies = 10_000, byIndex, ...rest } = o;
  const t = await setupGrouped({
    accounts: Object.keys(panels).map(Number),
    tagger: createCategoryReader(),
    ...rest,
    answer: (n, action, params) => {
      const panel = Object.entries(now[n] ?? {});
      if (action === 'get_vod_categories' || action === 'get_series_categories') {
        return panel.map(([category_name], at) => ({
          category_id: String(at + 1),
          category_name,
          parent_id: 0,
        }));
      }
      if (action !== 'get_vod_streams' && action !== 'get_series') return [];
      const list = Number(params['category_id']);
      return (panel[list - 1]?.[1] ?? []).map((one, at) => {
        const { id, name, adult } =
          typeof one === 'string' ? { id: String(list * 1_000 + at + 1), name: one } : one;
        const is_adult = adult === true ? '1' : '0';
        return { stream_id: Number(id), series_id: Number(id), name, num: at + 1, is_adult };
      });
    },
  });
  const setting = createSmartSetting({ db: t.library.db, clock: t.clock, log: t.library.log });
  const choices = createSalonChoices(setting);
  const railsOf = (kind: TitleKind) =>
    createSalonRails(kind, {
      ...t.deps,
      choices,
      year: () => 2026,
      ...(byIndex === undefined ? {} : { byIndex: (rail) => byIndex(kind, t, rail) }),
    });
  const rails = { movie: railsOf('movie'), series: railsOf('series') };
  const playback = writable<Pick<PlaybackState, 's'>>({ s: 'idle' });
  const together = writable(true);
  const titles = createSalonTitles({
    ...t.deps,
    rails,
    playback,
    view: { together },
    maxCopies,
    replacedSince: () => false,
  });
  current = {
    t,
    close: () => {
      titles.forget();
      rails.movie.dispose();
      rails.series.dispose();
      t.close();
    },
  };
  /** The entry, as the rail that is opened now has it. */
  async function entry(id: SalonCategoryId = ACTION): Promise<SalonEntry> {
    const visit = rails[id.startsWith('movie') ? 'movie' : 'series'].open(id);
    await passing(t, 1_000);
    const state = visit.state.get();
    visit.close();
    if (state.s !== 'ready') throw new Error(`the rail is ${state.s}`);
    return entryOn(state.rail, id);
  }
  async function lists(id: SalonCategoryId = ACTION): Promise<CategoryGroup> {
    const { lists: found } = await entry(id);
    if (found === null) throw new Error(`${id} has no list`);
    return found;
  }
  return { t, panels: now, playback, together, titles, rails, choices, entry, lists };
}

/** `ms` go by, a little at a time, as the answers come. */
export async function passing(t: TestGrouped, ms: number): Promise<void> {
  await flush();
  for (let left = ms; left > 0; left -= 100) {
    t.clock.advance(Math.min(left, 100));
    await flush();
  }
}

/** Mulberry32: the same numbers for the same seed. */
export function randomOf(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** The lists that were asked for, as `<n>:<list>`, in order. */
export const asked = (t: TestGrouped): string[] =>
  t.transport.requests
    .filter(({ call }) => /^get_(vod_streams|series):/.test(call))
    .map(({ n, call }) => `${String(n)}:${call.split(':')[1] ?? ''}`);

export function readyIn(visit: Pick<SalonTitlesVisit, 'state'>) {
  const state = visit.state.get();
  if (state.s !== 'ready') throw new Error(`the entry is ${state.s}`);
  return state;
}
export const keysOf = (rows: readonly TitleCard[]): string[] => rows.map(({ key }) => key);
export const namesOf = (rows: readonly TitleCard[]): string[] =>
  rows.map(({ sources: [{ item }] }) => item.name);
/** Each card as `<n>:<id> …`, its copies in order. */
export const cardsNow = (t: TestGrouped, visit: Pick<SalonTitlesVisit, 'state'>): string[] =>
  readyIn(visit).rows.map(({ sources }) =>
    sources.map(({ accountId, item }) => `${String(t.number(accountId))}:${item.id}`).join(' '),
  );

/** Every state of an entry, from now. */
export function watch(visit: Pick<SalonTitlesVisit, 'state'>): SalonTitlesState[] {
  const seen = [visit.state.get()];
  visit.state.subscribe((state) => seen.push(state));
  return seen;
}

/** The first drawing whose cards aren't at the head of the next one's, in the same order. */
export function moved(seen: readonly SalonTitlesState[]): string | undefined {
  const drawn = seen.flatMap((state) => (state.s === 'ready' ? [state.rows] : []));
  for (const [at, rows] of drawn.entries()) {
    const next = drawn[at + 1];
    if (next === undefined) continue;
    const is = (cards: readonly TitleCard[]): string =>
      cards.map(({ key, sources: [first] }) => `${key} ${first.itemKey}`).join('\n');
    if (is(next.slice(0, rows.length)) !== is(rows)) return `drawing ${String(at + 1)}`;
  }
  return undefined;
}
