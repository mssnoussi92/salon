// The match (CMP-06, CMP-08; US-73 AC1; docs/briefs/CMP-08.md §3, §3.1): what TMDB says of a title, when
// it is sure that both speak of the same film. That a number exists proves nothing: nearly every small
// one does.
//
// - With the provider's number: one of the titles that TMDB has for it, in any language, has the same
//   words, and its year is the same when the provider gives one, or the one beside it: providers often
//   have the year of another country's release. But a film that has its own year in one of its titles
//   is only that one. Else nothing: the title is then looked for by its name (answer.ts), as if it had
//   no number.
// - Without a number: one single film of the same words and the same year, in an answer of three pages
//   at most, all of them read. A series of that name that began earlier may be ours too, when it has
//   an episode in that year and no other one began in it: lists have the year of a season.
// - By the name alone: one single film of that name, in all of TMDB, however an Arabic one is written.
//   Whether these two can be of the title's lists, answer.ts says.
//
// "The same words" are those of title-words.ts when no title has exactly ours: Arabic names have many
// spellings, and a list writes the season into them.
//
// Any doubt is `null`, or `several`: nothing sure, to be remembered as well (cache.ts). A failure is
// neither.
//
// The names of the fields and the parameters are those of TMDB's public documentation, read on
// 2026-12-25 and 2027-01-01 (docs/briefs/CMP-06.md, CMP-08.md §3). A film has a `title`, a series a
// `name`.
import {
  arabFirst,
  foldWords,
  ratingTenths,
  type Result,
  type SmartKind,
} from '@salon/core/domain';
import { yearByte } from '../search-index/facts.ts';
import type { TmdbClient, TmdbFailure } from './client.ts';
import { genreBitsOf } from './genres.ts';
import { isNameAlone, withoutYear, type TmdbQuestion } from './question.ts';
import { closeKeyOf, hasOneSpelling, isArabic, steadyOf } from './title-words.ts';

/**
 * As TMDB says it, and not what we make of it: a rule or a limit of ours can then change without asking
 * TMDB for everything again, 20 hours long. Numbers and codes only.
 */
export interface TmdbFacts {
  /** A bit each, in the order of `GENRE_IDS`; 0: TMDB has none, or none of ours. */
  readonly genres: number;
  /** Years since 1899; 0: not known. */
  readonly year: number;
  /** The average, in thousandths; 0: none. Not yet whether it counts: `countedRating`. */
  readonly rating: number;
  /** How many people voted; `MOST_VOTES` for more. */
  readonly votes: number;
  /** The original language, two small letters; `xx` is TMDB's "none", '' is not known. */
  readonly language: string;
  /** Two at most, two capital letters each: the Arab ones first (`arabFirst`). */
  readonly countries: readonly string[];
  /** TMDB's own number; 0: not known. */
  readonly tmdbId: number;
  /** IMDb's, without its `tt`; 0: not known. Not asked for when a film was found by its name. */
  readonly imdbId: number;
}

export const MOST_VOTES = 65_535;
const MOST_COUNTRIES = 2;
/** The largest number that the cache has room for. */
const MOST_ID = 2 ** 32 - 1;

/** A proposal (docs/briefs/CMP-06.md §3). */
const VOTES_THAT_COUNT = 50;

/** The rating, in tenths, when enough people gave it and it is to be believed; else 0. */
export const countedRating = ({ rating, votes }: Pick<TmdbFacts, 'rating' | 'votes'>): number =>
  votes >= VOTES_THAT_COUNT ? ratingTenths(rating / 1000) : 0;

const NAMES = {
  movie: {
    path: 'movie',
    title: 'title',
    originalTitle: 'original_title',
    date: 'release_date',
    // Not `year`, which looks at each country's release, and at a disc's: more films, more pages.
    yearAsked: 'primary_release_year',
  },
  series: {
    path: 'tv',
    title: 'name',
    originalTitle: 'original_name',
    date: 'first_air_date',
    // At every episode's: lists have the year of a season.
    yearAsked: 'year',
    // The twin of a film's, for when the other one finds too many.
    firstYear: 'first_air_date_year',
  },
} as const satisfies Record<SmartKind, unknown>;

