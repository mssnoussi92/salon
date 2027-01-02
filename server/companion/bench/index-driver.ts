// How the benchmark uses the companion (QA-15; CMP-03a, CMP-03b, US-64, US-72, US-74): over its API, as
// a device does. It has an index built, then searches it, in French, English and Arabic, and asks it for
// the titles of smart categories and of Salon's own, and for the rail of films and series.
import { once } from 'node:events';
import { request } from 'node:http';
import { buffer } from 'node:stream/consumers';
import { setTimeout as pause } from 'node:timers/promises';
import { CATALOGUE_KINDS, foldWords, type CatalogueKind } from '@salon/core/domain';
import type {
  IndexStatus,
  SearchRequest,
  SearchResults,
  Shelves,
  ShelvesRequest,
  TitlesRequest,
} from '@salon/core/ports';
import {
  CastSchema,
  parseWith,
  SearchResultsSchema,
  ShelvesSchema,
  TitlesPageSchema,
} from '@salon/core/schemas';
import { LAN_HOST } from '../src/env.test-support.ts';
import type { Account, Companion } from './processes.ts';

const ASK_EVERY_MS = 200;

let asked = 0;
/** A hundred devices ask in turn: what is measured is the search, and one device has its limit. */
const nextDevice = (): string => `192.0.2.${String(100 + (asked++ % 100))}`;

/** Asks as Caddy passes a device's request on: a `GET`, or a `POST` with this body. */
async function ask({ port }: Companion, path: string, body?: object): Promise<Buffer> {
  const call = request({
    host: '127.0.0.1',
    port,
    path: `/api/v1/${path}`,
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      host: LAN_HOST,
      'x-forwarded-for': nextDevice(),
      'content-type': 'application/json',
    },
  });
  call.end(body === undefined ? undefined : JSON.stringify(body));
  const [answer] = (await once(call, 'response')) as [NodeJS.ReadableStream];
  return buffer(answer);
}

const statusIn = (answer: Buffer): IndexStatus =>
  JSON.parse(answer.toString('utf8')) as IndexStatus;

/** Resolves once the file is there and the build's worker has ended. */
export async function buildIndex(
  companion: Companion,
  account: Account,
): Promise<{ readonly indexId: string; readonly titles: number }> {
  const { baseUrl, username, password } = account;
  const secrets = { username, password };
  const order = { type: 'xtream', config: { baseUrl }, secrets };
  let status = statusIn(await ask(companion, 'index/builds', order));
  while (status.state === 'building') {
    await pause(ASK_EVERY_MS);
    status = statusIn(await ask(companion, `index/${status.indexId}`));
  }
  const { indexId, state, error = 'no error', counts } = status;
  if (state !== 'ready' || counts === undefined) throw new Error(`the build: ${state}, ${error}`);
  return { indexId, titles: counts.live + counts.movie + counts.series };
}

/** How many indexes are in memory now. */
export async function residentsOf(companion: Companion): Promise<number> {
  const health = JSON.parse((await ask(companion, 'health')).toString('utf8')) as {
    readonly counts: { readonly residentIndexes: number };
  };
  return health.counts.residentIndexes;
}

/** An answer, from the question to its last byte. */
export interface Answered {
  readonly ms: number;
  readonly bytes: number;
}
export interface Searched extends Answered {
  readonly results: SearchResults;
}

/** What a household hides: category IDs by kind. */
export type Hidden = SearchRequest['excludeCategoryIds'];

/** One search in all three kinds, from the question to the last byte of the answer. */
export async function searchIndex(
  companion: Companion,
  indexId: string,
  q: string,
  excludeCategoryIds: Hidden,
): Promise<Searched> {
  const body: SearchRequest = {
    q,
    kinds: CATALOGUE_KINDS,
    excludeCategoryIds,
    includeAdultItems: false,
    limitPerKind: 50,
  };
  const from = performance.now();
  const answer = await ask(companion, `index/${indexId}/search`, body);
  const ms = performance.now() - from;
  const results = parseWith(SearchResultsSchema, JSON.parse(answer.toString('utf8')));
  if (!results.ok) throw new Error(`a search: ${answer.toString('utf8', 0, 200)}`);
  return { ms, bytes: answer.byteLength, results: results.value };
}

