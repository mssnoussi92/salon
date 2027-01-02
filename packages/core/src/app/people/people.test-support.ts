// The actors on the device over the accounts and the indexes of ../salon/indexes.test-support.ts (US-75,
// UI-23), imported by tests only. Every title and every person is invented (ADR-0024 §9: nothing of the
// film database's is given to an agent or written in a test).
import { fail, itemKeyOf, type SmartKind } from '../../domain/index.ts';
import {
  writable,
  type CompanionClient,
  type ServerCapabilities,
  type TitlesPage,
  type TitlesRequest,
} from '../../ports/index.ts';
import { personOf, setupIndexed, type IndexedOptions } from '../salon/indexes.test-support.ts';
import { passing, type Panel, type Title } from '../salon/titles.test-support.ts';
import type { BuildPlan } from '../search/types.ts';
import { TITLES } from '../smart/smart-titles.test-support.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import { createPeople } from './people.ts';
import type { ActorRow, ActorVisit, CopyOfTitle, People, PeopleLimits } from './types.ts';

export const [MARCHELIN, NAMESAKE, SAMIR, STRANGER, GONE] = [1, 2, 3, 4, 5];
export const PEOPLE = {
  [MARCHELIN]: { name: 'Théo Marchelin', hasPhoto: true },
  [NAMESAKE]: { name: 'Théo Marchelin', hasPhoto: false },
  [SAMIR]: { name: 'سمير الورداني', hasPhoto: true },
  [STRANGER]: { name: 'Nobody Here', hasPhoto: false },
};

export const WITH_PEOPLE: ServerCapabilities = {
  ...TITLES,
  features: { ...TITLES.features, salonTitles: true, people: true },
};

/** A film of `year` with somebody: its ID is its name's too. */
export const filmWith = (
  who: number,
  id: number,
  year: number | null,
  more: Omit<Extract<Title, object>, 'id' | 'name'> = {},
): Title => ({
  id: String(id),
  name: `Example ${String(id)}${year === null ? '' : ` (${String(year)})`}`,
  cast: [[who]],
  ...more,
});

export interface PeopleOptions extends Omit<IndexedOptions, 'limits'> {
  readonly limits?: Partial<PeopleLimits>;
}

let current: readonly People[] = [];
/** After each test, before `closeTitles`. */
export function closePeople(): void {
  for (const people of current) people.dispose();
  current = [];
}

