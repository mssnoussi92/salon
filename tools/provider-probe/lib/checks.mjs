// The G0a provider checks (PRD §9.1, docs/03 §1.4), run one account after another.
// Everything that leaves this module is a count, a size, a timing, a status code, a
// boolean, a category_id, an allow-listed user_info field, or a fixed label. Names,
// titles, URLs, tokens and Location values stay in local variables.

import {
  LIMITS,
  PROBE_ORIGIN,
  requestApi,
  requestStream,
  isRedirect,
  resolveUrl,
  nextOrigin,
  corsAllows,
} from './http.mjs';
import { classifySection } from './classifier.mjs';
import { measureList, countExtensions } from './lists.mjs';

export const KINDS = ['live', 'vod', 'series'];
const LIST_ACTION = { live: 'get_live_streams', vod: 'get_vod_streams', series: 'get_series' };
const ID_FIELD = { live: 'stream_id', vod: 'stream_id', series: 'series_id' };
const ADULT = /adult|xxx|porn|18\s*\+|\+\s*18|للكبار/i;
const SAFE_ID = /^\d{1,12}$/;
const DAY = 86_400_000;

const notRun = (reason) => ({ status: 'not run', reason });

// ------------------------------------------------------------------ small helpers

function apiUrl(acct, action, params = {}) {
  const q = new URLSearchParams({ username: acct.secret.user, password: acct.secret.pass });
  if (action) q.set('action', action);
  for (const [k, v] of Object.entries(params)) q.set(k, String(v));
  return `${acct.secret.base}/player_api.php?${q.toString()}`;
}

function streamUrl(acct, kind, id, ext) {
  const seg = { live: 'live', vod: 'movie', series: 'series' }[kind];
  return `${acct.secret.base}/${seg}/${encodeURIComponent(acct.secret.user)}/${encodeURIComponent(acct.secret.pass)}/${id}.${ext}`;
}

