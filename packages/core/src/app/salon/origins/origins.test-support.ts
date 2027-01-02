// The rail of films and series by language and by year over the invented accounts and indexes of
// ../indexes.test-support.ts (US-74), imported by tests only. Invented names and placeholders only.
import {
  NO_ORIGIN,
  originAmong,
  originOfList,
  type Origin,
  type SmartKind,
} from '../../../domain/index.ts';
import { writable, type ServerCapabilities } from '../../../ports/index.ts';
import { TITLES } from '../../smart/smart-titles.test-support.ts';
import { TITLES_JOIN } from '../../smart/titles-join.ts';
import type { TestGrouped } from '../../sources/grouped-live.test-support.ts';
import { createSalonEntryTitles } from '../entry-titles.ts';
import { setupIndexed, type IndexedOptions } from '../indexes.test-support.ts';
import { passing, type Panel, type Title } from '../titles.test-support.ts';
import type { SalonEntryVisit } from '../types.ts';
import { cardsOf } from './cards-of.ts';
import { createOriginRails, type OriginLimits } from './origin-rails.ts';
import type { OriginEntry, OriginRail, OriginRails, OriginRailVisit } from './types.ts';

export const BY_ORIGIN: ServerCapabilities = {
  ...TITLES,
  features: { ...TITLES.features, salonTitles: true, titleOrigins: true },
};

const EGYPT: Origin = { groups: ['ar'], places: ['egypt'] };
const TUNISIA: Origin = { groups: ['ar'], places: ['tunisia'] };
const made = (...groups: Origin['groups']): Origin => ({ groups, places: [] });
export const MADE = {
  egypt: EGYPT,
  tunisia: TUNISIA,
  ar: made('ar'),
  fr: made('fr'),
  en: made('en'),
  turkish: made('turkish'),
  nobody: NO_ORIGIN,
} as const;

/** A film that the film database knows: its ID is its name's too. */
export const filmOf = (
  id: number,
  year: number | null,
  origin: keyof typeof MADE,
  more: Omit<Extract<Title, object>, 'id' | 'name'> = {},
): Title => ({
  id: String(id),
  name: `Example ${String(id)}${year === null ? '' : ` (${String(year)})`}`,
  origin: MADE[origin],
  ...more,
});

export interface OriginOptions extends IndexedOptions {
  /** This device had the years the last time. Default: no. */
  readonly had?: boolean;
  readonly railLimits?: Partial<OriginLimits>;
}

let current: readonly OriginRails[] = [];
/** After each test, before `closeTitles`. */
export function closeOrigins(): void {
  for (const rails of current) rails.dispose();
  current = [];
}

