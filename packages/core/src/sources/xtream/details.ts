// Film and series details as domain objects (CORE-04c; MOV-02, SER-02, US-27, US-33; 03 §3.4.1,
// §3.4.2; ADR-0004 §3; research §2.3, §2.7): `get_vod_info` (`info`, `movie_data`) and
// `get_series_info` (`seasons`, `info`, `episodes`). Pure: the provider sends the request and logs
// what was skipped. Fields outside the domain model (`direct_source`, `bitrate`, `subtitles`,
// `tmdb_id`, `youtube_trailer`, …) are never read; an image URL holding a credential is dropped.
import {
  cleanTitle,
  type Codecs,
  type Episode,
  type ItemSummary,
  type MovieDetail,
  type OperationId,
  type SeriesDetail,
} from '../../domain/index.ts';
import { accountBlockFailure } from './account.ts';
import { notXtream } from './answer.ts';
import { indexedEntries, readContainer, readItem, readRating } from './lists.ts';
import {
  fieldsOf,
  firstOf,
  readCount,
  readFlag,
  readId,
  readImageUrl,
  readNumber,
  readText,
  readYear,
  type Fields,
} from './values.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * The fields of a detail answer. `[]` (PHP's empty answer, which panels send for an unknown ID)
 * has none, so the detail is empty and the page keeps what the list knew. The account block
 * (`user_info`) is its failure; anything that isn't an object is NOT_XTREAM.
 */
function detailFields(body: unknown, op: OperationId): Fields {
  const fields = fieldsOf(body);
  if (fields === undefined) throw notXtream(op, 'shape');
  if ('user_info' in fields) throw accountBlockFailure(fields, op);
  return fields;
}

/** A video "stream" in one of these is cover art, not the film (docs/09 §2.6). */
const PICTURE_CODECS: ReadonlySet<string> = new Set(['png', 'mjpeg']);
const CODEC = /^[a-z0-9][a-z0-9_.-]{0,31}$/;

/** ffprobe-style stream info: one object, or a list of them. `[]` and anything else: none. */
function streamsOf(value: unknown): readonly Fields[] {
  const list: readonly unknown[] = Array.isArray(value) ? value : [value];
  return list.flatMap((entry) => {
    const fields = Array.isArray(entry) ? undefined : fieldsOf(entry);
    return fields === undefined ? [] : [fields];
  });
}

function codecName(stream: Fields): string | undefined {
  const name = readText(stream['codec_name'])?.toLowerCase();
  return name !== undefined && CODEC.test(name) ? name : undefined;
}

/** Cover art: a picture codec, or ffprobe's `disposition.attached_pic`. */
function isPicture(stream: Fields, name: string): boolean {
  const disposition = fieldsOf(stream['disposition']);
  return PICTURE_CODECS.has(name) || readFlag(disposition?.['attached_pic']) === true;
}

/**
 * `info.video` and `info.audio` (G0-8: some panels fill them, others send `[]`). The video codec
 * is the first video stream that isn't a picture; absent when none is left. Undefined when
 * nothing is known.
 */
export function readCodecs(info: Fields): Codecs | undefined {
  const codecs: Mutable<Codecs> = {};
  for (const stream of streamsOf(info['video'])) {
    const name = codecName(stream);
    if (name !== undefined && !isPicture(stream, name)) {
      codecs.video = name;
      break;
    }
  }
  for (const stream of streamsOf(info['audio'])) {
    const name = codecName(stream);
    if (name === undefined) continue;
    codecs.audio = name;
    const channels = readCount(stream['channels']);
    if (channels !== undefined && channels > 0) codecs.audioChannels = channels;
    break;
  }
  return Object.keys(codecs).length > 0 ? codecs : undefined;
}

const CLOCK_DURATION = /^(\d{1,3}):([0-5]\d):([0-5]\d)$/;

