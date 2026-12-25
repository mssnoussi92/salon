// The synthetic Xtream catalogue (QA-04). Everything is computed on demand from the spec and
// its seed: building one category or one detail never builds the rest, and the same call
// always returns the same value.

import { Buffer } from 'node:buffer';
import { STREAM, createPermutation, inShare, rngFor, type Rng } from './prng.ts';
import {
  categoryTemplate,
  channelName,
  containsArabic,
  country,
  createVocabulary,
  genres,
  itemTitle,
  people,
  plot,
  type CatalogueKind,
  type CategoryTemplate,
  type NamePattern,
  type Vocabulary,
} from './names.ts';
import {
  EPISODES_PER_SERIES_MAX,
  EPISODE_ID_BASE,
  FILM_STREAM_ID_BASE,
  HUGE_CATEGORY_ID,
  HUGE_STREAM_ID_BASE,
  LIVE_CATEGORY_ID_BASE,
  LIVE_STREAM_ID_BASE,
  SERIES_CATEGORY_ID_BASE,
  VOD_CATEGORY_ID_BASE,
  validateSpec,
  type CatalogueSpec,
  type LargeCategory,
} from './spec.ts';
import type {
  XtreamCategory,
  XtreamEpisode,
  XtreamLiveStream,
  XtreamSeason,
  XtreamSeries,
  XtreamSeriesInfo,
  XtreamTmdb,
  XtreamVodInfo,
  XtreamVodStream,
} from './xtream-types.ts';

export type SpecialCategory = 'large-live' | 'large-vod' | 'huge';

export interface CategoryPlan {
  kind: CatalogueKind;
  id: string;
  name: string;
  pattern: NamePattern | 'special';
  special?: SpecialCategory;
  /** Global index of its first item, and its number of items. Huge: own numbering from 0, size set on first use. */
  start: number;
  size: number;
  template: CategoryTemplate;
}

export interface CatalogueSummary {
  seed: number;
  liveCategories: number;
  vodCategories: number;
  seriesCategories: number;
  liveChannels: number;
  films: number;
  filmsMp4: number;
  filmsMkv: number;
  series: number;
  hugeFilms: number;
  special: {
    largeLiveCategoryId: string;
    largeVodCategoryId: string;
    hugeVodCategoryId: string | null;
  };
  patterns: Record<string, number>;
}

export interface SyntheticCatalogue {
  readonly spec: CatalogueSpec;
  readonly vocabulary: Vocabulary;
  /** Every category in panel order, with its plan (size, pattern, special role). */
  readonly plans: Readonly<Record<CatalogueKind, readonly CategoryPlan[]>>;
  readonly special: CatalogueSummary['special'];
  liveCategories(): XtreamCategory[];
  vodCategories(): XtreamCategory[];
  seriesCategories(): XtreamCategory[];
  /** One category, or every channel when `categoryId` is empty (server only: listAllItems). Unknown id: []. */
  // Function properties, not methods: callers pass these three around detached (cli.ts,
  // serialise.ts), and the implementations are closures that never use `this`.
  readonly liveStreams: (categoryId?: string) => XtreamLiveStream[];
  readonly vodStreams: (categoryId?: string) => XtreamVodStream[];
  readonly series: (categoryId?: string) => XtreamSeries[];
  vodInfo(vodId: string | number): XtreamVodInfo | undefined;
  seriesInfo(seriesId: string | number): XtreamSeriesInfo | undefined;
  /** Answers a `player_api.php` action like a panel would; undefined for an unknown action or ID. */
  respond(action: string, params?: Readonly<Record<string, string | undefined>>): unknown;
  /** Number of films in the huge category (0 without one); builds it once to measure. */
  hugeFilmCount(): number;
  summary(): CatalogueSummary;
}

// 2019-01-01T00:00:00Z .. 2026-11-30T00:00:00Z: fixed, so the output never depends on the clock.
const ADDED_FROM = 1_546_300_800;
const ADDED_SPAN = 1_764_460_800 - ADDED_FROM;
const KIND_TAG: Readonly<Record<CatalogueKind, number>> = { live: 1, vod: 2, series: 3 };

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function duration(seconds: number): string {
  return `${pad2(Math.floor(seconds / 3600))}:${pad2(Math.floor((seconds % 3600) / 60))}:${pad2(seconds % 60)}`;
}

