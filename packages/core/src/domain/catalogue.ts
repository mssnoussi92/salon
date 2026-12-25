// Catalogue entities (03 §3.4.1; ADR-0004 §3, ADR-0019 §1).
// Contract file (CORE-01): changed only through a contract PR reviewed by the TL and one agent per
// consuming lane (07 §7.2). Pure types and constants: core/domain imports nothing (03 §3.1 rule 1).
// The source adapter owns every provider quirk: above it, IDs are strings, missing values are
// `undefined`, times are UTC epoch milliseconds (ADR-0004 §3).
import type { CategoryAbout } from './salon/about.ts';

export const SOURCE_TYPES = ['xtream', 'm3u', 'stalker'] as const;
/** v0.1 and v0.2 register only `xtream`; M3U and Stalker come Later (ADR-0004). */
export type SourceType = (typeof SOURCE_TYPES)[number];

export const CATALOGUE_KINDS = ['live', 'movie', 'series'] as const;
export type CatalogueKind = (typeof CATALOGUE_KINDS)[number];

export const ITEM_KINDS = ['live', 'movie', 'series', 'episode'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/**
 * Content-language tags of a category (ADR-0019 §1). `sub` = subtitled, `dub-ar` = dubbed into
 * Arabic, `other` = a recognised language outside the household's three. No tag at all means
 * "not sure", and such a category is shown (ADR-0019 §2).
 */
export const LANG_TAGS = ['fr', 'ar', 'en', 'sub', 'dub-ar', 'other'] as const;
export type LangTag = (typeof LANG_TAGS)[number];

export interface Category {
  readonly kind: CatalogueKind;
  readonly id: string;
  readonly name: string;
  readonly parentId?: string;
  readonly order: number;
  readonly adult: boolean;
  /** Set in the data worker by `classifyCategory` (ADR-0019 §1). `[]` = not sure. */
  readonly langTags: readonly LangTag[];
  /**
   * What its name says for Salon's own categories (US-72; ADR-0024 §3): whose it is, the themes, the
   * years, the countries, by our IDs. Set in the data worker with `langTags`, by the same reading.
   * Absent: nobody has read it, as in what a source gives, or while the rules can't be loaded. It is
   * then a list whose theme isn't known, never one to leave out.
   */
  readonly about?: CategoryAbout;
}

/** Compact item: everything a grid tile, a channel row or a search result needs (03 §3.4.1). */
export interface ItemSummary {
  readonly kind: ItemKind;
  readonly id: string;
  /** The provider's raw name (NFC). */
  readonly name: string;
  /** Clean title (MOV-05); falls back to `name`. */
  readonly title: string;
  readonly year?: number;
  /** http: or https: only; dropped when it contains the account's credentials (03 §3.4.2). */
  readonly image?: string;
  readonly rating?: number;
  /** Epoch ms. */
  readonly addedAt?: number;
  readonly categoryIds: readonly string[];
  readonly container?: string;
  readonly adult?: boolean;
  /** Live only. */
  readonly num?: number;
  /** Live only. */
  readonly epgChannelId?: string;
  /** Live only. */
  readonly archiveDays?: number;
  /**
   * Films and series, as the provider's list writes it (US-64). Only a source of the home server
   * gives it (`role: 'server'`): no device gets one with a list, and none keeps it.
   */
  readonly genre?: string;
  /**
   * Films and series: the title's number in TMDB, as the provider's list says it (CMP-06;
   * ADR-0024 §9). TMDB counts films and series apart, so it means nothing without `kind`, and nobody
   * has checked it: a number that exists can be another title's. Only a source of the home server
   * gives it, as `genre`: no device reads one in a list, keeps one or is sent one.
   */
  readonly tmdbId?: number;
}

/**
 * Codec details, where the source fills them (Xtream: `get_vod_info` and `get_series_info`, on
 * some panels only, G0-8).
 */
export interface Codecs {
  /**
   * The first video stream that isn't a picture: a `png` or `mjpeg` stream is cover art and is
   * skipped (docs/09 §2.6); absent when none is left.
   */
  readonly video?: string;
  readonly audio?: string;
  readonly audioChannels?: number;
}

export interface MovieDetail {
  readonly id: string;
  /**
   * The item itself, built by the adapter from the same response (`get_vod_info`: `movie_data` and
   * `info`), so a detail page reached without its category (a reload, a Home row) shows the title,
   * poster, year and rating at once (US-27 AC1) and can play (`container`). Absent when the
   * provider sends too little.
   */
  readonly summary?: ItemSummary;
  readonly plot?: string;
  readonly genre?: string;
  readonly durationSec?: number;
  readonly cast?: string;
  readonly director?: string;
  readonly backdrop?: string;
  readonly releaseDate?: string;
  readonly codecs?: Codecs;
  /** Tags that `cleanTitle` removed from the raw name (`MULTI`, `4K`; US-29 AC3). */
  readonly tags: readonly string[];
}

export interface Episode {
  readonly id: string;
  readonly seriesId: string;
  readonly season: number;
  readonly number: number;
  readonly title?: string;
  readonly container: string;
  readonly durationSec?: number;
  readonly plot?: string;
  readonly image?: string;
  readonly codecs?: Codecs;
}

export interface SeriesDetail {
  readonly id: string;
  /** The series itself, from the same response (`get_series_info`: `info`); as `MovieDetail.summary`. */
  readonly summary?: ItemSummary;
  readonly plot?: string;
  readonly backdrop?: string;
  /** Built from the keys of `episodes`, sorted by number (US-33). */
  readonly seasons: readonly { readonly number: number; readonly name?: string }[];
  readonly episodes: readonly Episode[];
  readonly fetchedAt: number;
}

/** One EPG entry; `start` and `end` are UTC epoch ms from the `*_timestamp` fields only. */
export interface Programme {
  readonly channelId: string;
  readonly title: string;
  readonly description?: string;
  readonly start: number;
  readonly end: number;
}
