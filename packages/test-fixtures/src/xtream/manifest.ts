// What each hand-written Xtream fixture is, which quirks it carries and what the adapter should
// make of it (QA-01b; US-55 AC6, 03 §3.4.2, research §2.7). CORE-04b/c loop over this list for
// "one test per quirk". Expectations follow 03 §3.4.2 and §6.1; a field an expectation leaves out
// is not pinned.
import type { AccountStatus, Codecs, ErrorCode } from '@salon/core/domain';
import type { XtreamAction } from './constants.ts';

/** Every quirk a fixture carries (research §2.7, 04 §6.3, docs/09 §2 shapes). */
export const XTREAM_QUIRKS = [
  /** `"max_connections": "1"`, `"stream_id": "91002"`, `"duration_secs": "5400"`. */
  'numbers-as-strings',
  /** The same ID sent as a number in one place and a string in another. */
  'mixed-id-types',
  /** `null` and a missing field, both meaning "no value". */
  'null-and-missing',
  /** `""` meaning "no value". */
  'empty-strings',
  /** `[]` where an object is expected (PHP's `json_encode` of an empty array). */
  'empty-object-as-array',
  /** Fields outside the domain model, to ignore. */
  'unknown-fields',
  /** `direct_source` filled: dropped, never used. */
  'direct-source',
  /** An image URL that holds the account's user name or password: dropped. */
  'credential-image-url',
  /** An image URL with a scheme other than http or https: dropped. */
  'non-http-image-url',
  /** Broken entries in the middle of a list: skipped and counted (`DATA_PARTIAL`). */
  'malformed-items',
  /** `added` as Unix seconds (string or number) or as a formatted date. */
  'added-formats',
  /** `release_date`/`releaseDate`, `plot`/`description`, `cast`/`actors`, `o_name`/`name_o`. */
  'duplicate-fields',
  /** PHP `json_encode` escapes: `\/` and `\uXXXX` for every non-ASCII character. */
  'php-escapes',
  /** `is_adult` on categories and items (US-49 AC1). */
  'adult-flags',
  'episodes-as-object',
  /** Season keys 0..n in order make PHP send `episodes` as an array. */
  'episodes-as-array',
  /** `seasons` missing seasons that `episodes` has: seasons come from `episodes`. */
  'seasons-incomplete',
  /** EPG title and description in base64 (UTF-8), some not decodable: kept raw. */
  'base64-epg',
  /** `start`/`end` in server local time beside `*_timestamp`: only the timestamps count. */
  'epg-time-strings',
  'empty-list',
  /** `{"epg_listings":[]}`: no programme, not an error (G0-6). */
  'empty-epg',
  /** The first video stream is cover art (`png`), audio E-AC-3 (docs/09 §2.6). */
  'cover-art-codec',
  'refused-login',
  'expired-account',
  /** `status: Active` but `exp_date` before `server_info.timestamp_now` (03 §6.1). */
  'expired-by-date',
  'disabled-account',
  'banned-account',
  /** A status outside Active, Banned, Disabled, Expired. */
  'unknown-status',
  'html-instead-of-json',
  'empty-body',
  'null-body',
  'truncated-json',
] as const;
export type XtreamQuirk = (typeof XTREAM_QUIRKS)[number];

/** What the account check should give. */
export interface AccountExpectation {
  readonly kind: 'account';
  /** The `AccountStatus` fields that must have these values. */
  readonly status: Partial<Omit<AccountStatus, 'checkedAt' | 'clockOffsetMs'>>;
  /** Fields that must be absent (`undefined`). */
  readonly absent?: readonly (keyof AccountStatus)[];
  /** The error-table row the app shows for this state (03 §6.1), if any. */
  readonly code?: ErrorCode;
}

/** `checkAccount` rejects with AUTH_REFUSED, never retried. */
export interface RefusedExpectation {
  readonly kind: 'refused';
  readonly code: 'AUTH_REFUSED';
}

/** Not Xtream JSON: NOT_XTREAM on any call (03 §3.4.2). */
export interface NotXtreamExpectation {
  readonly kind: 'not-xtream';
  readonly code: 'NOT_XTREAM';
}

/** A category list or one category's items. */
export interface ListExpectation {
  readonly kind: 'list';
  /** Entries in the JSON array. */
  readonly entries: number;
  /** IDs the adapter keeps, as strings, in panel order. */
  readonly ids: readonly string[];
  /** Entries skipped and counted (`DATA_PARTIAL` with `skipped`). */
  readonly skipped: number;
}

export interface MovieExpectation {
  readonly kind: 'movie';
  readonly container: string;
  readonly durationSec?: number;
  /** null: the adapter gives no codecs. */
  readonly codecs?: Partial<Codecs> | null;
  readonly plot?: string;
  readonly cast?: string;
  readonly releaseDate?: string;
}

