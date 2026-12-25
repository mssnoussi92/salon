// The match (CMP-06; US-73 AC1; docs/briefs/CMP-06.md §3): what TMDB says of a title, when it is sure
// that both speak of the same film. That a number exists proves nothing: nearly every small one does.
//
// - With the provider's number: one of the titles that TMDB has for it, in any language, has the same
//   words, and its year is the same when the provider gives one. Else nothing, and the title isn't
//   searched for either: a list that is wrong about one thing may be about the other.
// - Without a number: one single film of the same words and the same year, and the whole answer on one
//   page. A second page may hold another one.
//
// Any doubt is `null`: nothing sure, to be remembered as well (cache.ts). A failure is neither.
//
// The names of the fields and the parameters are those of TMDB's public documentation, read on
// 2026-12-25 (docs/briefs/CMP-06.md §3). A film has a `title`, a series a `name`.
import { foldWords, ratingTenths, type Result, type SmartKind } from '@salon/core/domain';
import { yearByte } from '../search-index/facts.ts';
import type { TmdbClient, TmdbFailure } from './client.ts';
import { genreBitsOf } from './genres.ts';
import { withoutYear, type TmdbQuestion } from './question.ts';

/** Numbers only, each as the index file writes it (search-index/facts.ts). */
export interface TmdbFacts {
  /** A bit each, in the order of `GENRE_IDS`; 0: TMDB has none, or none of ours. */
  readonly genres: number;
  /** Years since 1899; 0: not known. */
  readonly year: number;
  /** Tenths; 0: none to believe (`ratingTenths`). Not yet whether it counts: `countedRating`. */
  readonly rating: number;
  /** How many people voted: the last of `VOTE_STEPS` that they reach, by its place. */
  readonly votes: number;
}

/** Classes, so that the limit below can change without asking TMDB for everything again. */
export const VOTE_STEPS = [0, 1, 10, 25, 50, 100, 250, 500, 1_000, 5_000] as const;

/** A proposal (docs/briefs/CMP-06.md §3). One of `VOTE_STEPS`. */
export const VOTES_THAT_COUNT = 50;

/** The rating, in tenths, when enough people gave it; else 0. */
export const countedRating = ({ rating, votes }: Pick<TmdbFacts, 'rating' | 'votes'>): number =>
  (VOTE_STEPS[votes] ?? 0) >= VOTES_THAT_COUNT ? rating : 0;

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
    // Its twin; `year` looks at every episode's.
    yearAsked: 'first_air_date_year',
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
 * Whether one of these titles, and the year, are the ones asked about. All the words of TMDB's title
 * count: only a list writes a code or a quality mark into one, so there `The Backup Plan` is never
 * `The Plan`.
 */
function isSame(question: TmdbQuestion, entry: Entry, titles: readonly unknown[]): boolean {
  const { kind, words, alsoWords, year } = question;
  const itsYear = yearOf(entry, kind);
  if (year !== undefined && year !== itsYear) return false;
  return titles.some((title) => {
    if (typeof title !== 'string') return false;
    const own = foldWords(title);
    return [own, withoutYear(own, itsYear)]
      .map((one) => one.join(' '))
      .some((one) => one !== '' && (one === words || one === alsoWords));
  });
}

const factsOf = (entry: Entry, kind: SmartKind, genres: readonly unknown[]): TmdbFacts => {
  const votes = numberOf(entry['vote_count']);
  return {
    genres: genreBitsOf(genres),
    year: yearByte(yearOf(entry, kind)),
    rating: ratingTenths(numberOf(entry['vote_average'])),
    votes: VOTE_STEPS.filter((step) => step > 0 && step <= votes).length,
  };
};

type Answer = Result<TmdbFacts | null, TmdbFailure>;
const sure = (value: TmdbFacts | null): Answer => ({ ok: true, value });
const BAD_ANSWER: Answer = { ok: false, error: { code: 'bad-answer' } };

async function byNumber(
  client: Pick<TmdbClient, 'get'>,
  question: TmdbQuestion,
  number: number,
  signal: AbortSignal,
): Promise<Answer> {
  const { kind } = question;
  const { path, title, originalTitle } = NAMES[kind];
  const asked = { append_to_response: 'translations' };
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
  if (!isSame(question, entry, titles)) return sure(null);
  const genres = listOf(entry['genres']).map((genre) => entryOf(genre)['id']);
  return sure(factsOf(entry, kind, genres));
}

/**
 * In one language, or in two when the title's isn't known (question.ts). The second is asked only
 * when the first answer has a film with other words: it may be ours under its French title, or a
 * second film of our title. The one that is sure is alone in both.
 */
async function byTitle(
  client: Pick<TmdbClient, 'get'>,
  question: TmdbQuestion,
  { text, languages }: Extract<TmdbQuestion['by'], { readonly text: string }>,
  signal: AbortSignal,
): Promise<Answer> {
  const { kind, year } = question;
  const { path, title, originalTitle, yearAsked } = NAMES[kind];
  const found = new Map<unknown, Entry>();
  for (const language of languages) {
    const asked = { query: text, [yearAsked]: String(year), language };
    const answer = await client.get(`search/${path}`, asked, signal);
    if (!answer.ok) return answer;
    const { results, total_pages: pages } = entryOf(answer.value);
    if (!Array.isArray(results) || typeof pages !== 'number') return BAD_ANSWER;
    if (pages > 1) return sure(null);
    const entries = results.map(entryOf);
    const same = entries.filter((one) => isSame(question, one, [one[title], one[originalTitle]]));
    for (const one of same) found.set(one['id'] ?? one, one);
    if (same.length === entries.length) break;
  }
  const [only, ...others] = found.values();
  if (only === undefined || others.length > 0) return sure(null);
  return sure(factsOf(only, kind, listOf(only['genre_ids'])));
}

/** What TMDB says of a title; null when nothing is sure. One request, two at most. Never rejects. */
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
