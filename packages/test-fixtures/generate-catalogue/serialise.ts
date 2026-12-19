// JSON output of the synthetic catalogue (QA-04).

import { Buffer } from 'node:buffer';
import type { SyntheticCatalogue } from './catalogue.ts';
import type { CatalogueSpec } from './spec.ts';

/**
 * 'none': plain JSON.stringify (UTF-8, no escapes).
 * 'php': like PHP's json_encode defaults, which many panels use: `/` → `\/`, every non-ASCII
 * UTF-16 unit → `\uXXXX`. Which one the household's provider sends is UNVERIFIED (QA-01 can tell);
 * 'php' makes Arabic text up to three times larger, which matters for the byte guard.
 */
export type JsonEscape = 'none' | 'php';

export function toXtreamJson(value: unknown, escape: JsonEscape = 'none'): string {
  const json = JSON.stringify(value);
  if (escape === 'none') return json;
  return json
    .replace(/\//g, '\\/')
    .replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function jsonByteLength(value: unknown, escape: JsonEscape = 'none'): number {
  return Buffer.byteLength(toXtreamJson(value, escape));
}

export const GENERATOR_NAME = 'salon-synthetic-catalogue';
/** Bump when the output for a given seed changes on purpose (then regenerate the sample). */
export const GENERATOR_VERSION = 1;

/** Every response of a small catalogue in one object: the committed sample's format. */
export interface CatalogueBundle {
  generator: { name: string; version: number };
  spec: CatalogueSpec;
  special: SyntheticCatalogue['special'];
  responses: {
    get_live_categories: unknown;
    get_vod_categories: unknown;
    get_series_categories: unknown;
    /** Keyed by category_id. */
    get_live_streams: Record<string, unknown>;
    get_vod_streams: Record<string, unknown>;
    get_series: Record<string, unknown>;
    /** Keyed by vod_id / series_id: the first item of every category. */
    get_vod_info: Record<string, unknown>;
    get_series_info: Record<string, unknown>;
  };
}

/** IDs whose details are written by default: the first film and series of every category. */
export function sampleDetailIds(catalogue: SyntheticCatalogue): {
  vod: number[];
  series: number[];
} {
  const vod: number[] = [];
  const series: number[] = [];
  for (const category of catalogue.vodCategories()) {
    const first = catalogue.vodStreams(category.category_id)[0];
    if (first !== undefined) vod.push(first.stream_id);
  }
  for (const category of catalogue.seriesCategories()) {
    const first = catalogue.series(category.category_id)[0];
    if (first !== undefined) series.push(first.series_id);
  }
  return { vod, series };
}

/** For small catalogues only: it holds every list in memory. */
export function buildBundle(catalogue: SyntheticCatalogue): CatalogueBundle {
  const byCategory = (
    ids: readonly string[],
    list: (id: string) => unknown,
  ): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const id of ids) out[id] = list(id);
    return out;
  };
  const details = sampleDetailIds(catalogue);
  const vodInfo: Record<string, unknown> = {};
  for (const id of details.vod) vodInfo[String(id)] = catalogue.vodInfo(id);
  const seriesInfo: Record<string, unknown> = {};
  for (const id of details.series) seriesInfo[String(id)] = catalogue.seriesInfo(id);
  return {
    generator: { name: GENERATOR_NAME, version: GENERATOR_VERSION },
    spec: catalogue.spec,
    special: catalogue.special,
    responses: {
      get_live_categories: catalogue.liveCategories(),
      get_vod_categories: catalogue.vodCategories(),
      get_series_categories: catalogue.seriesCategories(),
      get_live_streams: byCategory(
        catalogue.liveCategories().map((c) => c.category_id),
        catalogue.liveStreams,
      ),
      get_vod_streams: byCategory(
        catalogue.vodCategories().map((c) => c.category_id),
        catalogue.vodStreams,
      ),
      get_series: byCategory(
        catalogue.seriesCategories().map((c) => c.category_id),
        catalogue.series,
      ),
      get_vod_info: vodInfo,
      get_series_info: seriesInfo,
    },
  };
}