/** A part of an answer: any field may be missing, or be something else. */
type Entry = Readonly<Record<string, unknown>>;
const entryOf = (value: unknown): Entry => Object(value) as Entry;
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const numberOf = (value: unknown): number => (typeof value === 'number' ? value : 0);

function yearOf(entry: Entry, kind: SmartKind): number | undefined {
  const [, year] = /^(\d{4})-\d\d-\d\d$/.exec(String(entry[NAMES[kind].date])) ?? [];
  return year === undefined ? undefined : Number(year);
}

/**
 * `same`: one of these titles has our words, and its year is ours. `close`: it is ours all the same,
 * when no other one is; an Arabic name in another spelling, or a series that began before our year.
 * All the words of TMDB's title count: only a list writes a code or a quality mark into one, so there
 * `The Backup Plan` is never `The Plan`. `mayBe`: whether its year may be ours, `apart` being how long
 * before ours it is.
 *
 * In another year than ours a year among its words counts too: `Gala Night 2024` is never the one of
 * 2023. And when one of its titles says its own year, those without it say nothing: its French
 * `Gala Night` may be the show of any year. A name alone is of no year, so the same goes for it.
 */
function likenessOf(
  question: TmdbQuestion,
  entry: Entry,
  titles: readonly unknown[],
  mayBe: (apart: number) => boolean,
): 'same' | 'close' | undefined {
  const { kind, words, alsoWords, year } = question;
  const itsYear = yearOf(entry, kind);
  const apart = year === undefined ? 0 : year - (itsYear ?? Infinity);
  if (!mayBe(apart)) return undefined;
  const all = titles.flatMap((title) => (typeof title === 'string' ? [foldWords(title)] : []));
  const dated = all.filter((own) => own.includes(String(itsYear)));
  const inOtherYear = dated.length > 0 ? dated : all;
  const inOurYear = all.flatMap((own) => [own, withoutYear(own, itsYear)]);
  const isOurYear = apart === 0 && !isNameAlone(question);
  const compared = (isOurYear ? inOurYear : inOtherYear).filter((own) => own.length > 0);
  const ours = alsoWords === undefined ? [words] : [words, alsoWords];
  if (compared.some((own) => ours.includes(own.join(' ')))) return apart === 0 ? 'same' : 'close';
  const keys = ours.map((one) => closeKeyOf(one.split(' '), kind));
  return compared.some((own) => keys.includes(closeKeyOf(own, kind))) ? 'close' : undefined;
}

const textThat = (pattern: RegExp, value: unknown): string =>
  typeof value === 'string' && pattern.test(value) ? value : '';
const idOf = (value: number): number =>
  Number.isSafeInteger(value) && value > 0 && value <= MOST_ID ? value : 0;
const within = (value: number, most: number): number =>
  Math.round(Math.min(most, Math.max(0, value)));

/** Of the title itself; of those who made it when there is none. A film's search has neither. */
function countriesOf(entry: Entry): readonly string[] {
  const codesIn = (all: readonly unknown[]): readonly string[] =>
    all.map((one) => textThat(/^[A-Z]{2}$/, one)).filter((one) => one !== '');
  const own = codesIn(listOf(entry['origin_country']));
  const makers = listOf(entry['production_countries']).map((one) => entryOf(one)['iso_3166_1']);
  return arabFirst(own.length > 0 ? own : codesIn(makers)).slice(0, MOST_COUNTRIES);
}