/** `duration_secs` (number or string), else `duration` as `HH:MM:SS`; 0 is "not known". */
export function readDuration(info: Fields): number | undefined {
  const seconds = readNumber(info['duration_secs']);
  if (seconds !== undefined && seconds >= 1) return Math.round(seconds);
  const match = CLOCK_DURATION.exec(readText(info['duration']) ?? '');
  if (match === null) return undefined;
  const [hours, minutes, secs] = [match[1], match[2], match[3]].map(Number);
  const total = (hours ?? 0) * 3_600 + (minutes ?? 0) * 60 + (secs ?? 0);
  return total > 0 ? total : undefined;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * A release date as `YYYY-MM-DD`, from a value that starts with one (`2021-06-01`,
 * `2021-06-01 00:00:00`). `0000-00-00` (PHP's empty date) and impossible dates → undefined.
 */
export function readReleaseDate(value: unknown): string | undefined {
  const match = DAY.exec(readText(value) ?? '');
  if (match === null) return undefined;
  const [year, month, day] = [match[1], match[2], match[3]].map(Number);
  if (year === undefined || month === undefined || day === undefined || year < 1900) {
    return undefined;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? match[0] : undefined;
}

/** The first usable image of `backdrop_path`: a list of URLs, or one. */
function readBackdrop(info: Fields, secrets: readonly string[]): string | undefined {
  const value = info['backdrop_path'];
  const list: readonly unknown[] = Array.isArray(value) ? value : [value];
  return firstOf((url) => readImageUrl(url, secrets), list);
}

/** A missing value printed as text by the panel (PHP or JavaScript writing an empty value). */
const PLACEHOLDER_TEXT = /^(?:null|undefined)$/i;

/**
 * Text a detail page shows (US-27 AC3: "undefined" and "null" are never shown): as `readText`,
 * and `"null"` or `"undefined"`, in any case and after trimming, is no value either.
 */
function readShownText(value: unknown): string | undefined {
  const text = readText(value);
  return text === undefined || PLACEHOLDER_TEXT.test(text) ? undefined : text;
}

const readPlot = (info: Fields): string | undefined =>
  firstOf(readShownText, [info['plot'], info['description']]);

/**
 * The film itself, from `movie_data` (as a list item) completed by `info`: the name, poster, year
 * and rating the list would have shown. The title is cleaned with the year of either (US-29b).
 * Undefined when neither has a name.
 */
function movieSummary(
  id: string,
  data: Fields,
  info: Fields,
  secrets: readonly string[],
): ItemSummary | undefined {
  // Duplicate fields in a fixed order (03 §3.4.2): `o_name`, then `name_o`.
  const name = firstOf(readText, [data['name'], info['name'], info['o_name'], info['name_o']]);
  const year = firstOf(readYear, [
    data['year'],
    data['releaseDate'],
    data['release_date'],
    info['releasedate'],
    info['release_date'],
    info['releaseDate'],
  ]);
  const item = readItem('movie', { ...data, stream_id: id, name, year }, undefined, secrets);
  if (item === undefined) return undefined;
  const summary: Mutable<ItemSummary> = { ...item };
  if (summary.image === undefined) {
    const image = firstOf(
      (url) => readImageUrl(url, secrets),
      [info['movie_image'], info['cover_big']],
    );
    if (image !== undefined) summary.image = image;
  }
  if (summary.rating === undefined) {
    const rating = readRating(info);
    if (rating !== undefined) summary.rating = rating;
  }
  return summary;
}

/**
 * A `get_vod_info` answer for film `id` (already checked to be a provider ID). `tags` are the ones
 * its raw name holds (US-29 AC3). Duplicate fields in a fixed order (03 §3.4.2): `plot` then
 * `description`, `cast` then `actors`, `releasedate` then `release_date` then `releaseDate`.
 */
export function readMovieDetail(
  body: unknown,
  id: string,
  op: OperationId,
  secrets: readonly string[],
): MovieDetail {
  const root = detailFields(body, op);
  const info = fieldsOf(root['info']) ?? {};
  const data = fieldsOf(root['movie_data']) ?? {};
  const detail: Mutable<MovieDetail> = { id, tags: [] };
  const summary = movieSummary(id, data, info, secrets);
  if (summary !== undefined) {
    detail.summary = summary;
    detail.tags = cleanTitle(summary.name, summary.year).tags;
  }
  const plot = readPlot(info);
  if (plot !== undefined) detail.plot = plot;
  const genre = readShownText(info['genre']);
  if (genre !== undefined) detail.genre = genre;
  const durationSec = readDuration(info);
  if (durationSec !== undefined) detail.durationSec = durationSec;
  const cast = firstOf(readShownText, [info['cast'], info['actors']]);
  if (cast !== undefined) detail.cast = cast;
  const director = readShownText(info['director']);
  if (director !== undefined) detail.director = director;
  const backdrop = readBackdrop(info, secrets);
  if (backdrop !== undefined) detail.backdrop = backdrop;
  const releaseDate = firstOf(readReleaseDate, [
    info['releasedate'],
    info['release_date'],
    info['releaseDate'],
  ]);
  if (releaseDate !== undefined) detail.releaseDate = releaseDate;
  const codecs = readCodecs(info);
  if (codecs !== undefined) detail.codecs = codecs;
  return detail;
}

/** A season of `episodes`: its number from the key (when it is one), and its entries. */
interface SeasonEntries {
  readonly key: number | undefined;
  readonly value: unknown;
}

/**
 * `episodes` keyed by season number (an object), or a JSON array when the keys are 0..n in order
 * (research §2.7, PHP's `json_encode`). Anything else has no season.
 */
function seasonsOf(episodes: unknown): readonly SeasonEntries[] {
  if (Array.isArray(episodes)) {
    return (episodes as readonly unknown[]).map((value, key) => ({ key, value }));
  }
  const fields = fieldsOf(episodes);
  if (fields === undefined) return [];
  // Integer-like keys enumerate in ascending order (ES2015 property order).
  return Object.keys(fields).map((key) => ({ key: readCount(key), value: fields[key] }));
}

/**
 * One episode, or undefined when it is broken: no ID, no season (neither the key nor its own
 * `season`) or no container to build its URL with. Without `episode_num`, its number is its place
 * in the season (UNVERIFIED: no panel seen without one).
 */
function readEpisode(
  entry: unknown,
  seasonKey: number | undefined,
  position: number,
  seriesId: string,
  secrets: readonly string[],
): Episode | undefined {
  const fields = Array.isArray(entry) ? undefined : fieldsOf(entry);
  if (fields === undefined) return undefined;
  const info = fieldsOf(fields['info']) ?? {};
  const id = readId(fields['id']);
  const season = seasonKey ?? readCount(fields['season']) ?? readCount(info['season']);
  const container = readContainer(fields['container_extension']);
  if (id === undefined || season === undefined || container === undefined) return undefined;
  const episode: Mutable<Episode> = {
    id,
    seriesId,
    season,
    number: readCount(fields['episode_num']) ?? position + 1,
    container,
  };
  const title = readShownText(fields['title']);
  if (title !== undefined) episode.title = title;
  const durationSec = readDuration(info);
  if (durationSec !== undefined) episode.durationSec = durationSec;
  const plot = readPlot(info);
  if (plot !== undefined) episode.plot = plot;
  const image = firstOf(
    (url) => readImageUrl(url, secrets),
    [info['movie_image'], info['cover_big']],
  );
  if (image !== undefined) episode.image = image;
  const codecs = readCodecs(info);
  if (codecs !== undefined) episode.codecs = codecs;
  return episode;
}

/** The kept episodes in season then episode order, and how many entries there were. */
function readEpisodes(
  value: unknown,
  seriesId: string,
  secrets: readonly string[],
): { readonly episodes: Episode[]; readonly entries: number } {
  const episodes: Episode[] = [];
  const seen = new Set<string>();
  let entries = 0;
  for (const { key, value: seasonValue } of seasonsOf(value)) {
    const list = indexedEntries(seasonValue);
    if (list === undefined) {
      // A season that is neither a list nor empty is one broken entry.
      if (seasonValue !== null && seasonValue !== '') entries += 1;
      continue;
    }
    entries += list.length;
    list.forEach((entry, position) => {
      const episode = readEpisode(entry, key, position, seriesId, secrets);
      if (episode === undefined || seen.has(episode.id)) return;
      seen.add(episode.id);
      episodes.push(episode);
    });
  }
  // A stable sort: the panel's order stays for equal numbers.
  episodes.sort((a, b) => a.season - b.season || a.number - b.number);
  return { episodes, entries };
}

/**
 * The seasons that have an episode, by number (US-33 AC1). `seasons` only names them: it can miss
 * seasons that `episodes` has, or be empty (research §2.3).
 */
function readSeasons(
  episodes: readonly Episode[],
  decoration: unknown,
): { readonly number: number; readonly name?: string }[] {
  const names = new Map<number, string>();
  for (const entry of indexedEntries(decoration) ?? []) {
    const fields = fieldsOf(entry);
    const number = readCount(fields?.['season_number']);
    const name = readShownText(fields?.['name']);
    if (number !== undefined && name !== undefined && !names.has(number)) names.set(number, name);
  }
  const numbers: number[] = [];
  for (const episode of episodes) {
    if (!numbers.includes(episode.season)) numbers.push(episode.season);
  }
  return numbers.map((number) => {
    const name = names.get(number);
    return name === undefined ? { number } : { number, name };
  });
}

export interface SeriesDetailRead {
  readonly detail: SeriesDetail;
  /** Episode entries in the answer. */
  readonly entries: number;
  /** Entries skipped as broken or repeated (`DATA_PARTIAL`). */
  readonly skipped: number;
}

/**
 * A `get_series_info` answer for series `id` (already checked to be a provider ID), fetched at
 * `fetchedAt` (device time, epoch ms). Seasons come from the keys of `episodes`, an object or an
 * array (03 §3.4.2); a key that isn't a number leaves the season to the episode's own `season`.
 */
export function readSeriesDetail(
  body: unknown,
  id: string,
  op: OperationId,
  secrets: readonly string[],
  fetchedAt: number,
): SeriesDetailRead {
  const root = detailFields(body, op);
  const info = fieldsOf(root['info']) ?? {};
  const { episodes, entries } = readEpisodes(root['episodes'], id, secrets);
  const detail: Mutable<SeriesDetail> = {
    id,
    seasons: readSeasons(episodes, root['seasons']),
    episodes,
    fetchedAt,
  };
  const summary = readItem('series', { ...info, series_id: id }, undefined, secrets);
  if (summary !== undefined) detail.summary = summary;
  const plot = readPlot(info);
  if (plot !== undefined) detail.plot = plot;
  const backdrop = readBackdrop(info, secrets);
  if (backdrop !== undefined) detail.backdrop = backdrop;
  return { detail, entries, skipped: entries - episodes.length };
}
