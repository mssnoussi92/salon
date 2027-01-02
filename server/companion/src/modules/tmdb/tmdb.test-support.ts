// A stand-in for TMDB (CMP-06, UI-23), written by hand from the shape in its public documentation: the
// passes' six requests and the pages' four, over films, series and people that don't exist. No answer of
// TMDB's was recorded, and no title, name, number or picture of theirs is here: their terms exclude it
// (docs/briefs/CMP-06.md §7).
//
// What the documentation doesn't say, and this only supposes (UNVERIFIED): a film without a title in
// the language asked has the English one in its place, then the original one. A word of three letters
// finds the words that begin with it, and an Arabic one only as it is written: the worst that may be.
import type { IncomingHttpHeaders, RequestListener } from 'node:http';
import { Agent } from 'node:https';
import { crc32 } from 'node:zlib';
import { foldWords, type GenreId, type Result } from '@salon/core/domain';
import type { Clock } from '@salon/core/ports';
import { certificateFor, startPanel, type Panel } from '../search-index/outbound.test-support.ts';
import type { TmdbClient, TmdbFailure } from './client.ts';

export const TOKEN = 'KEY-PART-1.KEY-PART-2.KEY-PART-3';

/** A clock that stands still until `pass`. */
export function testClock(from = 1_798_000_000_000) {
  let time = 0;
  const timers = new Map<() => void, number>();
  return {
    now: () => from + time,
    monotonic: () => time,
    after(ms: number, fn: () => void) {
      timers.set(fn, time + ms);
      return () => {
        timers.delete(fn);
      };
    },
    pass(ms: number) {
      time += ms;
      for (const [fn, at] of timers) if (at <= time && timers.delete(fn)) fn();
    },
    waiting: () => timers.size,
  };
}

/** A clock that is at once where somebody waits for it to be: hours of a pass take a moment. */
export function jumpingClock(from: number): Clock & { spend(ms: number): void } {
  let time = 0;
  return {
    now: () => from + time,
    monotonic: () => time,
    after(ms, fn) {
      const jump = setImmediate(() => {
        time += ms;
        fn();
      });
      return () => {
        clearImmediate(jump);
      };
    },
    spend(ms) {
      time += ms;
    },
  };
}

/**
 * Their numbers with the English word for each, from the two genre pages of the public documentation
 * (2026-12-25), and where it goes.
 */
export const GENRE_TABLE: readonly (readonly [
  number: number,
  word: string,
  ours: readonly GenreId[],
])[] = [
  [28, 'Action', ['action']],
  [12, 'Adventure', ['action']],
  [16, 'Animation', ['animation']],
  [35, 'Comedy', ['comedy']],
  [80, 'Crime', ['crime']],
  [99, 'Documentary', ['documentary']],
  [18, 'Drama', ['drama']],
  [10751, 'Family', ['family']],
  [14, 'Fantasy', ['fantasy']],
  [36, 'History', ['history']],
  [27, 'Horror', ['horror']],
  [10402, 'Music', ['music']],
  [9648, 'Mystery', ['thriller']],
  [10749, 'Romance', ['romance']],
  [878, 'Science Fiction', ['science-fiction']],
  [10770, 'TV Movie', []],
  [53, 'Thriller', ['thriller']],
  [10752, 'War', ['war']],
  [37, 'Western', ['western']],
  [10759, 'Action & Adventure', ['action']],
  [10762, 'Kids', ['family']],
  [10763, 'News', []],
  [10764, 'Reality', []],
  [10765, 'Sci-Fi & Fantasy', ['fantasy', 'science-fiction']],
  [10766, 'Soap', []],
  [10767, 'Talk', []],
  [10768, 'War & Politics', ['war']],
];

/** An invented film (`movie`) or series (`tv`). */
export interface Invented {
  readonly path?: 'movie' | 'tv';
  readonly id: number;
  readonly original: string;
  /** By language, as `fr-FR`. */
  readonly titles?: Readonly<Record<string, string>>;
  /** `''`: not out yet. */
  readonly date?: string;
  /** Of a series: the years of its later episodes. */
  readonly episodes?: readonly number[];
  readonly genres?: readonly number[];
  readonly average?: number;
  readonly votes?: number;
  /** As `original_language`, `origin_country` and the countries of `production_countries`. */
  readonly language?: string;
  readonly countries?: readonly string[];
  readonly makers?: readonly string[];
  /** IMDb's, `tt` included. */
  readonly imdb?: string;
  /** Who plays in it, in the order of the credits (UI-23): a role, or each with its episodes. */
  readonly cast?: readonly (readonly [
    who: number,
    role?: string | readonly (readonly [role: string, episodes: number])[],
  ])[];
}