function factsOf(entry: Entry, kind: SmartKind, genres: readonly unknown[]): TmdbFacts {
  const imdb = textThat(
    /^tt\d+$/,
    entry['imdb_id'] ?? entryOf(entry['external_ids'])['imdb_id'],
  ).slice(2);
  return {
    genres: genreBitsOf(genres),
    year: yearByte(yearOf(entry, kind)),
    rating: within(numberOf(entry['vote_average']) * 1000, 10_000),
    votes: within(numberOf(entry['vote_count']), MOST_VOTES),
    language: textThat(/^[a-z]{2}$/, entry['original_language']),
    countries: countriesOf(entry),
    tmdbId: idOf(numberOf(entry['id'])),
    imdbId: idOf(Number(imdb)),
  };
}
/** Of a whole answer about one title. */
const factsIn = (entry: Entry, kind: SmartKind): TmdbFacts =>
  factsOf(
    entry,
    kind,
    listOf(entry['genres']).map((genre) => entryOf(genre)['id']),
  );

/** Null: nothing is sure. `several`: because TMDB has more than one that it may be. */
export type Said = TmdbFacts | 'several' | null;
type Answer = Result<Said, TmdbFailure>;
const sure = (value: Said): Answer => ({ ok: true, value });
const BAD_ANSWER = { ok: false, error: { code: 'bad-answer' } } as const;

async function byNumber(
  client: Pick<TmdbClient, 'get'>,
  question: TmdbQuestion,
  number: number,
  signal: AbortSignal,
): Promise<Answer> {
  const { kind } = question;
  const { path, title, originalTitle } = NAMES[kind];
  // IMDb's number is in a film's answer, and beside a series'.
  const asked = {
    append_to_response: kind === 'movie' ? 'translations' : 'translations,external_ids',
  };
  const answer = await client.get(`${path}/${String(number)}`, asked, signal);
  if (!answer.ok) return answer.error.code === 'not-found' ? sure(null) : answer;
  const entry = entryOf(answer.value);
  if (entry['id'] !== number) return BAD_ANSWER;
  const translations = listOf(entryOf(entry['translations'])['translations']);
  const titles = [
    entry[title],
    entry[originalTitle],
    ...translations.map((one) => entryOf(entryOf(one)['data'])[title]),
  ];
  const likeness = likenessOf(question, entry, titles, (apart) => Math.abs(apart) <= 1);
  return sure(likeness === undefined ? null : factsIn(entry, kind));
}

/** What a film's search leaves open: the region of an Arabic one, and the group of one without a language. */
const lacksCountry = ({ language, countries, tmdbId }: TmdbFacts, kind: SmartKind): boolean =>
  kind === 'movie' && countries.length === 0 && tmdbId > 0 && ['ar', 'xx', ''].includes(language);

/** The film is sure already. Without its answer the whole question is asked again another time. */
async function withCountry(
  client: Pick<TmdbClient, 'get'>,
  facts: TmdbFacts,
  signal: AbortSignal,
): Promise<Answer> {
  const answer = await client.get(`${NAMES.movie.path}/${String(facts.tmdbId)}`, {}, signal);
  if (!answer.ok) return answer.error.code === 'not-found' ? sure(facts) : answer;
  const entry = entryOf(answer.value);
  return entry['id'] === facts.tmdbId ? sure(factsIn(entry, 'movie')) : BAD_ANSWER;
}

/** More are no answer: nobody reads on for one film among sixty. */
const MOST_PAGES = 3;

/** All that TMDB has for these words; `several` for more than we read. */
async function search(
  client: Pick<TmdbClient, 'get'>,
  path: string,
  asked: Readonly<Record<string, string>>,
  signal: AbortSignal,
): Promise<Result<readonly Entry[] | 'several', TmdbFailure>> {
  const found: Entry[] = [];
  let pages = 1;
  for (let page = 1; page <= pages; page += 1) {
    const ofPage = page === 1 ? asked : { ...asked, page: String(page) };
    const answer = await client.get(`search/${path}`, ofPage, signal);
    if (!answer.ok) return answer;
    const { results, total_pages: inAll } = entryOf(answer.value);
    if (!Array.isArray(results) || typeof inAll !== 'number') return BAD_ANSWER;
    if (inAll > MOST_PAGES) return { ok: true, value: 'several' };
    pages = inAll;
    found.push(...results.map(entryOf));
  }
  return { ok: true, value: found };
}