/** Every index is there and the film database has been through it, unless the options say otherwise. */
export async function setupPeople(
  panels: Readonly<Record<number, Panel>>,
  { limits, capabilities = WITH_PEOPLE, ...options }: PeopleOptions = {},
) {
  const everyone = Object.keys(panels).map(Number);
  const s = await setupIndexed(panels, {
    ...{ sorted: everyone, people: PEOPLE, capabilities: capabilities ?? WITH_PEOPLE },
    ...options,
  });
  const { t } = s;
  s.said.set(capabilities);
  const plan = writable<BuildPlan>([]);
  /** Whose build was refused or has failed. */
  const refused = new Set<number>();
  /** How often an account's index was looked for: nobody does for ever. */
  const looked = { times: 0 };
  /** What an index answers, changed; or the refusal that it throws. */
  const edit: { page: (page: TitlesPage, request: TitlesRequest) => TitlesPage } = {
    page: (page) => page,
  };
  /** Whose category lists can't be read. */
  const unread = new Set<number>();
  const home = { asks: 0, says: capabilities };
  /** Who was asked about whom: `cast 1 1000`, `person 1`. */
  const asked: string[] = [];
  const people: Pick<CompanionClient['people'], 'cast' | 'person'> = {
    cast(indexId, request, signal) {
      asked.push(`cast ${indexId.slice('index-'.length)} ${request.itemId}`);
      return s.people.cast(indexId, request, signal);
    },
    person(person, signal) {
      asked.push(`person ${String(Number(person))}`);
      return s.people.person(person, signal);
    },
  };
  /** An app that has just started: nothing in this service's memory. */
  const start = (): People => {
    const service = createPeople({
      ...t.deps,
      view: t.view,
      catalogues: {
        of(id) {
          const all = t.catalogues.of(id);
          if (!unread.has(t.number(id))) return all;
          return {
            ...all,
            categories: () => Promise.reject(fail('PROVIDER_UNREACHABLE', 'load-categories')),
          };
        },
      },
      indexes: {
        refOf(id) {
          looked.times += 1;
          return s.indexes.refOf(id);
        },
        plan,
        canBeMade: (id) => !refused.has(t.number(id)),
      },
      capabilities: s.said,
      askCapabilities: async () => {
        home.asks += 1;
        await Promise.resolve();
        s.said.set(home.says);
      },
      index: { titles: async (...asks) => edit.page(await s.index.titles(...asks), asks[1]) },
      people,
      limits: { maxCopies: 10_000, ...limits },
    });
    current = [...current, service];
    return service;
  };
  const service = start();

  /** The copies of a title: account `n`'s with this ID. */
  const copies = (kind: SmartKind, ...of: readonly (readonly [number, string])[]): CopyOfTitle[] =>
    of.map(([n, id]) => ({
      accountId: t.id(n),
      itemKey: itemKeyOf(t.key(n), kind, id),
      item: { id },
    }));
  return {
    ...s,
    plan,
    refused,
    looked,
    edit,
    unread,
    home,
    asked,
    start,
    service,
    copies,
    /** A film's page, open for as long as `ms`. */
    async film(n: number, id: string, ms = 1_000) {
      const visit = service.castOf('movie', copies('movie', [n, id]));
      await passing(t, ms);
      return visit;
    },
    /** An actor's page, open for as long as `ms`. */
    async actor(who: number, ms = 1_000): Promise<ActorVisit> {
      const visit = service.actor(personOf(who));
      await passing(t, ms);
      return visit;
    },
    /** What the indexes were asked about somebody since the last time: `1 movie 0`. */
    askedTitles: (): string[] =>
      s.questions
        .splice(0)
        .map(({ n, request }) => `${String(n)} ${request.kind} ${String(request.offset)}`),
  };
}
export type TestPeople = Awaited<ReturnType<typeof setupPeople>>;

/** The rows of an actor's page; throws while it has none. */
export function rowsOf(visit: Pick<ActorVisit, 'state'>): Readonly<Record<SmartKind, ActorRow>> {
  const { titles } = visit.state.get();
  if (titles.s !== 'ready') throw new Error(`the page is ${JSON.stringify(titles)}`);
  return titles.rows;
}
/** Each card's first name, in order. */
export const filmsIn = (visit: Pick<ActorVisit, 'state'>, kind: SmartKind = 'movie'): string[] =>
  rowsOf(visit)[kind].cards.map(({ sources: [{ item }] }) => item.name);
/** Each card as `<n>:<id> …`, its copies in order. */
export const copiesIn = ({ t }: TestPeople, visit: Pick<ActorVisit, 'state'>): string[] =>
  rowsOf(visit).movie.cards.map(({ sources }) =>
    sources.map(({ accountId, item }) => [t.number(accountId), item.id].join(':')).join(' '),
  );

/** The cards of every drawing from now on, as `<key> <the copy that it shows>`. */
export function watchCards(
  visit: Pick<ActorVisit, 'state'>,
  kind: SmartKind = 'movie',
): (readonly string[])[] {
  const seen: (readonly string[])[] = [];
  const see = (): void => {
    const { titles } = visit.state.get();
    if (titles.s !== 'ready') return;
    const nameOf = ({ key, sources: [{ itemKey }] }: TitleCard): string => `${key} ${itemKey}`;
    seen.push(titles.rows[kind].cards.map(nameOf));
  };
  see();
  visit.state.subscribe(see);
  return seen;
}
/** The first drawing that isn't the head of the next one. */
export const movedAt = (seen: readonly (readonly string[])[]): number =>
  seen.findIndex((cards, at) => {
    const next = seen[at + 1];
    return next !== undefined && next.slice(0, cards.length).join('\n') !== cards.join('\n');
  });