/** Every index is there and sorted, unless the options say otherwise. */
export async function setupOrigins(
  panels: Readonly<Record<number, Panel>>,
  { had = false, railLimits, ...options }: OriginOptions = {},
) {
  const everyone = Object.keys(panels).map(Number);
  const s = await setupIndexed(panels, { sorted: everyone, capabilities: BY_ORIGIN, ...options });
  const { t } = s;
  const hadYears = writable(had);
  const home = { asks: 0, offers: options.capabilities ?? BY_ORIGIN, answers: true };
  const names = { loads: 0, works: true };
  /** A page that has just started: nothing in this service's memory. */
  const start = (kind: SmartKind = 'movie'): OriginRails => {
    const rails = createOriginRails(kind, {
      ...t.deps,
      rail: s.rails[kind],
      choices: s.choices,
      year: () => 2026,
      indexes: s.indexes,
      capabilities: s.said,
      index: s.index,
      replacedSince: () => false,
      readNames: () => {
        names.loads += 1;
        if (!names.works) return Promise.reject(new Error('not here'));
        return Promise.resolve((name, of, tags) => originAmong([originOfList(name, of)], tags));
      },
      askCapabilities: async () => {
        home.asks += 1;
        await Promise.resolve();
        if (home.answers) s.said.set(home.offers);
      },
      hadYears: { value: hadYears, set: (now) => hadYears.set(now) },
      ...(railLimits === undefined ? {} : { limits: railLimits }),
    });
    current = [...current, rails];
    return rails;
  };
  const rails = { movie: start('movie'), series: start('series') };
  const cards = createSalonEntryTitles({
    join: TITLES_JOIN,
    ...t.deps,
    rails: s.rails,
    playback: s.playback,
    maxCopies: 10_000,
    replacedSince: () => false,
    indexes: s.indexes,
    capabilities: s.said,
    index: s.index,
    origins: rails,
    ...(options.limits === undefined ? {} : { limits: options.limits }),
    ...(options.pages === undefined ? {} : { pages: options.pages }),
  });
  /** An entry of the rail, as the section opens it: its cards, and the number beside them. */
  async function openEntry(id: string, ms = 1_000) {
    const rail = await open(id);
    const entry = railIn(rail).open;
    if (entry.id !== id) throw new Error(`${entry.id} is open`);
    s.questions.length = 0;
    const visit = cards.open(entry.opens);
    await passing(t, ms);
    return { rail, entry, visit, number: () => cardsOf(visit.state.get(), railIn(rail)) };
  }
  /** Opens the section and lets everybody answer. */
  async function open(at?: string, ms = 1_000): Promise<OriginRailVisit> {
    const visit = rails.movie.open(at);
    await passing(t, ms);
    return visit;
  }
  /** Who was asked for shelves since the last time, in order. */
  const askedShelves = (): number[] => s.shelfQuestions.splice(0).map(({ n }) => n);
  return {
    ...s,
    origins: rails,
    cards,
    start,
    open,
    openEntry,
    hadYears,
    home,
    names,
    askedShelves,
  };
}

export function railIn(visit: OriginRailVisit): OriginRail {
  const state = visit.state.get();
  if (state.s !== 'ready') throw new Error(`the rail is ${state.s}`);
  return state.rail;
}
/** Its row, with `!` when nothing is in it. */
const rowIn = ({ id, isEmpty }: OriginEntry): string =>
  `${id.slice(id.lastIndexOf('/') + 1)}${isEmpty === true ? '!' : ''}`;
export const rowsIn = (visit: OriginRailVisit): string[] => railIn(visit).entries.map(rowIn);
/** The open entry without its kind. */
export const openIn = (visit: OriginRailVisit): string => {
  const { id, isEmpty } = railIn(visit).open;
  return `${id.slice(id.indexOf('/from/') + 6)}${isEmpty === true ? '!' : ''}`;
};
export const numbersOf = (t: TestGrouped, ids: OriginRail['byNames']): number[] =>
  ids.map((id) => t.number(id));
/** Every rail from now on. */
export function watchRail(visit: OriginRailVisit): OriginRail[] {
  const seen: OriginRail[] = [];
  const see = (): void => {
    const state = visit.state.get();
    if (state.s === 'ready') seen.push(state.rail);
  };
  see();
  visit.state.subscribe(see);
  return seen;
}
/** The cards as a screen has them: another row's are opened, the same row's are told what has changed. */
export function showCards(
  { cards }: Pick<Awaited<ReturnType<typeof setupOrigins>>, 'cards'>,
  visit: OriginRailVisit,
): () => SalonEntryVisit {
  let last: OriginEntry | undefined;
  let shown: SalonEntryVisit | undefined;
  const show = (): void => {
    if (visit.state.get().s !== 'ready') return;
    const { open } = railIn(visit);
    if (open.id !== last?.id) {
      shown?.close();
      shown = cards.open(open.opens);
    } else if (open.opens !== last.opens) shown?.update(open.opens);
    last = open;
  };
  visit.state.subscribe(show);
  show();
  return () => {
    if (shown === undefined) throw new Error('no cards are open');
    return shown;
  };
}