/** An invented person, by their number. */
export interface InventedPerson {
  readonly id: number;
  readonly name: string;
  /** The path of their photo, as `/abc123.jpg`. */
  readonly photo?: string;
  readonly adult?: boolean;
}

/**
 * `titles.bin` as the release before wrote it: a film of the year beside is found like any other one,
 * and nothing says by which rule (cache.ts).
 */
export const withFirstRule = (file: Buffer): Buffer =>
  rewritten(file, (record) => {
    if (record.readUInt8(12) === 3) record.writeUInt8(1, 12);
  });

/** As the release before wrote it: nothing says why nothing is sure. */
export const withoutWhy = (file: Buffer): Buffer =>
  rewritten(file, (record) => {
    if (record.readUInt8(12) === 2) record.writeUInt8(0, 13);
  });

function rewritten(file: Buffer, change: (record: Buffer) => void): Buffer {
  const copy = Buffer.from(file);
  for (let at = 16; at < copy.length; at += 32) change(copy.subarray(at, at + 32));
  copy.writeUInt32LE(crc32(copy.subarray(16)), 12);
  return copy;
}

const PER_PAGE = 20;
const NOT_FOUND = { status: 404, body: { success: false, status_code: 34, status_message: '-' } };

export interface MockAnswer {
  readonly status: number;
  readonly body: unknown;
}
const GENRE_LIST: MockAnswer = {
  status: 200,
  body: { genres: GENRE_TABLE.map(([id, name]) => ({ id, name })) },
};

const wordsOf = (text: string): readonly string[] =>
  /[\u0620-\u064A]/.test(text) ? text.split(/[\s:،-]+/) : foldWords(text);

/** What it answers to an address, `/3/…`. */
export function mockTmdb(
  all: readonly Invented[],
  people: readonly InventedPerson[] = [],
): (address: string) => MockAnswer {
  const common = (one: Invented, language: string) => {
    const { path = 'movie', id, original, titles = {}, date = '2021-05-04' } = one;
    const title = titles[language] ?? titles['en-US'] ?? original;
    return {
      id,
      original_language: one.language ?? 'en',
      vote_average: one.average ?? 6.5,
      vote_count: one.votes ?? 120,
      ...(path === 'movie'
        ? { title, original_title: original, release_date: date }
        : { name: title, original_name: original, first_air_date: date }),
    };
  };

  const search = (path: string, params: URLSearchParams): MockAnswer => {
    const words = wordsOf(params.get('query') ?? '');
    const first = params.get(path === 'movie' ? 'primary_release_year' : 'first_air_date_year');
    const any = path === 'tv' ? params.get('year') : null;
    const found = all.filter(
      ({ path: its = 'movie', original, titles = {}, date = '2021-05-04', episodes = [] }) =>
        its === path &&
        (first === null || date.startsWith(first)) &&
        (any === null || date.startsWith(any) || episodes.includes(Number(any))) &&
        [original, ...Object.values(titles)].some((title) => {
          const own = wordsOf(title);
          return words.every((word) =>
            own.some((one) => (word.length < 3 ? one === word : one.startsWith(word))),
          );
        }),
    );
    const language = params.get('language') ?? 'en-US';
    const page = Number(params.get('page') ?? 1);
    return {
      status: 200,
      body: {
        page,
        results: found.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((one) => ({
          ...common(one, language),
          genre_ids: one.genres ?? [18],
          // A series' search has them, and a film's hasn't.
          ...(path === 'tv' ? { origin_country: one.countries ?? [] } : {}),
        })),
        total_pages: Math.ceil(found.length / PER_PAGE),
        total_results: found.length,
      },
    };
  };

  const details = (path: string, id: number, params: URLSearchParams): MockAnswer => {
    const one = all.find((film) => (film.path ?? 'movie') === path && film.id === id);
    if (one === undefined) return NOT_FOUND;
    const translations = Object.entries(one.titles ?? {}).map(([tag, title]) => {
      const [iso_639_1, iso_3166_1] = tag.split('-');
      return { iso_639_1, iso_3166_1, data: { [path === 'movie' ? 'title' : 'name']: title } };
    });
    const beside = params.get('append_to_response')?.split(',') ?? [];
    const imdb_id = one.imdb ?? null;
    return {
      status: 200,
      body: {
        ...common(one, params.get('language') ?? 'en-US'),
        genres: (one.genres ?? [18]).map((genre) => ({ id: genre, name: '-' })),
        origin_country: one.countries ?? [],
        production_countries: (one.makers ?? []).map((iso_3166_1) => ({ iso_3166_1, name: '-' })),
        // A series has it beside its own answer alone.
        ...(path === 'movie' ? { imdb_id } : {}),
        ...(beside.includes('translations') ? { translations: { translations } } : {}),
        ...(beside.includes('external_ids') ? { external_ids: { imdb_id } } : {}),
      },
    };
  };

  const profile = (who: number) => {
    const { id, name, photo, adult } = people.find(({ id }) => id === who) as InventedPerson;
    return { id, name, adult: adult ?? false, profile_path: photo ?? null };
  };

  /** `aggregate`: a series' whole cast, each with all of their roles. */
  const credits = (path: string, id: number, isAggregate: boolean): MockAnswer => {
    const one = all.find((film) => (film.path ?? 'movie') === path && film.id === id);
    if (one === undefined) return NOT_FOUND;
    const cast = (one.cast ?? []).map(([who, role = ''], order) => {
      const roles = typeof role === 'string' ? [[role, 1] as const] : role;
      const said = isAggregate
        ? { roles: roles.map(([character, episode_count]) => ({ character, episode_count })) }
        : { character: roles[0]?.[0] ?? '' };
      return { ...profile(who), ...said, order };
    });
    return { status: 200, body: { id, cast, crew: [] } };
  };

  const person = (id: number): MockAnswer => {
    if (!people.some((one) => one.id === id)) return NOT_FOUND;
    const cast = all
      .filter((one) => one.cast?.some(([who]) => who === id) === true)
      .map(({ path = 'movie', id: film, genres = [18] }) => ({
        ...{ id: film, media_type: path, genre_ids: genres },
      }));
    return { status: 200, body: { ...profile(id), combined_credits: { cast, crew: [] } } };
  };

  return (address) => {
    const { pathname, searchParams } = new URL(address, 'https://tmdb.example');
    if (/^\/3\/genre\/(movie|tv)\/list$/.test(pathname)) return GENRE_LIST;
    const [, of = '', film, what] =
      /^\/3\/(movie|tv)\/(\d+)\/(credits|aggregate_credits)$/.exec(pathname) ?? [];
    if (film !== undefined) return credits(of, Number(film), what === 'aggregate_credits');
    const [, who] = /^\/3\/person\/(\d+)$/.exec(pathname) ?? [];
    if (who !== undefined) return person(Number(who));
    const [, isSearch, path = '', id] =
      /^\/3\/(search\/)?(movie|tv)(?:\/(\d+))?$/.exec(pathname) ?? [];
    if (isSearch !== undefined) return search(path, searchParams);
    return id === undefined ? NOT_FOUND : details(path, Number(id), searchParams);
  };
}

