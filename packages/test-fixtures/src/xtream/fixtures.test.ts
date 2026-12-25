// The hand-written Xtream fixtures agree with their manifest, carry every quirk and hold only
// placeholders (QA-01b; ADR-0001). The checks read the JSON structurally; what the adapter makes
// of it is CORE-04b/c's job.
import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import {
  FULL_SPEC,
  HUGE_CATEGORY,
  HUGE_CATEGORY_ID,
  createCatalogue,
} from '../../generate-catalogue/index.ts';
import { FIXTURE_IDS, XTREAM_ACTIONS } from './constants.ts';
import { XTREAM_FIXTURES, XTREAM_QUIRKS, type XtreamFixture } from './manifest.ts';
import { readXtreamFixture, xtreamFixturePaths } from './node-store.ts';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

const isObject = (value: Json | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isId = (value: Json | undefined): boolean =>
  (typeof value === 'number' && Number.isFinite(value)) ||
  (typeof value === 'string' && value !== '');

/** A scalar as text; objects and arrays as JSON (never "[object Object]"). */
const text = (value: Json | undefined): string =>
  typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value);

const parse = (path: string): Json => JSON.parse(readXtreamFixture(path)) as Json;

function parseObject(path: string): JsonObject {
  const data = parse(path);
  if (!isObject(data)) throw new Error(`${path}: not an object`);
  return data;
}

const objectAt = (data: JsonObject, key: string): JsonObject => {
  const value = data[key];
  return isObject(value) ? value : {};
};

function withKind<K extends XtreamFixture['expect']['kind']>(kind: K) {
  return XTREAM_FIXTURES.filter(
    (f): f is XtreamFixture & { expect: Extract<XtreamFixture['expect'], { kind: K }> } =>
      f.expect.kind === kind,
  );
}

const ID_KEY: Readonly<Record<string, string>> = {
  get_live_categories: 'category_id',
  get_vod_categories: 'category_id',
  get_series_categories: 'category_id',
  get_live_streams: 'stream_id',
  get_vod_streams: 'stream_id',
  get_series: 'series_id',
};

/** Base64 that decodes to readable UTF-8, else the raw text (research §2.7). */
function decodeTitle(raw: string): string {
  if (raw.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return raw;
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(raw, 'base64'));
    return /[\u0000-\u001f\u007f]/.test(decoded) ? raw : decoded;
  } catch {
    return raw;
  }
}

/** Every string in a JSON value, keys included. */
function strings(value: Json, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      out.push(key);
      strings(item, out);
    }
  }
  return out;
}

/** Every `user`, `username`, `pass` or `password` field, as `key=value`. */
function credentialFields(value: Json, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const item of value) credentialFields(item, out);
  else if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (/^(user(name)?|pass(word)?)$/i.test(key)) out.push(`${key}=${text(item)}`);
      credentialFields(item, out);
    }
  }
  return out;
}

describe('Xtream fixture manifest', () => {
  it('lists every file under xtream/, once', () => {
    const listed = XTREAM_FIXTURES.map((f) => f.path);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(xtreamFixturePaths());
  });

  it('covers every quirk and every action, and both episodes shapes', () => {
    const quirks = new Set(XTREAM_FIXTURES.flatMap((f) => f.quirks));
    expect(XTREAM_QUIRKS.filter((q) => !quirks.has(q))).toEqual([]);
    const calls = new Set(XTREAM_FIXTURES.map((f) => f.call));
    expect(XTREAM_ACTIONS.filter((a) => !calls.has(a))).toEqual([]);
    expect(calls.has('account')).toBe(true);
    const shapes = withKind('series').map((f) =>
      Array.isArray(parseObject(f.path)['episodes']) ? 'array' : 'object',
    );
    expect(new Set(shapes)).toEqual(new Set(['array', 'object']));
  });

  it('gives each fixture its quirks once, and names ID-keyed files by their ID', () => {
    expect(XTREAM_FIXTURES.filter((f) => new Set(f.quirks).size !== f.quirks.length)).toEqual([]);
    expect(
      XTREAM_FIXTURES.filter((f) => f.id !== undefined && !f.path.includes(`/${f.id}.`)),
    ).toEqual([]);
  });
});