export interface SeriesExpectation {
  readonly kind: 'series';
  /** Season numbers, from the keys of `episodes` (or each episode's `season`). */
  readonly seasons: readonly number[];
  readonly episodeIds: readonly string[];
  readonly skipped: number;
}

export interface EpgExpectation {
  readonly kind: 'epg';
  /** Decoded titles; raw text where the base64 doesn't decode to readable UTF-8. */
  readonly titles: readonly string[];
  /** From `start_timestamp`, in epoch ms. */
  readonly starts: readonly number[];
}

export type FixtureExpectation =
  | AccountExpectation
  | RefusedExpectation
  | NotXtreamExpectation
  | ListExpectation
  | MovieExpectation
  | SeriesExpectation
  | EpgExpectation;

export interface XtreamFixture {
  /** Under `packages/test-fixtures/xtream/`. */
  readonly path: string;
  /** The call it answers; `error` is a body any call may get. */
  readonly call: 'account' | XtreamAction | 'error';
  /** The `category_id`, `vod_id`, `series_id` or `stream_id` it answers. */
  readonly id?: string;
  readonly quirks: readonly XtreamQuirk[];
  readonly expect: FixtureExpectation;
}

const S = 1000;
const EXPIRES = 1_799_366_400 * S; // 2027-01-08
const EXPIRED = 1_796_083_200 * S; // 2026-12-01, before timestamp_now 2026-12-08
/** timestamp_now (2026-12-08 01:00 UTC): the expiring accounts count down from it (US-09). */
const SERVER_NOW = 1_796_688_000 * S;
const MINUTE = 60 * S;
const CREATED = 1_764_547_200 * S;
const NOT_XTREAM: NotXtreamExpectation = { kind: 'not-xtream', code: 'NOT_XTREAM' };