/** With the year, if there is one: what a film's search looks at, and a series' (`NAMES`). */
async function searchIn(
  client: Pick<TmdbClient, 'get'>,
  { kind, year }: TmdbQuestion,
  query: string,
  language: string,
  signal: AbortSignal,
): ReturnType<typeof search> {
  const { path, yearAsked } = NAMES[kind];
  if (year === undefined) return search(client, path, { query, language }, signal);
  const all = { query, [yearAsked]: String(year), language };
  const found = await search(client, path, all, signal);
  if (kind === 'movie' || !found.ok || found.value !== 'several') return found;
  return search(client, path, { query, [NAMES.series.firstYear]: String(year), language }, signal);
}

/**
 * In one language, or in two when the title's isn't known (question.ts). The second is asked only
 * when the first answer has a film with other words: it may be ours under its French title, or a
 * second film of our title. The one that is sure is alone in both.
 *
 * An Arabic name that nothing came for is looked for once more, by the words that have one spelling.
 * A name alone always is: what came may be one of two films whose names are written in two ways, and
 * nothing says that TMDB's search finds both by one of them (UNVERIFIED).
 */
async function byTitle(
  client: Pick<TmdbClient, 'get'>,
  question: TmdbQuestion,
  { text, languages }: Extract<TmdbQuestion['by'], { readonly text: string }>,
  signal: AbortSignal,
): Promise<Answer> {
  const { kind } = question;
  const { title, originalTitle } = NAMES[kind];
  const mayBe = (apart: number): boolean => apart === 0 || (kind === 'series' && apart > 0);
  const same = new Map<unknown, Entry>();
  const close = new Map<unknown, Entry>();
  /** Whether all that came is ours. */
  const sort = (entries: readonly Entry[]): boolean => {
    let others = 0;
    for (const one of entries) {
      const likeness = likenessOf(question, one, [one[title], one[originalTitle]], mayBe);
      if (likeness === undefined) others += 1;
      else (likeness === 'same' ? same : close).set(one['id'] ?? one, one);
    }
    return others === 0;
  };
  for (const language of languages) {
    const found = await searchIn(client, question, text, language, signal);
    if (!found.ok) return found;
    if (found.value === 'several') return sure('several');
    if (sort(found.value)) break;
  }
  const isAlone = isNameAlone(question);
  const isOpen = isAlone || same.size + close.size === 0;
  if (isOpen && isArabic(text) && !hasOneSpelling(text)) {
    const steady = steadyOf(text);
    const found =
      steady === undefined
        ? undefined
        : await searchIn(client, question, steady, languages[0] as string, signal);
    if (found?.ok === false) return found;
    if (found !== undefined && found.value !== 'several') sort(found.value);
    // There may be another one of this name, that nobody has looked at.
    else if (isAlone) return sure('several');
  }
  // A name alone has nothing else to choose by: any two are two.
  const isEither = isAlone || same.size === 0;
  const [only, ...others] = (isEither ? new Map([...same, ...close]) : same).values();
  if (only === undefined) return sure(null);
  if (others.length > 0) return sure('several');
  const facts = factsOf(only, kind, listOf(only['genre_ids']));
  return lacksCountry(facts, kind) ? withCountry(client, facts, signal) : sure(facts);
}

/** What TMDB says of a title. One request most often. Never rejects. */
export function lookUp(
  client: Pick<TmdbClient, 'get'>,
  question: TmdbQuestion,
  signal: AbortSignal,
): Promise<Answer> {
  const { by } = question;
  return 'number' in by
    ? byNumber(client, question, by.number, signal)
    : byTitle(client, question, by, signal);
}
