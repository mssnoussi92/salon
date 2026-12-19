// What to generate (QA-04). FULL_SPEC is the provider-sized catalogue of 07 §4.1 row 14 and
// 04 §6.4; SAMPLE_SPEC is the small one committed for unit tests.

const MIB = 1024 * 1024;

export interface LargeCategory {
  /** Position in the panel's category order (0-based). */
  position: number;
  /** Number of items in it. */
  size: number;
}

export interface CatalogueSpec {
  seed: number;
  live: {
    channels: number;
    categories: number;
    large: LargeCategory;
    /** Upper bound for every other live category. */
    maxCategorySize: number;
  };
  vod: {
    films: number;
    categories: number;
    large: LargeCategory;
    maxCategorySize: number;
    /** Share of `.mkv` films in percent; the rest are `.mp4` (exact count, evenly scattered). */
    mkvPercent: number;
  };
  series: {
    series: number;
    categories: number;
    maxCategorySize: number;
    /** Seasons per series and episodes per season, both inclusive. */
    seasons: readonly [number, number];
    episodesPerSeason: readonly [number, number];
  };
  /**
   * The "huge" film category (ADR-0004 §7, `CATEGORY_TOO_LARGE`), appended after the other film
   * categories: its get_vod_streams JSON is at least `minBytes`. null = not generated.
   */
  huge: { minBytes: number } | null;
  /** Placeholder image host; must stay on the reserved `.example` domain (ADR-0001). */
  imageBaseUrl: string;
}

/**
 * Largest `limits.maxCategoryBytes` of any capability profile known today (03 §3.7,
 * desktop-chromium 32 MB; illustrative until G0a/GA-9). Read as MiB, the larger reading.
 */
export const LARGEST_PROFILE_CATEGORY_BYTES = 32 * MIB;

/** Default huge category: 25 % above the largest profile limit, so it fails on every device. */
export const HUGE_CATEGORY: { minBytes: number } = { minBytes: 40 * MIB };

/**
 * The provider-sized catalogue: 71,234 films (73 % mp4, 27 % mkv), 8,573 series (00 §5),
 * 181 live, 103 film and 67 series categories (OD-01), a 2,000-channel live category and a
 * 5,000-film category (07 §4.1 row 14). The live total (6,000) is an assumption: the capture
 * recorded only the category list (UNVERIFIED).
 */
export const FULL_SPEC: CatalogueSpec = {
  seed: 1,
  live: {
    channels: 6_000,
    categories: 181,
    large: { position: 2, size: 2_000 },
    maxCategorySize: 600,
  },
  vod: {
    films: 71_234,
    categories: 103,
    large: { position: 1, size: 5_000 },
    maxCategorySize: 4_000,
    mkvPercent: 27,
  },
  series: {
    series: 8_573,
    categories: 67,
    maxCategorySize: 1_000,
    seasons: [1, 5],
    episodesPerSeason: [6, 24],
  },
  huge: null,
  imageBaseUrl: 'http://images.example/',
};

/** Small catalogue committed as `sample/catalogue.sample.json`; covers every OD-01 name pattern. */
export const SAMPLE_SPEC: CatalogueSpec = {
  seed: 1,
  live: { channels: 20, categories: 7, large: { position: 2, size: 6 }, maxCategorySize: 4 },
  vod: {
    films: 26,
    categories: 8,
    large: { position: 1, size: 5 },
    maxCategorySize: 4,
    mkvPercent: 27,
  },
  series: {
    series: 10,
    categories: 7,
    maxCategorySize: 3,
    seasons: [1, 2],
    episodesPerSeason: [1, 3],
  },
  huge: null,
  imageBaseUrl: 'http://images.example/',
};

// ID ranges. Live and VOD share the panel's stream ID space, so their ranges don't overlap.
export const LIVE_CATEGORY_ID_BASE = 0;
export const VOD_CATEGORY_ID_BASE = 1_000;
export const SERIES_CATEGORY_ID_BASE = 2_000;
export const HUGE_CATEGORY_ID = '1999';
export const LIVE_STREAM_ID_BASE = 10_000;
export const FILM_STREAM_ID_BASE = 200_000;
export const EPISODE_ID_BASE = 1_000_000;
export const EPISODES_PER_SERIES_MAX = 200;
export const HUGE_STREAM_ID_BASE = 3_000_000;
const MAX_CATEGORIES_PER_KIND = 900;

/** Throws a RangeError when the spec can't be generated with the fixed ID ranges above. */
export function validateSpec(spec: CatalogueSpec): void {
  const fail = (message: string): never => {
    throw new RangeError(`catalogue spec: ${message}`);
  };
  const checkKind = (
    kind: string,
    total: number,
    categories: number,
    large: LargeCategory | null,
    max: number,
  ): void => {
    if (!Number.isInteger(total) || !Number.isInteger(categories) || categories < 1)
      fail(`${kind}: counts must be integers ≥ 1`);
    if (categories > MAX_CATEGORIES_PER_KIND)
      fail(`${kind}: at most ${MAX_CATEGORIES_PER_KIND} categories`);
    const regular = categories - (large === null ? 0 : 1);
    const regularTotal = total - (large === null ? 0 : large.size);
    if (large !== null && (large.position < 0 || large.position >= categories))
      fail(`${kind}: large category position out of range`);
    if (regularTotal < regular || regularTotal > regular * max)
      fail(`${kind}: ${regularTotal} items don't fit ${regular} categories of 1..${max}`);
  };
  checkKind(
    'live',
    spec.live.channels,
    spec.live.categories,
    spec.live.large,
    spec.live.maxCategorySize,
  );
  checkKind('vod', spec.vod.films, spec.vod.categories, spec.vod.large, spec.vod.maxCategorySize);
  checkKind(
    'series',
    spec.series.series,
    spec.series.categories,
    null,
    spec.series.maxCategorySize,
  );
  if (spec.live.channels >= FILM_STREAM_ID_BASE - LIVE_STREAM_ID_BASE)
    fail('too many live channels');
  if (spec.vod.films >= EPISODE_ID_BASE - FILM_STREAM_ID_BASE) fail('too many films');
  const [sMin, sMax] = spec.series.seasons;
  const [eMin, eMax] = spec.series.episodesPerSeason;
  if (sMin < 1 || sMax < sMin || eMin < 1 || eMax < eMin)
    fail('season and episode ranges must be 1 ≤ min ≤ max');
  if (sMax * eMax > EPISODES_PER_SERIES_MAX)
    fail(`at most ${EPISODES_PER_SERIES_MAX} episodes per series`);
  if (spec.series.series * EPISODES_PER_SERIES_MAX >= HUGE_STREAM_ID_BASE - EPISODE_ID_BASE)
    fail('too many series');
  if (spec.vod.mkvPercent < 0 || spec.vod.mkvPercent > 100) fail('mkvPercent must be 0..100');
  if (!/^http:\/\/[a-z0-9.-]+\.example(:\d+)?\/$/.test(spec.imageBaseUrl))
    fail('imageBaseUrl must be http://<name>.example/');
}