function parseJson(text) {
  if (text == null) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

async function api(ctx, acct, action, params, timeoutMs, maxBytes) {
  const r = await requestApi(ctx.net, apiUrl(acct, action, params), { timeoutMs, maxBytes });
  const j = parseJson(r.text);
  if (!r.meta.error && r.text != null && !j.ok) r.meta.json = false;
  return { meta: r.meta, json: j.ok ? j.value : undefined, text: r.text };
}

/** Answers to any API call that stop the account: nothing more is sent for it. */
export const STOP_STATUSES = new Set([401, 403, 429]);

/** Thrown by dataApi; each run catches it, records it and ends the account (exit 4). */
class AccountStop extends Error {
  constructor(at, call) {
    super('account stopped');
    this.name = 'AccountStop';
    this.at = at;
    this.call = call;
  }
}

/**
 * Every API call except the account check (which classifies its own answers). A 401, 403
 * or 429 stops the account at once: that request is its last, never retried. Other
 * statuses (a 5xx on one list, a 404) are recorded with the call and the run goes on.
 */
async function dataApi(ctx, acct, at, action, params, timeoutMs, maxBytes) {
  const r = await api(ctx, acct, action, params, timeoutMs, maxBytes);
  if (STOP_STATUSES.has(r.meta.status)) throw new AccountStop(`${at} ${action}`, r.meta);
  return r;
}

/** Records an AccountStop; every check of `ids` not done yet is "not run" with the reason. */
function stopOnApi(rec, e, ids) {
  if (!(e instanceof AccountStop)) throw e;
  stopAccount(rec, e.at, { outcome: 'refused', call: e.call });
  const reason = `account stopped: ${e.at} answered HTTP ${e.call.status}; never retried`;
  for (const id of ids) if (!rec.checks[id]) rec.checks[id] = notRun(reason);
  return reason;
}

const has = (v) => v !== undefined && v !== null && v !== '';
const int = (v) => (has(v) && /^-?\d+$/.test(String(v).trim()) ? Number(v) : null);
function boolish(v) {
  if (v === true || v === 1 || v === '1' || v === 'true') return true;
  if (v === false || v === 0 || v === '0' || v === 'false') return false;
  return null;
}
const safeWord = (v) =>
  has(v) && /^[A-Za-z][A-Za-z ]{0,19}$/.test(String(v)) ? String(v) : has(v) ? 'other' : null;
const safeCodec = (v) =>
  has(v) && /^[a-z0-9_.-]{1,20}$/i.test(String(v))
    ? String(v).toLowerCase()
    : has(v)
      ? 'other'
      : null;

/** user_info / server_info reduced to the allow-list. */
export function allowListedInfo(json, now) {
  const ui = (json && json.user_info) || {};
  const si = (json && json.server_info) || {};
  const exp = int(ui.exp_date);
  const formats = Array.isArray(ui.allowed_output_formats)
    ? ui.allowed_output_formats.map(String).filter((f) => /^[a-z0-9]{1,8}$/i.test(f))
    : null;
  return {
    status: safeWord(ui.status),
    hasExpDate: exp !== null && exp > 0,
    daysRemaining: exp !== null && exp > 0 ? Math.floor((exp * 1000 - now) / DAY) : null,
    isTrial: boolish(ui.is_trial),
    maxConnections: int(ui.max_connections),
    activeCons: int(ui.active_cons),
    hasActiveCons: Object.prototype.hasOwnProperty.call(ui, 'active_cons'),
    allowedOutputFormats: formats,
    hasCreatedAt: has(ui.created_at),
    serverInfo: {
      hasTimezone: has(si.timezone),
      hasServerProtocol: has(si.server_protocol),
      hasHttpsPort: has(si.https_port),
    },
  };
}

function isAdult(item, adultCats) {
  if (!item) return true;
  if (boolish(item.is_adult) === true) return true;
  if (adultCats.has(String(item.category_id))) return true;
  return ADULT.test(String(item.name || ''));
}

// ------------------------------------------------------------------ login (G0-13), account checks

/**
 * One account check (player_api.php without an action: user_info), for the login and for
 * every later check. Never retried: auth 0, 401, 403, 429 or 5xx is "refused"; a network
 * error or timeout is "unreachable"; HTML or non-JSON is "not-xtream"; a status other than
 * Active is "inactive". Anything but "ok" stops the account: nothing more is sent for it.
 */
export async function accountCheck(ctx, acct) {
  const r = await api(ctx, acct, null, {}, LIMITS.timeouts.account, LIMITS.bytes.account);
  const call = r.meta;
  if (call.error) return { outcome: 'unreachable', call };
  if (call.status === 401 || call.status === 403 || call.status === 429 || call.status >= 500)
    return { outcome: 'refused', call };
  if (call.status < 200 || call.status >= 300) return { outcome: 'not-xtream', call };
  if (r.json === undefined) return { outcome: 'not-xtream', call };
  const ui = r.json && r.json.user_info;
  if (!ui || int(ui.auth) !== 1) return { outcome: 'refused', call };
  const info = allowListedInfo(r.json, ctx.now());
  if (info.status && info.status.toLowerCase() !== 'active')
    return { outcome: 'inactive', call, info };
  return { outcome: 'ok', call, info };
}

const login = accountCheck;

/** A later account check was not ok: the account stops here (the run exits 4). */
function stopAccount(rec, at, u) {
  rec.result = u.outcome;
  rec.stopped = { at, outcome: u.outcome, call: u.call };
}

const stoppedReason = (u) => `account check ${u.outcome}; account stopped, never retried`;

// ------------------------------------------------------------------ categories, lists (G0-7, m-11)

async function loadCategories(ctx, acct, mem) {
  const out = {};
  for (const kind of KINDS) {
    const r = await dataApi(
      ctx,
      acct,
      'categories',
      `get_${kind}_categories`,
      {},
      LIMITS.timeouts.categories,
      LIMITS.bytes.categories,
    );
    const arr = Array.isArray(r.json) ? r.json : null;
    out[kind] = { ...r.meta, count: arr ? arr.length : null };
    mem.cats[kind] = arr
      ? arr.map((c) => ({
          id: String(c && c.category_id),
          name: String((c && c.category_name) || ''),
        }))
      : null;
    mem.adultCats[kind] = new Set(
      arr
        ? arr
            .filter((c) => c && ADULT.test(String(c.category_name || '')))
            .map((c) => String(c.category_id))
        : [],
    );
    mem.catIds[kind] = arr ? new Set(arr.map((c) => String(c && c.category_id))) : null;
  }
  return out;
}

function g07(mem) {
  if (KINDS.every((k) => !mem.cats[k])) return notRun('no category list loaded');
  const out = {
    status: 'done',
    ruleSet: 'throwaway copy of the ADR-0019 rule kinds (tools/provider-probe/lib/classifier.mjs)',
  };
  for (const kind of KINDS)
    out[kind] = mem.cats[kind]
      ? classifySection(
          mem.cats[kind].map((c) => c.name),
          kind,
        )
      : null;
  return out;
}

async function loadFullLists(ctx, acct, mem, perCategory) {
  const out = { status: 'done' };
  for (const kind of KINDS) {
    const r = await dataApi(
      ctx,
      acct,
      'm-11',
      LIST_ACTION[kind],
      {},
      LIMITS.timeouts.fullList,
      LIMITS.bytes.fullList,
    );
    if (!Array.isArray(r.json)) {
      out[kind] = { call: r.meta, measured: false };
      continue;
    }
    const m = measureList(r.text, r.json);
    perCategory[kind] = m.perCategory;
    out[kind] = { call: r.meta, measured: true, ...m.summary };
    if (kind === 'vod') out[kind].containerExtensions = countExtensions(r.json);
    // in memory only: ids and names for G0-9, and candidates for G0-4/6/8
    const idMap = new Map();
    const keep = [];
    for (const it of r.json) {
      const id = it && it[ID_FIELD[kind]];
      if (id === undefined || id === null) continue;
      idMap.set(String(id), String(it.name || ''));
      if (
        keep.length < 400 &&
        SAFE_ID.test(String(id)) &&
        !isAdult(it, mem.adultCats[kind] || new Set())
      )
        keep.push(it);
    }
    mem.ids[kind] = idMap;
    mem.items[kind] = keep;
    ctx.progress(
      `${acct.label}: ${kind} list ${r.json.length} items, ${m.summary.totalBytes} bytes`,
    );
  }
  if (KINDS.every((k) => !out[k].measured)) out.status = 'failed';
  return out;
}

/** Fetches the largest category of each kind by category_id, to confirm its size. */
async function confirmLargest(ctx, acct, m11) {
  for (const kind of KINDS) {
    const L = m11[kind] && m11[kind].largestByBytes;
    if (!L) continue;
    const r = await dataApi(
      ctx,
      acct,
      'm-11 largest category',
      LIST_ACTION[kind],
      { category_id: L.categoryId },
      LIMITS.timeouts.contents,
      LIMITS.bytes.contents,
    );
    m11[kind].largestFetchedByCategoryId = {
      categoryId: L.categoryId,
      status: r.meta.status,
      ms: r.meta.ms,
      bytes: r.meta.bytes,
      items: Array.isArray(r.json) ? r.json.length : null,
      error: r.meta.error,
    };
  }
}

// ------------------------------------------------------------------ G0-6, G0-8

const isControl = (c) => {
  const k = c.charCodeAt(0);
  return (k < 0x20 && k !== 0x09 && k !== 0x0a && k !== 0x0d) || k === 0x7f;
};

/**
 * G0-6 facts from one get_short_epg answer. `works` is null when the answer holds no
 * listing (nothing to judge). A title is base64 only if it has the shape, decodes to
 * UTF-8 text without control characters, and encodes back to the same string; a plain
 * word such as "News" has the shape but not the rest.
 */
export function epgFacts(meta, json) {
  const L = json && Array.isArray(json.epg_listings) ? json.epg_listings : null;
  const first = L ? L.find((x) => x && typeof x.title === 'string' && x.title !== '') : null;
  const t = first ? first.title : null;
  const looks = t !== null && t.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(t);
  let decodes = null;
  if (looks) {
    const text = Buffer.from(t, 'base64').toString('utf8');
    decodes =
      !text.includes('\uFFFD') &&
      ![...text].some(isControl) &&
      Buffer.from(text, 'utf8').toString('base64') === t;
  }
  const answered = !meta.error && meta.status === 200;
  return {
    works: answered && L ? (L.length ? true : null) : false,
    listings: L ? L.length : null,
    titleLooksBase64: t === null ? null : looks,
    titleDecodesAsUtf8: decodes,
    titleIsBase64: t === null ? null : Boolean(looks && decodes),
  };
}

async function g06(ctx, acct, mem) {
  const live = mem.items.live || [];
  const ch = live.find((x) => has(x.epg_channel_id)) || live[0];
  if (!ch) return notRun('no live channel in the list');
  const r = await dataApi(
    ctx,
    acct,
    'G0-6',
    'get_short_epg',
    { stream_id: ch.stream_id, limit: 2 },
    LIMITS.timeouts.epg,
    LIMITS.bytes.epg,
  );
  return {
    status: 'done',
    call: r.meta,
    channelHadEpgId: has(ch.epg_channel_id),
    ...epgFacts(r.meta, r.json),
  };
}

function codecFacts(info) {
  const v = info && typeof info.video === 'object' && info.video ? info.video : null;
  const a = info && typeof info.audio === 'object' && info.audio ? info.audio : null;
  return {
    hasInfo: Boolean(info && typeof info === 'object'),
    videoCodecPresent: Boolean(v && has(v.codec_name)),
    audioCodecPresent: Boolean(a && has(a.codec_name)),
    videoCodec: v ? safeCodec(v.codec_name) : null,
    audioCodec: a ? safeCodec(a.codec_name) : null,
    videoDimensionsPresent: Boolean(v && has(v.width) && has(v.height)),
    audioChannelsPresent: Boolean(a && has(a.channels)),
    bitratePresent: Boolean(info && has(info.bitrate)),
    durationPresent: Boolean(info && (has(info.duration_secs) || has(info.duration))),
  };
}

async function g08(ctx, acct, mem) {
  const vod = mem.items.vod || [];
  const picks = [];
  for (const ext of ['mp4', 'mkv', null]) {
    const it = vod.find(
      (x) =>
        !picks.includes(x) && (ext ? String(x.container_extension).toLowerCase() === ext : true),
    );
    if (it && picks.length < 3) picks.push(it);
  }
  const series = (mem.items.series || [])[0];
  if (!picks.length && !series) return notRun('no film or series in the lists');
  const out = { status: 'done', vod: [], series: null };
  for (const it of picks) {
    const r = await dataApi(
      ctx,
      acct,
      'G0-8',
      'get_vod_info',
      { vod_id: it.stream_id },
      LIMITS.timeouts.info,
      LIMITS.bytes.info,
    );
    const ext = String(it.container_extension || '').toLowerCase();
    out.vod.push({
      call: r.meta,
      container: /^[a-z0-9]{1,5}$/.test(ext) ? ext : null,
      hasMovieData: Boolean(r.json && r.json.movie_data),
      ...codecFacts(r.json && r.json.info),
    });
  }
  if (series) {
    const r = await dataApi(
      ctx,
      acct,
      'G0-8',
      'get_series_info',
      { series_id: series.series_id },
      LIMITS.timeouts.info,
      LIMITS.bytes.info,
    );
    const eps =
      r.json && r.json.episodes && typeof r.json.episodes === 'object'
        ? Object.values(r.json.episodes).flat()
        : [];
    const first = eps.find((e) => e && typeof e === 'object');
    out.series = {
      call: r.meta,
      seasons: r.json && Array.isArray(r.json.seasons) ? r.json.seasons.length : null,
      episodes: eps.length,
      episodesWithContainer: eps.filter((e) => e && has(e.container_extension)).length,
      firstEpisode: first ? codecFacts(first.info) : null,
    };
  }
  const v = out.vod.filter((x) => x.call.status === 200);
  out.codecDetailsFilled = v.length
    ? v.every((x) => x.videoCodecPresent && x.audioCodecPresent)
      ? 'all'
      : v.some((x) => x.videoCodecPresent || x.audioCodecPresent)
        ? 'some'
        : 'none'
    : null;
  return out;
}

// ------------------------------------------------------------------ G0-4: CORS on the stream chain

/**
 * Follows one request by hand: each hop is its own request, closed before the next. Like a
 * browser, it sends the app's Origin, and "null" after a redirect to another origin.
 */
async function followStream(ctx, acct, url, { firstStep, range = false, hold = false }) {
  const steps = [];
  let current = url;
  let origin = PROBE_ORIGIN;
  let last = null;
  for (let hop = 0; hop <= LIMITS.maxStreamHops; hop++) {
    const r = await requestStream(ctx.net, current, {
      base: acct.secret.parsed,
      range,
      hold,
      origin,
    });
    r.record.step = hop === 0 ? firstStep : `${firstStep}:redirect-target-${hop}`;
    steps.push(r.record);
    last = { ...r, url: current };
    if (isRedirect(r.record.status) && r.location && hop < LIMITS.maxStreamHops) {
      origin = nextOrigin(origin, current, r.location);
      current = r.location;
      continue;
    }
    break;
  }
  return { steps, last, initialUrl: url };
}

function playlistNext(text, against) {
  const lines = String(text)
    .split(/\r?\n/)
    .map((l) => l.trim());
  const master = lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'));
  const uri = lines.find((l) => l && !l.startsWith('#'));
  return { master, next: uri ? resolveUrl(uri, against) : null };
}

const reached = (s) => Boolean(s) && !s.error && s.status >= 200 && s.status < 300;
/** One hop: true/false when it answered (2xx, or a redirect), null otherwise. */
const cors = (s) => (s && (reached(s) || isRedirect(s.status)) ? corsAllows(s) : null);

/**
 * The G0-4 verdict on a chain of hops, in order. false at the first hop whose answer a
 * browser would block (a redirect included: browsers run the CORS check on redirect
 * responses); null when a hop failed or was refused before that, or when the chain
 * stopped before its end (nothing can be said); true only when every hop answered and
 * allows the app (ACAO "*" or the Origin sent).
 */
export function corsVerdict(steps, complete) {
  for (const s of steps) {
    if (isRedirect(s.status) || reached(s)) {
      if (!corsAllows(s)) return { value: false, at: s.step };
      continue;
    }
    return { value: null, at: s.step };
  }
  return complete ? { value: true, at: null } : { value: null, at: 'chain ended early' };
}

/** Why a hop ended a walk without a 2xx answer. Fixed words, a status and an error code. */
function hopEnd(s) {
  if (s.error) return `failed (${s.error})`;
  if (s.status >= 400) return `refused (HTTP ${s.status})`;
  if (isRedirect(s.status))
    return s.location && s.location.present
      ? `redirect not followed (HTTP ${s.status}: too many hops, or a Location that does not resolve)`
      : `redirect without Location (HTTP ${s.status})`;
  return `unexpected HTTP ${s.status}`;
}

/**
 * The hls.js route for one live channel, shared by G0-4 and the second stream (GA-7):
 * the .m3u8 URL through its redirects; when that answer is a master playlist, its first
 * variant as a new request (hls.js sends the app's Origin again); then the first segment
 * of the media playlist. Each request is followed through its own redirects and closed
 * before the next. No Range: hls.js sends none, and in a browser it would make the request
 * non-simple (a preflight); the 64 KiB cap is the read-and-abort.
 * `stop` is null only when a segment answered 2xx with bytes; otherwise it names the last
 * step and why the walk ended there.
 */
async function walkLive(ctx, acct, url, names) {
  const steps = [];
  const follow = async (u, firstStep) => {
    const c = await followStream(ctx, acct, u, { firstStep });
    steps.push(...c.steps);
    return c;
  };
  const stopAt = (reason) => ({ at: steps[steps.length - 1].step, reason });
  let playlist = null;
  let segment = null;
  let stop = null;
  const first = await follow(url, names.playlist);
  if (!reached(first.last.record)) stop = stopAt(hopEnd(first.last.record));
  else {
    playlist = first.last;
    let p = playlist.text ? playlistNext(playlist.text, playlist.url) : null;
    if (!p) stop = stopAt('the answer is not a playlist');
    else if (p.master) {
      if (!p.next) stop = stopAt('a master playlist with no variant to follow');
      else {
        const v = await follow(p.next, names.variant);
        playlist = reached(v.last.record) ? v.last : null;
        if (!playlist) stop = stopAt(hopEnd(v.last.record));
        else if (!playlist.text) stop = stopAt('the variant answer is not a playlist');
        else {
          p = playlistNext(playlist.text, playlist.url);
          if (p.master) stop = stopAt('the variant is a master playlist again');
        }
      }
    }
    if (!stop) {
      if (!p.next) stop = stopAt('the playlist lists no segment to follow');
      else {
        segment = await follow(p.next, names.segment);
        const r = segment.last.record;
        if (!reached(r)) stop = stopAt(hopEnd(r));
        else if (!(r.bytes > 0)) stop = stopAt('the segment answered with no bytes');
      }
    }
  }
  return { steps, playlist, segment, stop };
}

async function liveChain(ctx, acct, live) {
  const { steps, playlist, segment } = await walkLive(
    ctx,
    acct,
    streamUrl(acct, 'live', live.stream_id, 'm3u8'),
    { playlist: 'live-m3u8', variant: 'variant-playlist', segment: 'segment' },
  );
  const verdict = corsVerdict(steps, Boolean(segment && reached(segment.last.record)));
  const redirects = steps.filter((x) => isRedirect(x.status));
  const first = steps[0];
  return {
    steps,
    redirected: isRedirect(first.status),
    redirectTargetScheme: first.location ? first.location.scheme : null,
    redirectTargetSameHost: first.location ? first.location.sameHostAsRequest : null,
    corsOnRedirect: redirects.length ? redirects.every(corsAllows) : null,
    corsOnPlaylist: playlist ? cors(playlist.record) : null,
    corsOnSegment: segment ? cors(segment.last.record) : null,
    corsAllHops: verdict.value,
    corsVerdictAt: verdict.at,
    segmentSameHostAsPlaylist:
      segment && playlist ? segment.steps[0].host === playlist.record.host : null,
  };
}

async function g04(ctx, acct, mem, rec) {
  const live = (mem.items.live || [])[0];
  const vod =
    (mem.items.vod || []).find((x) => String(x.container_extension).toLowerCase() === 'mp4') ||
    (mem.items.vod || [])[0];
  if (!live && !vod) return notRun('no live channel or film in the lists');
  const out = { status: 'done', live: null, movie: null };
  if (live) out.live = await liveChain(ctx, acct, live);
  if (vod) {
    let go = true;
    if (live) {
      // The live session may still hold the account's one slot, and the film chain would
      // then measure a refusal. Check; if busy, wait once (03 §6.2: at least 30 s between
      // status refreshes) and check again; still busy: skip the film chain.
      const seen = [];
      for (let i = 0; i < 2; i++) {
        if (i) await ctx.sleep(ctx.timing.slotRecheckMs);
        const u = await accountCheck(ctx, acct);
        if (u.outcome !== 'ok') {
          stopAccount(rec, 'G0-4 account check before the film chain', u);
          out.movie = notRun(stoppedReason(u));
          go = false;
          break;
        }
        seen.push(u.info.activeCons);
        if (!(u.info.activeCons > 0)) break;
      }
      out.activeConsBeforeMovie = seen;
      if (go && seen[seen.length - 1] > 0) {
        out.movie = notRun(
          `active_cons stayed ${seen[seen.length - 1]} after the live chain; the film chain would meet a busy slot`,
        );
        go = false;
      }
    }
    if (go) {
      const ext = String(vod.container_extension || 'mp4').toLowerCase();
      const chain = await followStream(
        ctx,
        acct,
        streamUrl(acct, 'vod', vod.stream_id, /^[a-z0-9]{1,5}$/.test(ext) ? ext : 'mp4'),
        { firstStep: 'movie', range: true },
      );
      const first = chain.steps[0];
      const target = chain.last.record;
      out.movie = {
        steps: chain.steps,
        redirected: isRedirect(first.status),
        redirectTargetScheme: first.location ? first.location.scheme : null,
        corsOnTarget: cors(target),
        rangeAnswered206: target.status === 206,
        acceptRangesBytes: target.acceptRanges,
      };
    }
  }
  // The headline is the hls.js chain (PRD G0-4: the m3u8, its 302 target and a segment).
  out.corsHeadersPresent = out.live ? out.live.corsAllHops : null;
  out.corsVerdictAt = out.live ? out.live.corsVerdictAt : null;
  return out;
}

// ------------------------------------------------------------------ G0-9
// Per kind (live, vod, series) and pair of accounts:
//   sameCatalogue         strict: the same ids on both sides, the same name on every id
//   idsStableOnCommonIds  every id both accounts have names the same item (favourites
//                         survive a replacement account even if the packages differ);
//                         with no shared id: true when both lists are empty, null when
//                         only one is, false when both have ids
// Each is true, false, or null when a list is missing (not loaded, too big, not an array).
// A pair combines its kinds and the headline combines the pairs the same way: false if any
// is false, true only if every one is true, null otherwise. The headline
// streamIdsIdentical (PRD G0-9, U4) is the strict sameCatalogue.

/** Three-valued AND: false if any is false, true only if all are true, else null. */
export function allTrue(values) {
  if (values.some((v) => v === false)) return false;
  return values.length > 0 && values.every((v) => v === true) ? true : null;
}

function compareIds(a, b) {
  const out = {};
  for (const kind of KINDS) {
    const A = a.ids[kind];
    const B = b.ids[kind];
    if (!A || !B) {
      out[kind] = null;
      continue;
    }
    let common = 0;
    let sameName = 0;
    for (const [id, name] of A) {
      if (B.has(id)) {
        common++;
        if (B.get(id) === name) sameName++;
      }
    }
    const ca = a.catIds[kind];
    const cb = b.catIds[kind];
    const r = {
      idsA: A.size,
      idsB: B.size,
      common,
      onlyA: A.size - common,
      onlyB: B.size - common,
      sameNameOnCommonIds: sameName,
      categoryIdsIdentical:
        ca && cb ? ca.size === cb.size && [...ca].every((x) => cb.has(x)) : null,
    };
    r.sameCatalogue = r.onlyA === 0 && r.onlyB === 0 && sameName === common;
    // No shared id: true when both lists are empty, null when only one is (that package
    // lacks the kind: no evidence either way), false when both have ids and none is shared.
    r.idsStableOnCommonIds =
      common > 0
        ? sameName === common
        : A.size === 0 && B.size === 0
          ? true
          : A.size === 0 || B.size === 0
            ? null
            : false;
    out[kind] = r;
  }
  const per = (key) => KINDS.map((k) => (out[k] ? out[k][key] : null));
  out.sameCatalogue = allTrue(per('sameCatalogue'));
  out.idsStableOnCommonIds = allTrue(per('idsStableOnCommonIds'));
  out.streamIdsIdentical = out.sameCatalogue;
  return out;
}

/**
 * @param {{panel:string, accounts:number[]}[]} panels
 * @param {Map<number, object>} memByAccount
 * @param {Set<number>} okAccounts
 * @param {Map<number, string>} [userBy] user names (in memory only): an account is never
 *   paired with another account of the same user name
 */
export function g09(panels, memByAccount, okAccounts, userBy = new Map()) {
  const results = [];
  const skippedSameUser = [];
  for (const p of panels) {
    const ready = [];
    for (const n of p.accounts) {
      if (!okAccounts.has(n) || !memByAccount.get(n) || !memByAccount.get(n).ids.vod) continue;
      const u = userBy.get(n);
      const twin = ready.find((m) => u !== undefined && userBy.get(m) === u);
      if (twin !== undefined) skippedSameUser.push(`account-${n}`);
      else ready.push(n);
    }
    if (ready.length < 2) continue;
    const [first, ...rest] = ready;
    for (const other of rest) {
      results.push({
        panel: p.panel,
        accounts: [`account-${first}`, `account-${other}`],
        ...compareIds(memByAccount.get(first), memByAccount.get(other)),
      });
    }
  }
  const skipped = skippedSameUser.length ? { skippedSameUserName: skippedSameUser } : {};
  if (!results.length)
    return {
      ...notRun(
        'no two complete accounts with different user names on the same panel with loaded lists',
      ),
      ...skipped,
    };
  return {
    status: 'done',
    headline:
      'streamIdsIdentical is sameCatalogue (strict); idsStableOnCommonIds is reported next to it',
    pairs: results,
    streamIdsIdentical: allTrue(results.map((r) => r.sameCatalogue)),
    idsStableOnCommonIds: allTrue(results.map((r) => r.idsStableOnCommonIds)),
    ...skipped,
  };
}

// ------------------------------------------------------------------ default run
// G0-4, G0-6 and G0-8 are panel features: they run once per panel, on its first account
// that logged in and loaded lists. Login, categories, G0-7 and m-11 run per account.

export function newMem() {
  return { cats: {}, adultCats: {}, catIds: {}, ids: {}, items: {} };
}

const DEFAULT_IDS = ['G0-13', 'G0-7', 'm-11', 'G0-6', 'G0-8', 'G0-4'];

export async function defaultRun(ctx, acct, mem, perCategory) {
  const rec = {
    account: acct.label,
    panel: acct.panel,
    result: null,
    login: null,
    userInfo: null,
    categories: null,
    checks: {},
  };
  const l = await login(ctx, acct);
  rec.login = l.call;
  rec.result = l.outcome;
  progressLogin(ctx, acct, l);
  if (l.info) rec.userInfo = l.info;
  if (l.outcome !== 'ok') {
    for (const id of DEFAULT_IDS) rec.checks[id] = notRun(`login ${l.outcome}; never retried`);
    return rec;
  }
  rec.checks['G0-13'] = {
    status: 'done',
    activeConsPresent: l.info.hasActiveCons,
    activeCons: l.info.activeCons,
    maxConnections: l.info.maxConnections,
  };
  try {
    await defaultChecks(ctx, acct, mem, perCategory, rec);
  } catch (e) {
    stopOnApi(rec, e, DEFAULT_IDS);
  }
  return rec;
}

async function defaultChecks(ctx, acct, mem, perCategory, rec) {
  rec.categories = await loadCategories(ctx, acct, mem);
  rec.checks['G0-7'] = g07(mem);
  const m11 = await loadFullLists(ctx, acct, mem, perCategory);
  if (m11.status === 'done') await confirmLargest(ctx, acct, m11);
  rec.checks['m-11'] = m11;

  const done = ctx.panelDone.get(acct.panel) || new Set();
  ctx.panelDone.set(acct.panel, done);
  const covered = (id) =>
    notRun(`covered by ${ctx.panelBy.get(`${acct.panel}|${id}`)} (same panel)`);
  if (done.has('G0-6')) rec.checks['G0-6'] = covered('G0-6');
  else {
    rec.checks['G0-6'] = await g06(ctx, acct, mem);
    if (rec.checks['G0-6'].status === 'done') markPanel(ctx, acct, 'G0-6');
  }
  if (done.has('G0-8')) rec.checks['G0-8'] = covered('G0-8');
  else {
    rec.checks['G0-8'] = await g08(ctx, acct, mem);
    if (rec.checks['G0-8'].status === 'done') markPanel(ctx, acct, 'G0-8');
  }
  if (done.has('G0-4')) rec.checks['G0-4'] = covered('G0-4');
  else {
    // A fresh account check first: never take the connection from a device that streams.
    const u = await accountCheck(ctx, acct);
    if (u.outcome !== 'ok') {
      stopAccount(rec, 'G0-4 account check before the stream test', u);
      rec.checks['G0-4'] = { ...notRun(stoppedReason(u)), call: u.call };
    } else if (u.info.activeCons !== null && u.info.activeCons > 0)
      rec.checks['G0-4'] = notRun(
        `the account had ${u.info.activeCons} active connection(s); a device may be streaming`,
      );
    else {
      rec.checks['G0-4'] = await g04(ctx, acct, mem, rec);
      if (u.info.activeCons === null) rec.checks['G0-4'].activeConsUnknownBeforeStreams = true;
      if (rec.checks['G0-4'].status === 'done') markPanel(ctx, acct, 'G0-4');
    }
  }
  return rec;
}

function progressLogin(ctx, acct, l) {
  ctx.progress(
    `${acct.label}: login ${l.outcome} (status ${l.call.status || l.call.error}, ${l.call.ms} ms)`,
  );
}

function markPanel(ctx, acct, id) {
  ctx.panelDone.get(acct.panel).add(id);
  ctx.panelBy.set(`${acct.panel}|${id}`, acct.label);
}

// ------------------------------------------------------------------ --g0-14 (laptop side)

export async function g014Run(ctx, acct) {
  const rec = {
    account: acct.label,
    panel: acct.panel,
    result: null,
    login: null,
    userInfo: null,
    checks: {},
  };
  const l = await login(ctx, acct);
  rec.login = l.call;
  rec.result = l.outcome;
  progressLogin(ctx, acct, l);
  if (l.info) rec.userInfo = l.info;
  if (l.outcome !== 'ok') {
    rec.checks['G0-14'] = notRun(`login ${l.outcome}; never retried`);
    return rec;
  }
  const t0 = ctx.now();
  let cats;
  try {
    cats = await dataApi(
      ctx,
      acct,
      'G0-14',
      'get_live_categories',
      {},
      LIMITS.timeouts.categories,
      LIMITS.bytes.categories,
    );
  } catch (e) {
    // refused: no second account check
    rec.checks['G0-14'] = { status: 'stopped', reason: stopOnApi(rec, e, []), side: 'laptop' };
    return rec;
  }
  const u2 = await accountCheck(ctx, acct);
  if (u2.outcome !== 'ok') stopAccount(rec, 'G0-14 second account check', u2);
  const before = l.info.activeCons;
  const after = u2.outcome === 'ok' ? u2.info.activeCons : null;
  rec.checks['G0-14'] = {
    status: u2.outcome === 'ok' ? 'done' : 'stopped',
    ...(u2.outcome === 'ok' ? {} : { reason: stoppedReason(u2) }),
    side: 'laptop',
    activeConsPresent: l.info.hasActiveCons,
    activeConsBefore: before,
    activeConsAfter: after,
    deviceStreamSeenAtStart: before === null ? null : before >= 1,
    categoryListCall: cats.meta,
    categoryCount: Array.isArray(cats.json) ? cats.json.length : null,
    secondUserInfoCall: u2.call,
    countIncreasedDuringCalls: before === null || after === null ? null : after > before,
    msFromFirstCallToLast: ctx.now() - t0,
    deviceSide: 'the owner answers on the device whether the picture kept moving (GZ-05)',
  };
  return rec;
}

// ------------------------------------------------------------------ --second-stream (G0-5, GA-7)

async function pickTwoLive(ctx, acct) {
  const cats = await dataApi(
    ctx,
    acct,
    'G0-5 channel pick',
    'get_live_categories',
    {},
    LIMITS.timeouts.categories,
    LIMITS.bytes.categories,
  );
  const list = Array.isArray(cats.json)
    ? cats.json.filter((c) => c && !ADULT.test(String(c.category_name || '')))
    : [];
  const ids = [];
  for (const c of list.slice(0, 3)) {
    const r = await dataApi(
      ctx,
      acct,
      'G0-5 channel pick',
      'get_live_streams',
      { category_id: c.category_id },
      LIMITS.timeouts.contents,
      LIMITS.bytes.pickList,
    );
    for (const it of Array.isArray(r.json) ? r.json : []) {
      if (
        ids.length < 2 &&
        SAFE_ID.test(String(it && it.stream_id)) &&
        !isAdult(it, new Set()) &&
        !ids.includes(String(it.stream_id))
      )
        ids.push(String(it.stream_id));
    }
    if (ids.length >= 2) break;
  }
  return ids;
}

/**
 * The verdict on stream B from its walk: false when a hop was refused (HTTP >= 400 or an
 * error), true only when B reached a segment that answered 2xx with bytes, null (unknown)
 * otherwise, with the step and the reason the walk ended there.
 */
export function secondStreamVerdict(walk) {
  const refused = walk.steps.find((s) => s.error || s.status >= 400) || null;
  const allowed = refused ? false : walk.stop ? null : true;
  return {
    allowed,
    refused,
    unknownBecause: allowed === null ? walk.stop.reason : null,
    chainStoppedAt: allowed === null ? walk.stop.at : null,
  };
}

/** Stream B, the hls.js route (the same walk as G0-4), while A plays. */
async function secondStream(ctx, acct, id, held, g05, rec) {
  const walk = await walkLive(ctx, acct, streamUrl(acct, 'live', id, 'm3u8'), {
    playlist: 'second-m3u8',
    variant: 'second-variant',
    segment: 'second-segment',
  });
  const v = secondStreamVerdict(walk);
  rec.checks['GA-7'] = {
    status: 'done',
    steps: walk.steps,
    secondStreamRefused: v.allowed === null ? null : !v.allowed,
    refusedAtStep: v.refused ? v.refused.step : null,
    httpStatusSeenByHlsJs: v.refused ? v.refused.status || null : null,
    refusalError: v.refused ? v.refused.error || null : null,
    reachedSegmentWithBytes: !walk.stop,
    unknownBecause: v.unknownBecause,
    chainStoppedAt: v.chainStoppedAt,
    videoElementSide:
      'the MediaError code comes from the device probe (GZ-05), not from the laptop',
  };
  g05.secondStreamAllowed = v.allowed;
  if (v.allowed === null)
    g05.secondStreamUnknownBecause = `${v.unknownBecause} (at ${v.chainStoppedAt})`;
  // readMore never throws: a reset of A comes back as an error code
  const after = await held.readMore(16 * 1024, ctx.timing.stillFlowingTimeoutMs);
  g05.firstStreamAfterSecond = {
    gotBytes: after.bytes > 0,
    ended: after.ended,
    stalled: after.timedOut,
    error: after.error || null,
  };
}

export async function secondStreamRun(ctx, acct) {
  const T = ctx.timing;
  const rec = {
    account: acct.label,
    panel: acct.panel,
    result: null,
    login: null,
    userInfo: null,
    checks: {},
  };
  const l = await login(ctx, acct);
  rec.login = l.call;
  rec.result = l.outcome;
  progressLogin(ctx, acct, l);
  if (l.info) rec.userInfo = l.info;
  if (l.outcome !== 'ok') {
    rec.checks['G0-5'] = notRun(`login ${l.outcome}; never retried`);
    rec.checks['GA-7'] = notRun(`login ${l.outcome}; never retried`);
    return rec;
  }
  if (l.info.activeCons !== null && l.info.activeCons > 0) {
    const r = notRun(
      `the account had ${l.info.activeCons} active connection(s); run it when no device streams`,
    );
    rec.checks['G0-5'] = r;
    rec.checks['GA-7'] = r;
    return rec;
  }
  let ids;
  try {
    ids = await pickTwoLive(ctx, acct);
  } catch (e) {
    // refused before any stream: nothing is opened
    stopOnApi(rec, e, ['G0-5', 'GA-7']);
    return rec;
  }
  if (ids.length < 2) {
    rec.checks['G0-5'] = notRun('fewer than two live channels found in the first categories');
    rec.checks['GA-7'] = rec.checks['G0-5'];
    return rec;
  }

  // Stream A: a live .ts stream, held open (the deliberate exception).
  const a = await followStream(ctx, acct, streamUrl(acct, 'live', ids[0], 'ts'), {
    firstStep: 'first-stream',
    range: false,
    hold: true,
  });
  const held = a.last.held;
  const aOpenedAt = ctx.now();
  const tokenUrl = a.last.url; // memory only
  const g05 = {
    status: 'done',
    activeConsReported: l.info.hasActiveCons,
    firstStream: { steps: a.steps, playing: Boolean(held) },
  };
  if (!held) {
    rec.checks['G0-5'] = { ...g05, status: 'failed', reason: 'the first stream did not start' };
    rec.checks['GA-7'] = notRun('the first stream did not start');
    return rec;
  }
  let stop = null;
  try {
    const during = await accountCheck(ctx, acct);
    if (during.outcome === 'ok') {
      g05.activeConsWhileFirstPlays = during.info.activeCons;
      await secondStream(ctx, acct, ids[1], held, g05, rec);
    } else stop = during; // refused or failed while A plays: B is never started
  } finally {
    await held.close();
  }
  if (stop) {
    stopAccount(rec, 'G0-5 account check while the first stream played', stop);
    rec.checks['GA-7'] = notRun(`${stoppedReason(stop)}; the second stream was not started`);
    rec.checks['G0-5'] = { ...g05, status: 'stopped', reason: stoppedReason(stop) };
    return rec;
  }
  const closedAt = ctx.now();

  // How long the slot stays busy: user_info samples until active_cons is 0.
  // Every sample is an account check: the first one that is refused or fails stops the
  // account (no more samples, no token request).
  const busy = {
    method: 'user_info active_cons samples',
    samples: 0,
    msUntilZero: null,
    endedBy: null,
    maxWaitMs: T.busyMaxMs,
    sampleEveryMs: T.pollMs,
  };
  let busyStop = null;
  if (l.info.hasActiveCons) {
    for (;;) {
      if (ctx.now() - closedAt > T.busyMaxMs) {
        busy.endedBy = 'max wait';
        break;
      }
      const u = await accountCheck(ctx, acct);
      busy.samples++;
      if (u.outcome !== 'ok') {
        busy.endedBy = `account check ${u.outcome}`;
        busyStop = u;
        break;
      }
      if (u.info.activeCons === null) {
        busy.endedBy = 'active_cons missing';
        break;
      }
      if (u.info.activeCons === 0) {
        busy.msUntilZero = ctx.now() - closedAt;
        busy.endedBy = 'zero';
        break;
      }
      await ctx.sleep(T.pollMs);
    }
  } else busy.method = 'not measured: user_info has no active_cons';
  g05.slotBusyAfterStop = busy;
  if (busyStop) {
    stopAccount(rec, 'G0-5 busy-slot sample', busyStop);
    g05.tokenReuse = notRun(stoppedReason(busyStop));
    rec.checks['G0-5'] = { ...g05, status: 'stopped', reason: stoppedReason(busyStop) };
    return rec;
  }

  // One request to the first stream's token URL once it is tokenAgeMs old (default 300 s,
  // the 5 min of US-46 AC2; --token-age-s): a single sample (still accepted at that age or
  // not), not a lifetime.
  const wait = aOpenedAt + T.tokenAgeMs - ctx.now();
  if (wait > 0) await ctx.sleep(wait);
  if (tokenUrl && tokenUrl !== a.initialUrl) {
    const ageMs = ctx.now() - aOpenedAt;
    const t = await requestStream(ctx.net, tokenUrl, { base: acct.secret.parsed });
    t.record.step = 'first-token-again';
    g05.tokenReuse = {
      ageMs,
      targetAgeMs: T.tokenAgeMs,
      record: t.record,
      accepted: t.record.status >= 200 && t.record.status < 300,
      slotFreeConfirmed: busy.msUntilZero !== null,
    };
  } else {
    g05.tokenReuse = notRun('the first stream was not redirected to a token URL');
  }
  rec.checks['G0-5'] = g05;
  return rec;
}