describe('Xtream fixture shapes', () => {
  it('parses every .json file, and no other file', () => {
    const parses = (path: string): boolean => {
      try {
        JSON.parse(readXtreamFixture(path));
        return true;
      } catch {
        return false;
      }
    };
    const paths = xtreamFixturePaths();
    expect(paths.filter((p) => parses(p) !== p.endsWith('.json'))).toEqual([]);
    expect(parse('errors/null.json')).toBeNull();
    expect(readXtreamFixture('errors/empty-body.txt')).toBe('');
    expect(readXtreamFixture('errors/html-error-page.html')).toMatch(/^<!doctype html>/i);
  });

  it.each(withKind('list'))('$path: entries, kept IDs and skipped entries', (fixture) => {
    const data = parse(fixture.path);
    const entries = Array.isArray(data) ? data : [];
    const key = ID_KEY[fixture.call] ?? '';
    const kept = entries.filter(isObject).filter((e) => isId(e[key]));
    expect(Array.isArray(data)).toBe(true);
    expect(entries).toHaveLength(fixture.expect.entries);
    expect(kept.map((e) => text(e[key]))).toEqual(fixture.expect.ids);
    expect(entries.length - kept.length).toBe(fixture.expect.skipped);
  });

  it.each(withKind('series'))('$path: seasons and episodes', (fixture) => {
    const episodes = parseObject(fixture.path)['episodes'];
    const groups: [string, Json][] = Array.isArray(episodes)
      ? episodes.map((group, i) => [String(i), group])
      : isObject(episodes)
        ? Object.entries(episodes)
        : [];
    const all = groups.flatMap(([, group]) => (Array.isArray(group) ? group : []));
    const kept = all.filter(isObject).filter((e) => isId(e['id']));
    expect(groups.map(([season]) => Number(season))).toEqual(fixture.expect.seasons);
    expect(kept.map((e) => text(e['id']))).toEqual(fixture.expect.episodeIds);
    expect(all.length - kept.length).toBe(fixture.expect.skipped);
  });

  it.each(withKind('movie'))('$path: container, duration and codecs', (fixture) => {
    const data = parseObject(fixture.path);
    const info = objectAt(data, 'info');
    expect(objectAt(data, 'movie_data')['container_extension']).toBe(fixture.expect.container);
    expect(info['duration_secs'] === undefined ? undefined : Number(info['duration_secs'])).toBe(
      fixture.expect.durationSec,
    );
    // No codecs: `video` is absent or PHP's empty `[]`.
    const video = info['video'];
    expect(video === undefined || Array.isArray(video)).toBe(fixture.expect.codecs === null);
  });

  it.each(withKind('epg'))('$path: titles and start times', (fixture) => {
    const listings = parseObject(fixture.path)['epg_listings'];
    const entries = Array.isArray(listings) ? listings.filter(isObject) : [];
    expect(Array.isArray(listings)).toBe(true);
    expect(entries.map((l) => decodeTitle(text(l['title'])))).toEqual(fixture.expect.titles);
    expect(entries.map((l) => Number(l['start_timestamp']) * 1000)).toEqual(fixture.expect.starts);
  });

  it('answers a refused login with auth 0 and nothing else', () => {
    const refused = withKind('refused');
    expect(refused.map((f) => parse(f.path))).toEqual(
      refused.map(() => ({ user_info: { auth: 0 } })),
    );
  });

  it.each(withKind('account'))('$path: state and expiry', (fixture) => {
    const data = parseObject(fixture.path);
    const user = objectAt(data, 'user_info');
    const states: Readonly<Record<string, string>> = {
      Active: 'active',
      Expired: 'expired',
      Disabled: 'disabled',
      Banned: 'banned',
    };
    const raw = text(user['status']);
    const exp = user['exp_date'];
    const expiresAt = exp === null || exp === '' || exp === undefined ? null : Number(exp) * 1000;
    const now = Number(objectAt(data, 'server_info')['timestamp_now']) * 1000;
    const known = states[raw] ?? 'unknown';
    const state = known === 'active' && expiresAt !== null && expiresAt < now ? 'expired' : known;
    const expected = fixture.expect.status;
    expect(Number(user['auth'])).toBe(1);
    expect(state).toBe(expected.state);
    expect('expiresAt' in expected ? expiresAt : 'not pinned').toBe(
      'expiresAt' in expected ? expected.expiresAt : 'not pinned',
    );
    expect(state === 'unknown' ? raw : undefined).toBe(expected.rawState);
  });
});

