// The Xtream answers of one account catalogue (QA-02b): what its panel's `player_api.php` sends for
// each action, in the shapes of QA-04's generator (generate-catalogue/xtream-types.ts) and the
// hand-written fixtures. No images (an empty `stream_icon` or `cover`): the browser checks request
// no host but the mock. Short EPG programmes follow the clock, an hour each from the current UTC
// hour, with the same titles for the same work in every account.
// No Node built-ins here (see catalogues.ts).
import type { XtreamAction } from '../src/xtream/constants.ts';
import {
  episodeId,
  type MockAccountCatalogue,
  type MockCategory,
  type MockChannel,
  type MockFilm,
  type MockItemKind,
  type MockShow,
} from './catalogues.ts';

type Params = Readonly<Record<string, string | undefined>>;
type Json = Record<string, unknown>;

/** 2025-12-01 00:00 UTC, as the hand-written fixtures. */
const ADDED = '1764547200';
const PLOT = 'An example plot.';
const HOUR_MS = 3_600_000;
const EPG_LIMIT = 4;
const EPG_TITLES = 6;

const pad2 = (n: number): string => String(n).padStart(2, '0');
const yearText = (year: number | undefined): string => (year === undefined ? '' : String(year));
const dateOf = (year: number | undefined): string => (year === undefined ? '' : `${year}-01-01`);

/** Standard base64 of the UTF-8 bytes, as PHP's `base64_encode` writes EPG text. */
function base64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** `YYYY-MM-DD HH:MM:SS` in UTC (the app reads only the `*_timestamp` fields). */
function clockText(ms: number): string {
  const d = new Date(ms);
  return (
    `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ` +
    `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`
  );
}

/** A small stable number for a text (the EPG titles of a work). */
function seedOf(text: string): number {
  let seed = 0;
  for (let i = 0; i < text.length; i += 1) seed = (seed * 31 + text.charCodeAt(i)) % 9_973;
  return seed;
}

function categoryEntry(category: MockCategory<unknown>): Json {
  return { category_id: String(category.id), category_name: category.name, parent_id: 0 };
}

const epgChannelId = (channel: MockChannel): string =>
  channel.work === undefined ? '' : `example-${channel.work}`;

function channelEntry(channel: MockChannel, category: MockCategory<unknown>, num: number): Json {
  return {
    num,
    name: channel.name,
    stream_type: 'live',
    stream_id: channel.id,
    stream_icon: '',
    epg_channel_id: epgChannelId(channel),
    added: ADDED,
    category_id: String(category.id),
    category_ids: [category.id],
    custom_sid: '',
    tv_archive: 0,
    direct_source: '',
    tv_archive_duration: 0,
    thumbnail: '',
  };
}

function filmEntry(film: MockFilm, category: MockCategory<unknown>, num: number): Json {
  return {
    num,
    name: film.name,
    year: yearText(film.year),
    stream_type: 'movie',
    stream_id: film.id,
    stream_icon: '',
    rating: '',
    rating_5based: 0,
    added: ADDED,
    is_adult: '0',
    category_id: String(category.id),
    category_ids: [category.id],
    container_extension: film.ext,
    custom_sid: '',
    direct_source: '',
    tmdb: '',
  };
}

/** A series' fields as `get_series` and `get_series_info`'s `info` share them. */
function showFields(show: MockShow, category: MockCategory<unknown>): Json {
  return {
    name: show.name,
    year: yearText(show.year),
    cover: '',
    plot: PLOT,
    cast: '',
    director: '',
    genre: '',
    release_date: dateOf(show.year),
    releaseDate: dateOf(show.year),
    last_modified: ADDED,
    rating: '',
    rating_5based: 0,
    backdrop_path: [],
    youtube_trailer: '',
    tmdb: '',
    episode_run_time: '45',
    category_id: String(category.id),
    category_ids: [category.id],
  };
}

function showEntry(show: MockShow, category: MockCategory<unknown>, num: number): Json {
  return { num, ...showFields(show, category), stream_type: 'series', series_id: show.id };
}

function episodeTitle(show: MockShow, season: number, episode: number): string {
  return show.episodeTitle
    .replace('{ss}', pad2(season))
    .replace('{ee}', pad2(episode))
    .replace('{s}', String(season))
    .replace('{e}', String(episode));
}

function seriesInfo(show: MockShow, category: MockCategory<unknown>): Json {
  const seasons: Json[] = [];
  const episodes: Record<string, Json[]> = {};
  show.seasons.forEach((count, index) => {
    const season = index + 1;
    seasons.push({
      id: season,
      season_number: season,
      name: `Season ${season}`,
      episode_count: count,
      overview: '',
      air_date: '',
      cover: '',
      cover_big: '',
      vote_average: 0,
    });
    const list: Json[] = [];
    for (let episode = 1; episode <= count; episode += 1) {
      list.push({
        id: String(episodeId(show.id, season, episode)),
        episode_num: episode,
        title: episodeTitle(show, season, episode),
        container_extension: 'mp4',
        info: {
          release_date: '',
          plot: '',
          duration_secs: 2_700,
          duration: '00:45:00',
          movie_image: '',
          bitrate: 0,
          rating: 0,
          season,
          tmdb_id: '',
        },
        custom_sid: '',
        added: ADDED,
        season,
        direct_source: '',
      });
    }
    episodes[String(season)] = list;
  });
  return { seasons, info: showFields(show, category), episodes };
}

