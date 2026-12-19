// The fixture panel's address, account and IDs (QA-01b). Placeholders only (AGENTS.md rule 2).
// No Node built-ins here: `transport.ts` imports this file, and so may a browser test build.
import type { OperationId } from '@salon/core/domain';
import type { HttpRequest } from '@salon/core/ports';

/** The fixture panel. `FixtureTransport` answers this origin only; any other host is unreachable. */
export const FIXTURE_ORIGIN = 'http://provider.example:8080';
export const FIXTURE_USERNAME = 'USER';
export const FIXTURE_PASSWORD = 'PASS';
/**
 * Where stream URLs redirect to: another host, as on every panel `GZ-03` measured (docs/09 §2.3),
 * with a fresh token on every request.
 */
export const FIXTURE_STREAM_ORIGIN = 'http://edge.provider.example:8080';

/** The `player_api.php` actions the app uses (research §2.2). */
export const XTREAM_ACTIONS = [
  'get_live_categories',
  'get_vod_categories',
  'get_series_categories',
  'get_live_streams',
  'get_vod_streams',
  'get_series',
  'get_vod_info',
  'get_series_info',
  'get_short_epg',
] as const;
export type XtreamAction = (typeof XTREAM_ACTIONS)[number];

/** The three per-category item lists (one category at a time on a device, US-55 AC1). */
export const LIST_ACTIONS = ['get_live_streams', 'get_vod_streams', 'get_series'] as const;
export type ListAction = (typeof LIST_ACTIONS)[number];

/**
 * IDs with a hand-written answer, and the generated categories the hand-written lists point at.
 * Hand-written IDs start at 9000 (categories) and 91000 (items), so they never meet the IDs of
 * QA-04's catalogue (categories up to 2067, live items from 10001, films from 200001).
 */
export const FIXTURE_IDS = {
  /** `live-streams/9101.json`: every list quirk; channel 91001 has a short EPG. */
  liveCategory: '9101',
  /** `live-streams/9102.json`: Arabic-script and mixed channel names. */
  arabicLiveCategory: '9102',
  /** `live-streams/9107.json`: an empty category (`[]`). */
  emptyLiveCategory: '9107',
  vodCategory: '9201',
  seriesCategory: '9301',
  /** QA-04 `FULL_SPEC`: 2,000 channels (WSK-01's 2,000-item category). */
  largeLiveCategory: '3',
  /** QA-04 `FULL_SPEC`: 5,000 films (LG go criterion 3). */
  largeVodCategory: '1002',
  /** QA-04 `HUGE_CATEGORY_ID`: above every profile's `maxCategoryBytes` (ADR-0004 §7). */
  hugeVodCategory: '1999',
  /** `short-epg/91001.json`: base64 titles. */
  epgChannel: '91001',
  /** `short-epg/91002.json`: the empty answer (`{"epg_listings":[]}`). */
  emptyEpgChannel: '91002',
  movie: '92001',
  /** `get_series_info` with `episodes` as an object keyed by season. */
  seriesEpisodesObject: '93001',
  /** `get_series_info` with `episodes` as an array (season keys 0..n). */
  seriesEpisodesArray: '93003',
} as const;

export type FixtureParams = Readonly<Record<string, string>>;

/**
 * A `player_api.php` URL on the fixture panel, with the placeholder account unless `credentials`
 * says otherwise. `fixtureApiUrl({ action: 'get_vod_streams', category_id: '9201' })`.
 */
export function fixtureApiUrl(
  params: FixtureParams = {},
  credentials: { readonly username: string; readonly password: string } = {
    username: FIXTURE_USERNAME,
    password: FIXTURE_PASSWORD,
  },
): string {
  const query = new URLSearchParams({
    username: credentials.username,
    password: credentials.password,
  });
  for (const key of Object.keys(params)) query.set(key, params[key] ?? '');
  return `${FIXTURE_ORIGIN}/player_api.php?${query.toString()}`;
}

/** The op and timeout of each call's 03 §6.2 row. */
const ROWS: Readonly<Record<XtreamAction, { op: OperationId; timeoutMs: number }>> = {
  get_live_categories: { op: 'load-categories', timeoutMs: 10_000 },
  get_vod_categories: { op: 'load-categories', timeoutMs: 10_000 },
  get_series_categories: { op: 'load-categories', timeoutMs: 10_000 },
  get_live_streams: { op: 'load-category', timeoutMs: 30_000 },
  get_vod_streams: { op: 'load-category', timeoutMs: 30_000 },
  get_series: { op: 'load-category', timeoutMs: 30_000 },
  get_vod_info: { op: 'load-detail', timeoutMs: 10_000 },
  get_series_info: { op: 'load-detail', timeoutMs: 10_000 },
  get_short_epg: { op: 'load-epg', timeoutMs: 5_000 },
};

export function isXtreamAction(value: string | undefined): value is XtreamAction {
  return (XTREAM_ACTIONS as readonly (string | undefined)[]).includes(value);
}

/**
 * An `HttpRequest` for a `player_api.php` call, with the op and timeout of its 03 §6.2 row (the
 * account check when there is no action); `overrides` replaces any field.
 */
export function fixtureRequest(
  params: FixtureParams = {},
  overrides: Partial<HttpRequest> = {},
): HttpRequest {
  const action = params['action'];
  const row = isXtreamAction(action)
    ? ROWS[action]
    : { op: 'check-account' as const, timeoutMs: 10_000 };
  return {
    url: fixtureApiUrl(params),
    timeoutMs: row.timeoutMs,
    endpoint: action ?? 'player_api',
    op: row.op,
    ...overrides,
  };
}