export const XTREAM_FIXTURES: readonly XtreamFixture[] = [
  // ---- account check (player_api.php without an action) ----
  {
    path: 'account/active.json',
    call: 'account',
    quirks: ['numbers-as-strings', 'unknown-fields'],
    expect: {
      kind: 'account',
      status: {
        state: 'active',
        expiresAt: EXPIRES,
        isTrial: false,
        maxConnections: 1,
        activeConnections: 0,
        allowedFormats: ['m3u8', 'ts', 'rtmp'],
        createdAt: CREATED,
        serverTimezone: 'Europe/Paris',
        message: 'Example notice from the panel',
      },
    },
  },
  {
    path: 'account/active-typed.json',
    call: 'account',
    quirks: ['numbers-as-strings'],
    expect: {
      kind: 'account',
      // active_cons 2 of 2: information only, the app decides nothing from it (OD-08).
      status: {
        state: 'active',
        expiresAt: EXPIRES,
        isTrial: false,
        maxConnections: 2,
        activeConnections: 2,
        allowedFormats: ['m3u8', 'ts'],
        createdAt: CREATED,
        serverTimezone: 'UTC',
      },
    },
  },
  {
    path: 'account/no-expiry.json',
    call: 'account',
    quirks: ['null-and-missing', 'empty-strings', 'empty-object-as-array', 'numbers-as-strings'],
    expect: {
      kind: 'account',
      status: { state: 'active', expiresAt: null },
      absent: [
        'isTrial',
        'maxConnections',
        'activeConnections',
        'createdAt',
        'serverTimezone',
        'message',
      ],
    },
  },
  // The expiry chip's and banner's thresholds (US-09 AC1, AC4; 05 §2.3), counted from the server's
  // own time: within 7 days (3 d 4 h, the neutral chip), under 6 h (5 h 12 min, the warning chip
  // and the banner), under 1 h (41 min, the danger chip). Trials, as most expiring accounts are.
  {
    path: 'account/expires-in-days.json',
    call: 'account',
    quirks: ['numbers-as-strings'],
    expect: {
      kind: 'account',
      status: {
        state: 'active',
        expiresAt: SERVER_NOW + (3 * 1440 + 4 * 60) * MINUTE,
        isTrial: true,
      },
    },
  },
  {
    path: 'account/expires-soon.json',
    call: 'account',
    quirks: ['numbers-as-strings'],
    expect: {
      kind: 'account',
      status: { state: 'active', expiresAt: SERVER_NOW + (5 * 60 + 12) * MINUTE, isTrial: true },
    },
  },
  {
    path: 'account/expires-within-hour.json',
    call: 'account',
    quirks: ['numbers-as-strings'],
    expect: {
      kind: 'account',
      status: { state: 'active', expiresAt: SERVER_NOW + 41 * MINUTE, isTrial: true },
    },
  },
  {
    path: 'account/refused.json',
    call: 'account',
    quirks: ['refused-login'],
    expect: { kind: 'refused', code: 'AUTH_REFUSED' },
  },
  {
    path: 'account/expired.json',
    call: 'account',
    quirks: ['expired-account'],
    expect: {
      kind: 'account',
      status: { state: 'expired', expiresAt: EXPIRED, isTrial: true },
      code: 'ACCOUNT_EXPIRED',
    },
  },
  {
    path: 'account/expired-by-date.json',
    call: 'account',
    quirks: ['expired-by-date'],
    expect: {
      kind: 'account',
      status: { state: 'expired', expiresAt: EXPIRED },
      code: 'ACCOUNT_EXPIRED',
    },
  },
  {
    path: 'account/disabled.json',
    call: 'account',
    quirks: ['disabled-account'],
    expect: { kind: 'account', status: { state: 'disabled' }, code: 'ACCOUNT_DISABLED' },
  },
  {
    path: 'account/banned.json',
    call: 'account',
    quirks: ['banned-account'],
    expect: { kind: 'account', status: { state: 'banned' }, code: 'ACCOUNT_DISABLED' },
  },
  {
    path: 'account/unknown-status.json',
    call: 'account',
    quirks: ['unknown-status'],
    expect: { kind: 'account', status: { state: 'unknown', rawState: 'Suspended' } },
  },
  // ---- category lists ----
  {
    path: 'categories/live.json',
    call: 'get_live_categories',
    // 9105 "Example Adult" is hidden by the adult keyword rule (US-49 AC1), not by a flag.
    quirks: ['mixed-id-types', 'null-and-missing', 'unknown-fields', 'malformed-items'],
    expect: {
      kind: 'list',
      entries: 11,
      ids: ['9101', '9102', '9103', '9104', '9105', '9106', '3', '9107'],
      skipped: 3,
    },
  },
  {
    path: 'categories/vod.json',
    call: 'get_vod_categories',
    quirks: ['malformed-items', 'adult-flags'],
    expect: {
      kind: 'list',
      entries: 8,
      ids: ['9201', '9202', '9203', '1002', '1999', '9204', '9205'],
      skipped: 1,
    },
  },
  {
    path: 'categories/series.json',
    call: 'get_series_categories',
    quirks: ['php-escapes', 'null-and-missing', 'malformed-items'],
    expect: {
      kind: 'list',
      entries: 6,
      ids: ['9301', '9302', '9303', '9304', '9305'],
      skipped: 1,
    },
  },
  // ---- one category's items ----
  {
    path: 'live-streams/9101.json',
    call: 'get_live_streams',
    id: '9101',
    quirks: [
      'numbers-as-strings',
      'mixed-id-types',
      'null-and-missing',
      'empty-strings',
      'unknown-fields',
      'direct-source',
      'credential-image-url',
      'non-http-image-url',
      'malformed-items',
      'added-formats',
      'adult-flags',
    ],
    expect: {
      kind: 'list',
      entries: 13,
      ids: ['91001', '91002', '91003', '91004', '91006', '91007', '91008', '91011', '91013'],
      skipped: 4,
    },
  },
  {
    path: 'live-streams/9102.json',
    call: 'get_live_streams',
    id: '9102',
    quirks: [],
    expect: { kind: 'list', entries: 3, ids: ['91101', '91102', '91103'], skipped: 0 },
  },
  {
    path: 'live-streams/9107.json',
    call: 'get_live_streams',
    id: '9107',
    quirks: ['empty-list'],
    expect: { kind: 'list', entries: 0, ids: [], skipped: 0 },
  },
  {
    path: 'vod-streams/9201.json',
    call: 'get_vod_streams',
    id: '9201',
    quirks: [
      'numbers-as-strings',
      'mixed-id-types',
      'null-and-missing',
      'empty-strings',
      'unknown-fields',
      'direct-source',
      'duplicate-fields',
      'malformed-items',
      'added-formats',
      'adult-flags',
    ],
    expect: {
      kind: 'list',
      entries: 9,
      ids: ['92001', '92002', '92003', '92005', '92006', '92008', '92009'],
      skipped: 2,
    },
  },
  {
    path: 'series/9301.json',
    call: 'get_series',
    id: '9301',
    quirks: [
      'numbers-as-strings',
      'mixed-id-types',
      'null-and-missing',
      'empty-strings',
      'duplicate-fields',
      'unknown-fields',
      'malformed-items',
    ],
    expect: {
      kind: 'list',
      entries: 6,
      ids: ['93001', '93002', '93003', '93004', '93006'],
      skipped: 1,
    },
  },
  // ---- details ----
  {
    path: 'vod-info/92001.json',
    call: 'get_vod_info',
    id: '92001',
    quirks: ['duplicate-fields'],
    expect: {
      kind: 'movie',
      container: 'mkv',
      durationSec: 6120,
      codecs: { video: 'h264', audio: 'aac', audioChannels: 2 },
      plot: 'An example plot.',
      releaseDate: '2021-06-01',
    },
  },
  {
    path: 'vod-info/92002.json',
    call: 'get_vod_info',
    id: '92002',
    quirks: ['empty-object-as-array', 'mixed-id-types'],
    expect: { kind: 'movie', container: 'mp4', codecs: null },
  },
  {
    path: 'vod-info/92003.json',
    call: 'get_vod_info',
    id: '92003',
    quirks: [
      'duplicate-fields',
      'numbers-as-strings',
      'empty-strings',
      'empty-object-as-array',
      'unknown-fields',
    ],
    expect: {
      kind: 'movie',
      container: 'avi',
      durationSec: 5400,
      codecs: null,
      plot: 'The description is used when the plot is empty.',
      cast: 'Example Person',
      releaseDate: '2019-02-03',
    },
  },
  {
    path: 'vod-info/92005.json',
    call: 'get_vod_info',
    id: '92005',
    quirks: ['cover-art-codec', 'direct-source'],
    // The video codec "png" is cover art, not the film's codec: not pinned (docs/09 §2.6).
    expect: {
      kind: 'movie',
      container: 'mkv',
      durationSec: 5700,
      codecs: { audio: 'eac3', audioChannels: 6 },
    },
  },
  {
    path: 'series-info/93001.json',
    call: 'get_series_info',
    id: '93001',
    quirks: [
      'episodes-as-object',
      'numbers-as-strings',
      'mixed-id-types',
      'empty-object-as-array',
      'malformed-items',
      'direct-source',
    ],
    expect: {
      kind: 'series',
      seasons: [1, 2],
      episodeIds: ['94001', '94002', '94004', '94005'],
      skipped: 1,
    },
  },
  {
    path: 'series-info/93003.json',
    call: 'get_series_info',
    id: '93003',
    quirks: ['episodes-as-array', 'seasons-incomplete', 'empty-object-as-array'],
    expect: {
      kind: 'series',
      seasons: [0, 1, 2],
      episodeIds: ['94101', '94102', '94103', '94104'],
      skipped: 0,
    },
  },
  {
    path: 'series-info/93004.json',
    call: 'get_series_info',
    id: '93004',
    quirks: ['empty-object-as-array'],
    expect: { kind: 'series', seasons: [], episodeIds: [], skipped: 0 },
  },
  {
    path: 'series-info/93006.json',
    call: 'get_series_info',
    id: '93006',
    quirks: ['seasons-incomplete', 'mixed-id-types', 'null-and-missing'],
    expect: { kind: 'series', seasons: [1, 3], episodeIds: ['94201', '94202'], skipped: 0 },
  },
  // ---- now/next ----
  {
    path: 'short-epg/91001.json',
    call: 'get_short_epg',
    id: '91001',
    quirks: ['base64-epg', 'epg-time-strings', 'numbers-as-strings', 'unknown-fields'],
    expect: {
      kind: 'epg',
      titles: [
        'Example Morning News',
        'Émission d’exemple à la une',
        'برنامج مثال',
        'Example Plain Title!',
        'AQIDBA==',
      ],
      starts: [1_796_713_200, 1_796_716_800, 1_796_720_400, 1_796_724_000, 1_796_727_600].map(
        (seconds) => seconds * S,
      ),
    },
  },
  {
    path: 'short-epg/91002.json',
    call: 'get_short_epg',
    id: '91002',
    quirks: ['empty-epg'],
    expect: { kind: 'epg', titles: [], starts: [] },
  },
  // ---- bodies that aren't Xtream JSON (any call) ----
  {
    path: 'errors/html-error-page.html',
    call: 'error',
    quirks: ['html-instead-of-json'],
    expect: NOT_XTREAM,
  },
  { path: 'errors/empty-body.txt', call: 'error', quirks: ['empty-body'], expect: NOT_XTREAM },
  { path: 'errors/null.json', call: 'error', quirks: ['null-body'], expect: NOT_XTREAM },
  {
    path: 'errors/truncated-json.txt',
    call: 'error',
    quirks: ['truncated-json'],
    expect: NOT_XTREAM,
  },
  // The body of the `server-error` scenario: what matters is the 5xx status (PROVIDER_DOWN).
  { path: 'errors/server-error.html', call: 'error', quirks: [], expect: NOT_XTREAM },
];