describe('Xtream fixture placeholders (ADR-0001, SEC-08)', () => {
  it('names only .example hosts (and the TMDB image host) and the USER/PASS account', () => {
    const hosts: string[] = [];
    const credentials: string[] = [];
    for (const path of xtreamFixturePaths()) {
      const json = path.endsWith('.json');
      const values = json ? strings(parse(path)) : [readXtreamFixture(path)];
      for (const value of values) {
        for (const match of value.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/([^/:?#\s"'<>]+)/gi)) {
          hosts.push(match[1] ?? '');
        }
      }
      if (json) credentials.push(...credentialFields(parse(path)));
    }
    expect(hosts.length).toBeGreaterThan(0);
    expect(hosts.filter((h) => !h.endsWith('.example') && h !== 'image.tmdb.org')).toEqual([]);
    expect(credentials.length).toBeGreaterThan(0);
    expect(credentials.filter((c) => !/^(username=USER|password=PASS)$/.test(c))).toEqual([]);
  });

  it('has no TMDB number that could be a real title’s: they count from 1 (CMP-06)', () => {
    const texts = xtreamFixturePaths()
      .filter((path) => path.endsWith('.json'))
      .map(readXtreamFixture);
    const said = texts.flatMap((json) => [...json.matchAll(/"tmdb(?:_id)?": *[^\d,\n]*(\d+)/g)]);
    const numbers = said.map((match) => Number(match[1])).filter((number) => number > 0);
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers.filter((number) => number < 2_000_000_000)).toEqual([]);
  });

  it('keeps hand-written IDs out of the generated catalogue', () => {
    const catalogue = createCatalogue({ ...FULL_SPEC, huge: HUGE_CATEGORY });
    expect(catalogue.special).toEqual({
      largeLiveCategoryId: FIXTURE_IDS.largeLiveCategory,
      largeVodCategoryId: FIXTURE_IDS.largeVodCategory,
      hugeVodCategoryId: FIXTURE_IDS.hugeVodCategory,
    });
    expect(HUGE_CATEGORY_ID).toBe(FIXTURE_IDS.hugeVodCategory);
    const generated = new Set<string>(Object.values(catalogue.special).map(String));
    const itemsOf: Readonly<Record<string, string>> = {
      get_live_categories: 'get_live_streams',
      get_vod_categories: 'get_vod_streams',
      get_series_categories: 'get_series',
    };
    const lists = withKind('list');
    // Hand-written categories the generator doesn't know (it answers [] to an unknown ID).
    const categories = lists.flatMap((f) =>
      f.expect.ids
        .filter((id) => itemsOf[f.call] !== undefined && !generated.has(id))
        .map((id) => [itemsOf[f.call] ?? '', id] as const),
    );
    expect(categories.length).toBeGreaterThan(0);
    expect(
      categories.filter(([action, id]) => {
        const answer = catalogue.respond(action, { category_id: id });
        return !Array.isArray(answer) || answer.length > 0;
      }),
    ).toEqual([]);
    // Hand-written items sit at 91000–99999; generated ones at 10001–16000 (live), from 200001
    // (films) and 1–8573 (series).
    const items = lists
      .filter((f) => itemsOf[f.call] === undefined)
      .flatMap((f) => f.expect.ids.map(Number));
    expect(items.filter((id) => id < 91_000 || id >= 100_000)).toEqual([]);
    const details = XTREAM_FIXTURES.filter(
      (f) => f.call === 'get_vod_info' || f.call === 'get_series_info',
    );
    expect(details.length).toBeGreaterThan(0);
    expect(
      details.filter(
        (f) =>
          catalogue.respond(f.call, { vod_id: f.id ?? '', series_id: f.id ?? '' }) !== undefined,
      ),
    ).toEqual([]);
  });
});