/** A client without a network, for the match alone, and the addresses that were asked. */
export function clientOf(all: readonly Invented[]) {
  const answer = mockTmdb(all);
  const asked: string[] = [];
  const client: Pick<TmdbClient, 'get'> = {
    get(path, params) {
      const address = `/3/${path}?${new URLSearchParams(params).toString()}`;
      asked.push(address);
      const { status, body } = answer(address);
      const result: Result<unknown, TmdbFailure> =
        status === 200 ? { ok: true, value: body } : { ok: false, error: { code: 'not-found' } };
      return Promise.resolve(result);
    },
  };
  return { client, asked };
}

export interface MockServer extends Panel {
  /** The headers of each request, in order. */
  readonly headers: readonly IncomingHttpHeaders[];
  /** Connects to this server in the place of the real one, and checks its certificate. */
  readonly agent: Agent;
  /** The same, for whoever makes an agent of its own. */
  readonly to: { readonly host: string; readonly port: number; readonly ca: string };
}

const HOST = 'api.themoviedb.org';

/** On loopback, over TLS, with a certificate made on the spot for the real name, or for `name`. */
export async function startMockTmdb(answer: RequestListener, name = HOST): Promise<MockServer> {
  const tls = certificateFor(name);
  const headers: IncomingHttpHeaders[] = [];
  const server = await startPanel(
    (req, res) => {
      headers.push(req.headers);
      answer(req, res);
    },
    { tls },
  );
  // What an agent is made with takes the place of what the request says: here the address alone.
  const to = { host: '127.0.0.1', port: server.port, ca: tls.cert };
  const agent = new Agent({ keepAlive: true, maxSockets: 1, ...to });
  return {
    ...server,
    headers,
    agent,
    to,
    close() {
      agent.destroy();
      return server.close();
    },
  };
}