function dateOf(rng: Rng, year: number): string {
  return `${year}-${pad2(rng.int(1, 12))}-${pad2(rng.int(1, 28))}`;
}

/**
 * Item IDs are added to it for their `tmdb`: within TMDB's 32 bits, and far above the numbers it has
 * given. It counts from 1, so a small one would be a real title's.
 */
const NO_TITLES_TMDB_ID = 2_000_000_000;
/** What panels write for a title without a number, and rubbish. */
const TMDB_NONES: readonly XtreamTmdb[] = ['', '', null, 0, '0', 'N/A'];

/**
 * Two titles in three have a TMDB number, as digits or as a number. The shares are invented
 * (UNVERIFIED). It draws from a generator of its own, so no other field depends on it.
 */
function tmdbOf(seed: number, id: number): XtreamTmdb {
  const rng = rngFor(seed, STREAM.tmdb, id);
  if (rng.chance(1 / 3)) return rng.pick(TMDB_NONES);
  const number = NO_TITLES_TMDB_ID + id;
  return rng.chance(0.5) ? number : String(number);
}

/** Splits `total` items over `count` categories of 1..max items, with uneven (cubic) weights. */
export function planSizes(total: number, count: number, max: number, rng: Rng): number[] {
  const sizes: number[] = new Array<number>(count).fill(1);
  const weights = sizes.map(() => {
    const x = 0.05 + rng.next();
    return x * x * x;
  });
  let rest = total - count;
  while (rest > 0) {
    const open: number[] = [];
    for (let k = 0; k < count; k += 1) if ((sizes[k] ?? max) < max) open.push(k);
    if (open.length === 0) throw new RangeError('planSizes: categories are full');
    const weightSum = open.reduce((sum, k) => sum + (weights[k] ?? 0), 0);
    let given = 0;
    for (const k of open) {
      const size = sizes[k] ?? 0;
      const add = Math.min(max - size, Math.floor((rest * (weights[k] ?? 0)) / weightSum));
      sizes[k] = size + add;
      given += add;
    }
    if (given === 0) {
      // Remainder smaller than one share: one more item each, heaviest categories first.
      const byWeight = [...open].sort((a, b) => (weights[b] ?? 0) - (weights[a] ?? 0) || a - b);
      for (const k of byWeight) {
        if (given >= rest) break;
        sizes[k] = (sizes[k] ?? 0) + 1;
        given += 1;
      }
    }
    rest -= given;
  }
  return sizes;
}

const SPECIAL_TEMPLATE: CategoryTemplate = { pattern: 'untagged', script: 'mixed', name: () => '' };

function planKind(
  seed: number,
  kind: CatalogueKind,
  total: number,
  categories: number,
  large: LargeCategory | null,
  max: number,
): CategoryPlan[] {
  const idBase =
    kind === 'live'
      ? LIVE_CATEGORY_ID_BASE
      : kind === 'vod'
        ? VOD_CATEGORY_ID_BASE
        : SERIES_CATEGORY_ID_BASE;
  const regularCount = categories - (large === null ? 0 : 1);
  const regularTotal = total - (large === null ? 0 : large.size);
  const sizes = planSizes(
    regularTotal,
    regularCount,
    max,
    rngFor(seed, STREAM.categoryPlan, KIND_TAG[kind]),
  );
  const plans: CategoryPlan[] = [];
  let start = 0;
  let regular = 0;
  for (let position = 0; position < categories; position += 1) {
    const id = String(idBase + position + 1);
    if (large !== null && position === large.position) {
      const special: SpecialCategory = kind === 'live' ? 'large-live' : 'large-vod';
      const name =
        kind === 'live'
          ? `Example Large Live ${large.size} | قنوات مثال`
          : `Example Large Films ${large.size} | أفلام مثال`;
      plans.push({
        kind,
        id,
        name,
        pattern: 'special',
        special,
        start,
        size: large.size,
        template: SPECIAL_TEMPLATE,
      });
      start += large.size;
      continue;
    }
    const template = categoryTemplate(seed, kind, regular);
    const size = sizes[regular] ?? 1;
    plans.push({
      kind,
      id,
      name: template.name(regular + 1),
      pattern: template.pattern,
      start,
      size,
      template,
    });
    start += size;
    regular += 1;
  }
  return plans;
}