/** What a page is asked for, but for the page itself and what the household hides. */
export type Asked = Omit<
  TitlesRequest,
  'excludeCategoryIds' | 'includeAdultItems' | 'offset' | 'limit'
>;

/**
 * What the smart categories ask that are there without a setting (core/domain/smart, presets.ts), and
 * no condition at all. A year, not "the last three", so that each run asks the same.
 */
export const FILTERS: readonly Asked[] = [
  { kind: 'movie', where: { ratingMin: 8 } },
  { kind: 'movie', where: { ratingMin: 7, yearFrom: 2023, languages: ['fr'] } },
  { kind: 'movie', where: { languages: ['dub-ar'] } },
  { kind: 'series', where: { ratingMin: 8 } },
  { kind: 'movie', where: {} },
];
export const PAGE = 100;

/** The most that a request names (`MOST_ALSO_IN`, core/schemas). */
const MOST_LISTS = 1_000;
/** These IDs, and invented ones up to the most: an index passes over a category it doesn't have. */
export const filledUp = (ids: readonly string[]): string[] => [
  ...ids,
  ...Array.from({ length: MOST_LISTS - ids.length }, (_, at) => String(9_000_000 + at)),
];

/**
 * What Salon's own categories ask (US-72; ADR-0024 §6), each with the most lists a request can name:
 * a theme that no genre says, a language and a genre, the same with no language said, and a year with
 * the genres under it. `named`: the lists of films that say the entry.
 */
export const entriesOf = (named: readonly string[]): readonly Asked[] => {
  const alsoIn = filledUp(named);
  return [
    { kind: 'movie', where: null, alsoIn },
    { kind: 'movie', where: { languages: ['fr'], genres: ['action', 'war'] }, alsoIn },
    { kind: 'movie', where: { genres: ['action', 'war'] }, unsaid: true, alsoIn },
    { kind: 'movie', where: { yearFrom: 2023, yearTo: 2023 }, alsoIn, countGenres: true },
  ];
};

/** One page of a smart category or of one of Salon's own, and how many titles it has in all. */
export async function askTitles(
  companion: Companion,
  indexId: string,
  asked: Asked,
  offset: number,
  hidden: Hidden,
): Promise<Answered & { readonly total: number }> {
  const body: TitlesRequest = {
    ...asked,
    excludeCategoryIds: hidden[asked.kind] ?? [],
    includeAdultItems: false,
    offset,
    limit: PAGE,
  };
  const from = performance.now();
  const answer = await ask(companion, `index/${indexId}/titles`, body);
  const ms = performance.now() - from;
  const page = parseWith(TitlesPageSchema, JSON.parse(answer.toString('utf8')));
  if (!page.ok) throw new Error(`a page of titles: ${answer.toString('utf8', 0, 200)}`);
  const { items, total } = page.value;
  // An empty page would measure nothing, and a short one something else.
  if (items.length === 0 || items.length !== Math.min(PAGE, total - offset)) {
    throw new Error(`a page of titles: ${String(items.length)} from ${String(offset)}`);
  }
  return { ms, bytes: answer.byteLength, total };
}

/**
 * Somebody who plays in a film of this index (US-75), whose films were asked about once already: what
 * they played in is there. `itemIds`: where to look.
 */
export async function someoneIn(
  companion: Companion,
  indexId: string,
  itemIds: readonly string[],
): Promise<Asked> {
  for (const itemId of itemIds) {
    const answer = await ask(companion, `index/${indexId}/cast`, { kind: 'movie', itemId });
    const cast = parseWith(CastSchema, JSON.parse(answer.toString('utf8')));
    if (!cast.ok) throw new Error(`a cast: ${answer.toString('utf8', 0, 200)}`);
    const [first] = cast.value.people;
    if (first === undefined) continue;
    const theirs = { kind: 'movie', where: { person: first.person }, order: 'year' } as const;
    await askTitles(companion, indexId, theirs, 0, {});
    return theirs;
  }
  throw new Error('a film with an actor: none');
}