function vodInfo(film: MockFilm, category: MockCategory<unknown>): Json {
  return {
    info: {
      tmdb_id: '',
      name: film.name,
      o_name: film.name,
      cover_big: '',
      movie_image: '',
      release_date: dateOf(film.year),
      releasedate: dateOf(film.year),
      episode_run_time: '90',
      youtube_trailer: '',
      director: '',
      actors: '',
      cast: '',
      description: PLOT,
      plot: PLOT,
      age: '',
      country: '',
      genre: '',
      backdrop_path: [],
      duration_secs: 5_400,
      duration: '01:30:00',
      bitrate: 0,
      rating: '',
    },
    movie_data: {
      stream_id: film.id,
      name: film.name,
      title: film.name,
      year: yearText(film.year),
      added: ADDED,
      category_id: String(category.id),
      category_ids: [category.id],
      container_extension: film.ext,
      custom_sid: '',
      direct_source: '',
    },
  };
}

/** `get_short_epg`: `limit` programmes (4 by default) from the current UTC hour. */
function shortEpg(channel: MockChannel, limit: number, now: number): Json {
  const first = Math.floor(now / HOUR_MS);
  const seed = seedOf(channel.work ?? String(channel.id));
  const listings: Json[] = [];
  for (let i = 0; i < limit; i += 1) {
    const hour = first + i;
    const start = hour * HOUR_MS;
    listings.push({
      id: String(i + 1),
      epg_id: String(channel.id),
      title: base64(`Example Programme ${((hour + seed) % EPG_TITLES) + 1}`),
      lang: '',
      start: clockText(start),
      end: clockText(start + HOUR_MS),
      description: base64('An example programme.'),
      channel_id: epgChannelId(channel),
      start_timestamp: String(start / 1000),
      stop_timestamp: String((start + HOUR_MS) / 1000),
    });
  }
  return { epg_listings: listings };
}

/** Every item of one kind with its category, in panel order. */
function entries<T>(
  categories: readonly MockCategory<T>[],
): { readonly item: T; readonly category: MockCategory<T> }[] {
  return categories.flatMap((category) => category.items.map((item) => ({ item, category })));
}

/** The item lists of one kind: `num` counts across the whole kind, as panels number them. */
function list<T>(
  categories: readonly MockCategory<T>[],
  categoryId: string | undefined,
  entry: (item: T, category: MockCategory<T>, num: number) => Json,
): Json[] {
  return entries(categories)
    .map(({ item, category }, index) => ({ category, json: entry(item, category, index + 1) }))
    .filter(({ category }) => categoryId === undefined || String(category.id) === categoryId)
    .map(({ json }) => json);
}

function find<T extends { readonly id: number }>(
  categories: readonly MockCategory<T>[],
  id: string | undefined,
): { readonly item: T; readonly category: MockCategory<T> } | undefined {
  return entries(categories).find(({ item }) => String(item.id) === id);
}

/** A positive whole number, else the default. */
function limitOf(value: string | undefined): number {
  return value !== undefined && /^[1-9]\d{0,2}$/.test(value) ? Number(value) : EPG_LIMIT;
}

/**
 * The answer of `catalogue`'s panel to an action, as a JSON value; undefined when it has none (an
 * unknown ID): the responder then answers `[]`. An item list without `category_id` is the whole
 * kind (the mock counts it: never from a device, ADR-0004 §5). `now` is the mock's clock.
 */
export function accountAnswer(
  catalogue: MockAccountCatalogue,
  action: XtreamAction,
  params: Params,
  now: number,
): unknown {
  const categoryId = params['category_id'] === '' ? undefined : params['category_id'];
  switch (action) {
    case 'get_live_categories':
      return catalogue.live.map(categoryEntry);
    case 'get_vod_categories':
      return catalogue.vod.map(categoryEntry);
    case 'get_series_categories':
      return catalogue.series.map(categoryEntry);
    case 'get_live_streams':
      return list(catalogue.live, categoryId, channelEntry);
    case 'get_vod_streams':
      return list(catalogue.vod, categoryId, filmEntry);
    case 'get_series':
      return list(catalogue.series, categoryId, showEntry);
    case 'get_vod_info': {
      const found = find(catalogue.vod, params['vod_id']);
      return found === undefined ? undefined : vodInfo(found.item, found.category);
    }
    case 'get_series_info': {
      const found = find(catalogue.series, params['series_id']);
      return found === undefined ? undefined : seriesInfo(found.item, found.category);
    }
    case 'get_short_epg': {
      const found = find(catalogue.live, params['stream_id']);
      return found === undefined ? undefined : shortEpg(found.item, limitOf(params['limit']), now);
    }
  }
}

/**
 * Whether `catalogue` has a stream for `/<kind>/USER/PASS/<id>.<ext>`: a channel, a film, or an
 * episode of one of its series. The mock answers any other ID 404 (UNVERIFIED what real panels do).
 */
export function hasStream(catalogue: MockAccountCatalogue, kind: string, id: string): boolean {
  const known: Readonly<Record<MockItemKind, () => boolean>> = {
    live: () => find(catalogue.live, id) !== undefined,
    movie: () => find(catalogue.vod, id) !== undefined,
    series: () =>
      entries(catalogue.series).some(({ item }) =>
        item.seasons.some((count, index) => {
          for (let episode = 1; episode <= count; episode += 1) {
            if (String(episodeId(item.id, index + 1, episode)) === id) return true;
          }
          return false;
        }),
      ),
  };
  return (known as Readonly<Record<string, (() => boolean) | undefined>>)[kind]?.() ?? false;
}