function findPlan(plans: readonly CategoryPlan[], index: number): CategoryPlan {
  let low = 0;
  let high = plans.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    const plan = plans[mid];
    if (plan !== undefined && plan.start <= index) low = mid;
    else high = mid - 1;
  }
  const found = plans[low];
  if (found === undefined) throw new RangeError(`no category for item ${index}`);
  return found;
}

const toId = (value: string | number | undefined): number => {
  if (value === undefined || value === '') return Number.NaN;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(n) ? n : Number.NaN;
};

export function createCatalogue(spec: CatalogueSpec): SyntheticCatalogue {
  validateSpec(spec);
  const { seed } = spec;
  const img = spec.imageBaseUrl;
  const vocabulary = createVocabulary(seed);
  const plans: Record<CatalogueKind, CategoryPlan[]> = {
    live: planKind(
      seed,
      'live',
      spec.live.channels,
      spec.live.categories,
      spec.live.large,
      spec.live.maxCategorySize,
    ),
    vod: planKind(
      seed,
      'vod',
      spec.vod.films,
      spec.vod.categories,
      spec.vod.large,
      spec.vod.maxCategorySize,
    ),
    series: planKind(
      seed,
      'series',
      spec.series.series,
      spec.series.categories,
      null,
      spec.series.maxCategorySize,
    ),
  };
  const regularVodPlans = [...plans.vod];
  const hugePlan: CategoryPlan | null =
    spec.huge === null
      ? null
      : {
          kind: 'vod',
          id: HUGE_CATEGORY_ID,
          name: 'Example Huge Films | أفلام مثال ضخمة',
          pattern: 'special',
          special: 'huge',
          start: 0,
          size: 0,
          template: SPECIAL_TEMPLATE,
        };
  if (hugePlan !== null) plans.vod.push(hugePlan);
  const planById = new Map<string, CategoryPlan>();
  for (const kind of ['live', 'vod', 'series'] as const)
    for (const plan of plans[kind]) planById.set(`${kind}:${plan.id}`, plan);
  const filmPermutation = createPermutation(seed, STREAM.containers, spec.vod.films);
  const special = {
    largeLiveCategoryId: plans.live[spec.live.large.position]?.id ?? '',
    largeVodCategoryId: plans.vod[spec.vod.large.position]?.id ?? '',
    hugeVodCategoryId: hugePlan === null ? null : hugePlan.id,
  };

  const categoryList = (kind: CatalogueKind): XtreamCategory[] =>
    plans[kind].map((plan) => ({ category_id: plan.id, category_name: plan.name, parent_id: 0 }));

  // ---- live -----------------------------------------------------------------------------
  const liveItem = (index: number, num: number): XtreamLiveStream => {
    const plan = findPlan(plans.live, index);
    const rng = rngFor(seed, STREAM.live, index);
    const id = LIVE_STREAM_ID_BASE + index + 1;
    const name = channelName(rng, vocabulary, plan.template);
    const icon = rng.chance(0.08) ? '' : `${img}logo/${id}.png`;
    const epg = rng.next();
    const archive = rng.chance(0.1);
    return {
      num,
      name,
      stream_type: 'live',
      stream_id: id,
      stream_icon: icon,
      epg_channel_id: epg < 0.15 ? null : epg < 0.3 ? '' : `ch${id}.example`,
      added: String(ADDED_FROM + rng.int(0, ADDED_SPAN)),
      category_id: plan.id,
      category_ids: [Number(plan.id)],
      custom_sid: '',
      tv_archive: archive ? 1 : 0,
      direct_source: '',
      tv_archive_duration: archive ? rng.pick([1, 3, 5, 7]) : 0,
      thumbnail: '',
    };
  };

  // ---- films ----------------------------------------------------------------------------
  interface FilmRef {
    rng: Rng;
    id: number;
    plan: CategoryPlan;
    container: string;
  }
  const filmRef = (index: number): FilmRef => ({
    rng: rngFor(seed, STREAM.film, index),
    id: FILM_STREAM_ID_BASE + index + 1,
    plan: findPlan(regularVodPlans, index),
    container: inShare(filmPermutation(index), spec.vod.mkvPercent) ? 'mkv' : 'mp4',
  });
  const hugeRef = (index: number): FilmRef => {
    if (hugePlan === null) throw new RangeError('no huge category in this spec');
    return {
      rng: rngFor(seed, STREAM.hugeFilm, index),
      id: HUGE_STREAM_ID_BASE + index + 1,
      plan: hugePlan,
      container: inShare(index, spec.vod.mkvPercent) ? 'mkv' : 'mp4',
    };
  };
  const filmItem = (ref: FilmRef, num: number): XtreamVodStream => {
    const { rng, id, plan } = ref;
    const r = rng.next();
    const year = 2026 - Math.floor(r * r * 60);
    const name = itemTitle(rng, vocabulary, plan.template.script, year);
    const rating = rng.int(10, 95);
    return {
      num,
      name,
      title: name.replace(/ \(\d{4}\)$/, ''),
      year: String(year),
      stream_type: 'movie',
      stream_id: id,
      stream_icon: rng.chance(0.05) ? '' : `${img}poster/${id}.jpg`,
      rating: (rating / 10).toFixed(1),
      rating_5based: Math.round(rating / 2) / 10,
      added: String(ADDED_FROM + rng.int(0, ADDED_SPAN)),
      category_id: plan.id,
      category_ids: [Number(plan.id)],
      container_extension: ref.container,
      custom_sid: '',
      direct_source: '',
      tmdb: tmdbOf(seed, id),
    };
  };
  const filmInfo = (ref: FilmRef, detailIndex: number): XtreamVodInfo => {
    const item = filmItem(ref, 1);
    const rng = rngFor(seed, STREAM.filmDetail, detailIndex);
    const arabic = containsArabic(item.title) && rng.chance(0.6);
    const cast = people(rng, vocabulary, 2, 6);
    const text = plot(rng, vocabulary, arabic, 16, 48);
    const seconds = rng.int(70 * 60, 160 * 60);
    const released = dateOf(rng, Number(item.year));
    return {
      info: {
        tmdb_id: '',
        name: item.name,
        o_name: item.title,
        cover_big: item.stream_icon,
        movie_image: item.stream_icon,
        release_date: released,
        releasedate: released,
        episode_run_time: String(Math.round(seconds / 60)),
        youtube_trailer: '',
        director: people(rng, vocabulary, 1, 1),
        actors: cast,
        cast,
        description: text,
        plot: text,
        age: '',
        country: country(rng),
        genre: genres(rng),
        backdrop_path: item.stream_icon === '' ? [] : [`${img}backdrop/${item.stream_id}.jpg`],
        duration_secs: seconds,
        duration: duration(seconds),
        bitrate: rng.int(800, 6_000),
        rating: item.rating,
      },
      movie_data: {
        stream_id: item.stream_id,
        name: item.name,
        title: item.title,
        year: item.year,
        added: item.added,
        category_id: item.category_id,
        category_ids: item.category_ids,
        container_extension: item.container_extension,
        custom_sid: '',
        direct_source: '',
      },
    };
  };

  let hugeCount: number | null = null;
  const hugeFilmCount = (): number => {
    if (hugePlan === null || spec.huge === null) return 0;
    if (hugeCount === null) {
      // Plain JSON (no PHP escapes) is the smallest encoding, so every encoding passes minBytes.
      let bytes = 2;
      let count = 0;
      while (bytes < spec.huge.minBytes) {
        bytes +=
          Buffer.byteLength(JSON.stringify(filmItem(hugeRef(count), count + 1))) +
          (count > 0 ? 1 : 0);
        count += 1;
      }
      hugeCount = count;
      hugePlan.size = count;
    }
    return hugeCount;
  };

  // ---- series ---------------------------------------------------------------------------
  const seriesItem = (index: number, num: number): XtreamSeries => {
    const plan = findPlan(plans.series, index);
    const rng = rngFor(seed, STREAM.series, index);
    const id = index + 1;
    const r = rng.next();
    const year = 2026 - Math.floor(r * r * 40);
    const name = itemTitle(rng, vocabulary, plan.template.script, year);
    const arabic = containsArabic(name) && rng.chance(0.6);
    const cover = rng.chance(0.05) ? '' : `${img}cover/s${id}.jpg`;
    const released = dateOf(rng, year);
    const rating = rng.int(10, 95);
    return {
      num,
      name,
      title: name.replace(/ \(\d{4}\)$/, ''),
      year: String(year),
      stream_type: 'series',
      series_id: id,
      cover,
      plot: plot(rng, vocabulary, arabic, 10, 30),
      cast: people(rng, vocabulary, 2, 4),
      director: people(rng, vocabulary, 1, 1),
      genre: genres(rng),
      release_date: released,
      releaseDate: released,
      last_modified: String(ADDED_FROM + rng.int(0, ADDED_SPAN)),
      rating: (rating / 10).toFixed(1),
      rating_5based: Math.round(rating / 2) / 10,
      backdrop_path: cover === '' ? [] : [`${img}backdrop/s${id}.jpg`],
      youtube_trailer: '',
      tmdb: tmdbOf(seed, id),
      episode_run_time: String(rng.int(20, 60)),
      category_id: plan.id,
      category_ids: [Number(plan.id)],
    };
  };
  const seriesInfoOf = (index: number): XtreamSeriesInfo => {
    const item = seriesItem(index, 1);
    const rng = rngFor(seed, STREAM.seriesDetail, index);
    const [sMin, sMax] = spec.series.seasons;
    const [eMin, eMax] = spec.series.episodesPerSeason;
    const r = rng.next();
    const seasonCount = sMin + Math.floor(r * r * (sMax - sMin + 1));
    const runTime = Number(item.episode_run_time) * 60;
    const seasons: XtreamSeason[] = [];
    const episodes: Record<string, XtreamEpisode[]> = {};
    let episodeSeq = 0;
    for (let season = 1; season <= seasonCount; season += 1) {
      const count = rng.int(eMin, eMax);
      const year = Math.min(2026, Number(item.year) + season - 1);
      const airDate = dateOf(rng, year);
      const list: XtreamEpisode[] = [];
      for (let e = 1; e <= count; e += 1) {
        episodeSeq += 1;
        const id = EPISODE_ID_BASE + index * EPISODES_PER_SERIES_MAX + episodeSeq;
        const seconds = runTime + rng.int(-180, 180);
        list.push({
          id: String(id),
          episode_num: e,
          title: `${item.title} - S${pad2(season)}E${pad2(e)}`,
          container_extension: rng.chance(spec.vod.mkvPercent / 100) ? 'mkv' : 'mp4',
          info: {
            release_date: airDate,
            plot: rng.chance(0.5) ? '' : plot(rng, vocabulary, false, 6, 14),
            duration_secs: seconds,
            duration: duration(seconds),
            movie_image: item.cover === '' ? '' : `${img}episode/${id}.jpg`,
            bitrate: rng.int(800, 4_000),
            rating: 0,
            season,
            tmdb_id: '',
          },
          custom_sid: '',
          added: String(Number(item.last_modified) - rng.int(0, 86_400 * 30)),
          season,
          direct_source: '',
        });
      }
      episodes[String(season)] = list;
      seasons.push({
        id: index * 10 + season,
        season_number: season,
        name: `Season ${season}`,
        episode_count: count,
        overview: '',
        air_date: airDate,
        cover: item.cover,
        cover_big: item.cover,
        vote_average: 0,
      });
    }
    // Panels often send no seasons although episodes exist (research §2.3).
    const keepSeasons = !rng.chance(0.2);
    const info: XtreamSeriesInfo['info'] = {
      name: item.name,
      cover: item.cover,
      plot: item.plot,
      cast: item.cast,
      director: item.director,
      genre: item.genre,
      release_date: item.release_date,
      releaseDate: item.releaseDate,
      last_modified: item.last_modified,
      rating: item.rating,
      rating_5based: item.rating_5based,
      backdrop_path: item.backdrop_path,
      youtube_trailer: item.youtube_trailer,
      tmdb: item.tmdb,
      episode_run_time: item.episode_run_time,
      category_id: item.category_id,
      category_ids: item.category_ids,
    };
    return { seasons: keepSeasons ? seasons : [], info, episodes };
  };

  // ---- lists ----------------------------------------------------------------------------
  const listOf = <T>(plan: CategoryPlan, build: (index: number, num: number) => T): T[] => {
    const out: T[] = [];
    for (let k = 0; k < plan.size; k += 1) out.push(build(plan.start + k, k + 1));
    return out;
  };

  const liveStreams = (categoryId?: string): XtreamLiveStream[] => {
    if (categoryId === undefined || categoryId === '') {
      const out: XtreamLiveStream[] = [];
      for (let i = 0; i < spec.live.channels; i += 1) out.push(liveItem(i, i + 1));
      return out;
    }
    const plan = planById.get(`live:${categoryId}`);
    return plan === undefined ? [] : listOf(plan, liveItem);
  };

  const vodStreams = (categoryId?: string): XtreamVodStream[] => {
    if (categoryId === undefined || categoryId === '') {
      const out: XtreamVodStream[] = [];
      for (let i = 0; i < spec.vod.films; i += 1) out.push(filmItem(filmRef(i), i + 1));
      const huge = hugeFilmCount();
      for (let j = 0; j < huge; j += 1) out.push(filmItem(hugeRef(j), spec.vod.films + j + 1));
      return out;
    }
    const plan = planById.get(`vod:${categoryId}`);
    if (plan === undefined) return [];
    if (plan.special === 'huge') {
      const out: XtreamVodStream[] = [];
      const huge = hugeFilmCount();
      for (let j = 0; j < huge; j += 1) out.push(filmItem(hugeRef(j), j + 1));
      return out;
    }
    return listOf(plan, (index, num) => filmItem(filmRef(index), num));
  };

  const series = (categoryId?: string): XtreamSeries[] => {
    if (categoryId === undefined || categoryId === '') {
      const out: XtreamSeries[] = [];
      for (let i = 0; i < spec.series.series; i += 1) out.push(seriesItem(i, i + 1));
      return out;
    }
    const plan = planById.get(`series:${categoryId}`);
    return plan === undefined ? [] : listOf(plan, seriesItem);
  };

  const vodInfo = (vodId: string | number): XtreamVodInfo | undefined => {
    const id = toId(vodId);
    const film = id - FILM_STREAM_ID_BASE - 1;
    if (film >= 0 && film < spec.vod.films) return filmInfo(filmRef(film), film);
    const huge = id - HUGE_STREAM_ID_BASE - 1;
    if (hugePlan !== null && huge >= 0 && huge < hugeFilmCount())
      return filmInfo(hugeRef(huge), spec.vod.films + huge);
    return undefined;
  };

  const seriesInfo = (seriesId: string | number): XtreamSeriesInfo | undefined => {
    const index = toId(seriesId) - 1;
    return index >= 0 && index < spec.series.series ? seriesInfoOf(index) : undefined;
  };

  const respond = (
    action: string,
    params: Readonly<Record<string, string | undefined>> = {},
  ): unknown => {
    switch (action) {
      case 'get_live_categories':
        return categoryList('live');
      case 'get_vod_categories':
        return categoryList('vod');
      case 'get_series_categories':
        return categoryList('series');
      case 'get_live_streams':
        return liveStreams(params['category_id']);
      case 'get_vod_streams':
        return vodStreams(params['category_id']);
      case 'get_series':
        return series(params['category_id']);
      case 'get_vod_info':
        return vodInfo(params['vod_id'] ?? '');
      case 'get_series_info':
        return seriesInfo(params['series_id'] ?? '');
      default:
        return undefined;
    }
  };

  const summary = (): CatalogueSummary => {
    let filmsMkv = 0;
    for (let i = 0; i < spec.vod.films; i += 1)
      if (inShare(filmPermutation(i), spec.vod.mkvPercent)) filmsMkv += 1;
    const patterns: Record<string, number> = {};
    for (const kind of ['live', 'vod', 'series'] as const) {
      for (const plan of plans[kind])
        patterns[`${kind}:${plan.pattern}`] = (patterns[`${kind}:${plan.pattern}`] ?? 0) + 1;
    }
    return {
      seed,
      liveCategories: plans.live.length,
      vodCategories: plans.vod.length,
      seriesCategories: plans.series.length,
      liveChannels: spec.live.channels,
      films: spec.vod.films,
      filmsMp4: spec.vod.films - filmsMkv,
      filmsMkv,
      series: spec.series.series,
      hugeFilms: hugeFilmCount(),
      special,
      patterns,
    };
  };

  return {
    spec,
    vocabulary,
    plans,
    special,
    liveCategories: () => categoryList('live'),
    vodCategories: () => categoryList('vod'),
    seriesCategories: () => categoryList('series'),
    liveStreams,
    vodStreams,
    series,
    vodInfo,
    seriesInfo,
    respond,
    hugeFilmCount,
    summary,
  };
}