/** A rail of films or of series, with its filters (US-74). */
export type AskedRail = Pick<ShelvesRequest, 'kind' | 'where'>;
export const FILM_RAIL: AskedRail = { kind: 'movie', where: {} };
/** The rails that are asked for. */
export const RAILS: readonly AskedRail[] = [
  FILM_RAIL,
  { kind: 'movie', where: { ratingMin: 7, genres: ['action', 'comedy'] } },
  { kind: 'series', where: {} },
];

/** What stands on a rail: how many titles of each origin there are, year by year. */
export async function askShelves(
  companion: Companion,
  indexId: string,
  asked: AskedRail,
  hidden: Hidden,
): Promise<Answered & { readonly rail: Shelves }> {
  const body: ShelvesRequest = {
    ...asked,
    excludeCategoryIds: hidden[asked.kind] ?? [],
    includeAdultItems: false,
  };
  const from = performance.now();
  const answer = await ask(companion, `index/${indexId}/shelves`, body);
  const ms = performance.now() - from;
  const rail = parseWith(ShelvesSchema, JSON.parse(answer.toString('utf8')));
  if (!rail.ok) throw new Error(`a rail: ${answer.toString('utf8', 0, 200)}`);
  return { ms, bytes: answer.byteLength, rail: rail.value };
}

/**
 * The entries of a rail of films that are opened, each from its own numbers: a year of a group, a region,
 * and the Top 500 of an index that the film database has been through.
 */
export function openedOn({ shelves }: Shelves): readonly Asked[] {
  const asked: Asked[] = [];
  const open = (where: Asked['where'], more: Partial<Asked> = {}): void => {
    asked.push({ kind: 'movie', where, ...more });
  };
  const group = shelves.find(({ region, years }) => region === undefined && Object.keys(years)[0]);
  const year = Number(Object.keys(group?.years ?? {})[0]);
  if (group !== undefined) open({ origins: [group.origin], yearFrom: year, yearTo: year });
  const region = shelves.find((one) => one.region !== undefined)?.region;
  if (region !== undefined) open({ origins: ['ar'], regions: [region] });
  if (shelves.some(({ scored = 0 }) => scored > 0)) open({}, { order: 'top' });
  return asked;
}

export const titlesOf = ({ groups }: SearchResults): string[] =>
  (Object.keys(groups) as CatalogueKind[]).flatMap((kind) =>
    (groups[kind] ?? []).map(({ title }) => title),
  );

const ARABIC = /[\u0621-\u064A]/;
/** The generator's Latin titles with accents stand for French, those without for English. */
const LANGUAGES: readonly ((title: string) => boolean)[] = [
  (title) => !ARABIC.test(title) && /[^\u0000-\u007F]/.test(title),
  (title) => /^[\u0000-\u007F]*$/.test(title),
  (title) => ARABIC.test(title) && !/[a-z]/i.test(title),
];
/** As a person types: the start of a word, a word, one with a mistake, more words. */
const FORMS: readonly ((words: readonly string[]) => string)[] = [
  ([a = '']) => a.slice(0, 2),
  ([a = '']) => a,
  (words) => {
    const long = words.find(({ length }) => length >= 5) ?? '';
    return `${long.slice(0, 2)}${long.slice(3)}`;
  },
  ([a = '', b = '']) => `${a.slice(0, 4)} ${b.slice(0, 3)}`,
  (words) => words.slice(0, 4).join(' '),
];

/** `count` queries from titles, a third in each language, in every form. */
export function queriesFrom(titles: readonly string[], count: number): string[] {
  const queries: string[] = [];
  for (let at = 0; queries.length < count; at += 1) {
    const own = titles.filter(LANGUAGES[at % LANGUAGES.length] as (title: string) => boolean);
    // 37 shares no factor with the usual lengths: titles from the whole list.
    const words = foldWords(own[(at * 37) % own.length] ?? '');
    const query = FORMS[Math.floor(at / LANGUAGES.length) % FORMS.length]?.(words).trim() ?? '';
    if (own.length === 0 || at > count * 10) throw new Error('not enough titles to search for');
    if (query !== '') queries.push(query);
  }
  return queries;
}
