// Connection discipline for the provider probe.
// - Gate: one request at a time, never two in parallel, with a pause between requests.
// - StreamTracker: at most one stream connection open (two only for --second-stream).
// - No retries: a request runs once; following a redirect by hand is the only repeat.
// - Every stream request uses redirect: 'manual', reads at most 64 KiB, and is closed
//   (AbortController) before the next request starts.

/** Limits. Timeouts are docs/03 §6.2 (request policies); see README "Limits". */
export const LIMITS = Object.freeze({
  // docs/03 §6.2 has no numeric spacing (only "4 at a time" per provider); the probe runs
  // one at a time and waits this long after each request ends.
  spacingMs: 500,
  timeouts: Object.freeze({
    account: 10_000, // account check, user_info
    categories: 10_000, // category lists
    contents: 30_000, // category contents (one category_id)
    info: 10_000, // get_vod_info, get_series_info
    epg: 5_000, // get_short_epg
    stream: 15_000, // stream start
    fullList: 120_000, // unfiltered list: never requested by a device; laptop-only limit
  }),
  bytes: Object.freeze({
    account: 1 << 20,
    categories: 8 << 20,
    contents: 64 << 20,
    fullList: 64 << 20,
    pickList: 4_000_000, // a list read only to pick channels: the TV profile's start value
    info: 4 << 20,
    epg: 1 << 20,
    stream: 64 * 1024, // first 64 KiB of any stream response, never more
  }),
  maxApiRedirects: 3,
  maxStreamHops: 3,
  // G0-4: wait before re-checking active_cons when the live chain still holds the slot.
  // docs/03 §6.2: status refreshes are at least 30 s apart per account.
  slotRecheckMs: 30_000,
  secondStream: Object.freeze({
    heldFirstBytes: 32 * 1024,
    stillFlowingTimeoutMs: 3_000,
    pollMs: 5_000,
    busyMaxMs: 90_000,
    // G0-5 token sample: US-46 AC2 reloads after a pause of more than 5 min, so the sample
    // is taken at 5 min by default. --token-age-s sets it (30 to 900 s, lib/args.mjs).
    tokenAgeMs: 300_000,
  }),
});

/** Short waits for the mock server; only accepted when every account is on loopback. */
export const TEST_TIMING = Object.freeze({
  spacingMs: 20,
  slotRecheckMs: 300,
  stillFlowingTimeoutMs: 1_000,
  pollMs: 50,
  busyMaxMs: 3_000,
  tokenAgeMs: 200,
});

/** The Origin sent on stream requests: the app's tailnet origin (OD-07). Never output. */
export const PROBE_ORIGIN = 'http://salon';
/** What a browser sends as Origin after a cross-origin redirect (Fetch: tainted origin). */
export const NULL_ORIGIN = 'null';

function originOf(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host.toLowerCase()}`;
  } catch {
    return null;
  }
}

/**
 * The Origin for the next hop of one request: a redirect to another origin taints it, and
 * a browser then sends "null" for the rest of that request's redirect chain. A new request
 * (a playlist URI, a segment) starts again from PROBE_ORIGIN.
 */
export function nextOrigin(sent, fromUrl, toUrl) {
  if (sent === NULL_ORIGIN) return NULL_ORIGIN;
  const a = originOf(fromUrl);
  return a && a === originOf(toUrl) ? sent : NULL_ORIGIN;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Gate {
  constructor({ spacingMs = LIMITS.spacingMs, clock = Date.now, wait = sleep } = {}) {
    this.spacingMs = spacingMs;
    this.clock = clock;
    this.wait = wait;
    this.tail = Promise.resolve();
    this.lastEnd = -Infinity;
    this.active = 0;
    this.maxActive = 0;
    this.count = 0;
  }

  /** Runs fn after every earlier run has finished and the pause has passed. */
  run(fn) {
    const p = this.tail.then(async () => {
      const left = this.lastEnd + this.spacingMs - this.clock();
      if (left > 0) await this.wait(left);
      this.active++;
      this.count++;
      if (this.active > this.maxActive) this.maxActive = this.active;
      try {
        return await fn();
      } finally {
        this.active--;
        this.lastEnd = this.clock();
      }
    });
    this.tail = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  }
}

export class StreamDisciplineError extends Error {
  constructor() {
    super('stream discipline: a stream connection is already open');
    this.name = 'StreamDisciplineError';
  }
}

export class StreamTracker {
  constructor(max = 1) {
    this.max = max;
    this.open = 0;
    this.maxOpen = 0;
    this.opened = 0;
  }

  /** Returns a release function. Throws if the limit would be passed. */
  acquire() {
    if (this.open >= this.max) throw new StreamDisciplineError();
    this.open++;
    this.opened++;
    if (this.open > this.maxOpen) this.maxOpen = this.open;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.open--;
      }
    };
  }
}

export function createNet({
  spacingMs = LIMITS.spacingMs,
  maxStreams = 1,
  fetchImpl = globalThis.fetch,
  clock = Date.now,
} = {}) {
  return {
    gate: new Gate({ spacingMs, clock }),
    streams: new StreamTracker(maxStreams),
    fetch: fetchImpl,
    clock,
    stats: { api: 0, stream: 0, redirectsFollowed: 0, retries: 0 },
    hosts: new Map(),
  };
}

/**
 * An anonymous label for the host of a URL: "panel" for the account's own host:port,
 * otherwise "host-1", "host-2", ... in order of first sight within the run.
 */
export function hostLabel(net, url, base) {
  const hp = hostPortOf(url);
  if (!hp) return null;
  if (base && hp === base.hostPort) return 'panel';
  if (!net.hosts.has(hp)) net.hosts.set(hp, `host-${net.hosts.size + 1}`);
  return net.hosts.get(hp);
}

export const isRedirect = (status) => status >= 300 && status < 400;

/** An error code safe to print: a timeout, an upper-case errno-like code, or a word. */
export function errorCode(err, timedOut) {
  if (timedOut) return 'timeout';
  const c = (err && err.cause && err.cause.code) || (err && err.code);
  if (typeof c === 'string' && /^[A-Z0-9_]{2,40}$/.test(c)) return c;
  if (err && err.name === 'AbortError') return 'aborted';
  return 'network';
}

export function schemeOf(url) {
  try {
    return new URL(url).protocol.replace(':', '');
  } catch {
    return null;
  }
}

function hostPortOf(url) {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase()}:${u.port || (u.protocol === 'https:' ? '443' : '80')}`;
  } catch {
    return null;
  }
}

/** Resolves a Location header or playlist URI against the request URL. Memory only. */
export function resolveUrl(ref, against) {
  try {
    const u = new URL(ref, against);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** "none" | "any" (*) | "echo" (the Origin this request sent) | "other". */
export function acaoKind(v, sent = PROBE_ORIGIN) {
  if (v == null) return 'none';
  const t = v.trim();
  if (t === '*') return 'any';
  if (t === sent) return 'echo';
  return 'other';
}

/** A browser lets the app read this response (no credentials are ever sent). */
export const corsAllows = (step) => step.acao === 'any' || step.acao === 'echo';

function safeType(v) {
  if (!v) return null;
  const t = v.split(';')[0].trim().toLowerCase();
  return /^[a-z0-9.+-]{1,40}\/[a-z0-9.+-]{1,60}$/.test(t) ? t : 'other';
}

/** Reads a body up to maxBytes. Leaves the reader open when keepOpen is set. */
async function readBody(body, maxBytes, { keepOpen = false, onFirstByte } = {}) {
  if (!body) return { buf: Buffer.alloc(0), bytes: 0, capped: false, ended: true, reader: null };
  const reader = body.getReader();
  const chunks = [];
  let bytes = 0;
  let capped = false;
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        ended = true;
        break;
      }
      if (bytes === 0 && value.byteLength && onFirstByte) onFirstByte();
      const room = maxBytes - bytes;
      if (value.byteLength > room) {
        if (room > 0) chunks.push(Buffer.from(value.subarray(0, room)));
        bytes += Math.max(room, 0);
        capped = true;
        break;
      }
      chunks.push(Buffer.from(value));
      bytes += value.byteLength;
      if (keepOpen && bytes >= maxBytes) {
        capped = true;
        break;
      }
    }
  } finally {
    if (!ended && !keepOpen) await reader.cancel().catch(() => {});
  }
  return {
    buf: Buffer.concat(chunks),
    bytes,
    capped,
    ended,
    reader: keepOpen && !ended ? reader : null,
  };
}

/**
 * One API request (player_api.php), through the gate. Redirects are followed by hand,
 * each hop a separate gated request, at most LIMITS.maxApiRedirects. Never retried.
 * Returns { meta, text } where meta holds only status, timings, sizes and booleans.
 */
export async function requestApi(net, url, { timeoutMs, maxBytes }) {
  const meta = { status: 0, ms: 0, bytes: 0 };
  let current = url;
  for (let hop = 0; hop <= LIMITS.maxApiRedirects; hop++) {
    const r = await net.gate.run(() => fetchOnce(net, current, { timeoutMs, maxBytes }));
    net.stats.api++;
    meta.status = r.status;
    meta.ms += r.ms;
    meta.bytes = r.bytes;
    if (r.error) {
      meta.error = r.error;
      return { meta, text: null };
    }
    if (isRedirect(r.status)) {
      const next = r.location ? resolveUrl(r.location, current) : null;
      meta.redirects = (meta.redirects || 0) + 1;
      if (!next) {
        meta.error = 'bad-redirect';
        return { meta, text: null };
      }
      meta.redirectSchemes = [...(meta.redirectSchemes || []), schemeOf(next)];
      net.stats.redirectsFollowed++;
      current = next;
      continue;
    }
    if (r.capped) {
      meta.error = 'over-byte-limit';
      meta.overByteLimit = true;
      return { meta, text: null };
    }
    return { meta, text: r.text };
  }
  meta.error = 'too-many-redirects';
  return { meta, text: null };
}

async function fetchOnce(net, url, { timeoutMs, maxBytes }) {
  const ac = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, timeoutMs);
  const t0 = net.clock();
  try {
    const res = await net.fetch(url, {
      redirect: 'manual',
      signal: ac.signal,
      headers: { Accept: 'application/json' },
    });
    if (isRedirect(res.status)) {
      await res.body?.cancel().catch(() => {});
      return {
        status: res.status,
        ms: net.clock() - t0,
        bytes: 0,
        location: res.headers.get('location'),
      };
    }
    const body = await readBody(res.body, maxBytes);
    return {
      status: res.status,
      ms: net.clock() - t0,
      bytes: body.bytes,
      capped: body.capped,
      text: body.capped ? null : body.buf.toString('utf8'),
    };
  } catch (err) {
    return { status: 0, ms: net.clock() - t0, bytes: 0, error: errorCode(err, timedOut) };
  } finally {
    clearTimeout(timer);
    ac.abort();
  }
}

/**
 * One stream request, through the gate and the stream tracker. It sends the probe's
 * Origin (G0-4), uses redirect: 'manual', reads at most maxBytes (64 KiB), and closes
 * the connection before returning. With hold: true (G0-5 only) the connection stays open
 * and the caller gets { readMore, close }.
 *
 * Returns { record, location, text, held } where `record` is safe to output and
 * `location` / `text` stay in memory.
 */
export async function requestStream(
  net,
  url,
  {
    base,
    range = false,
    hold = false,
    origin = PROBE_ORIGIN,
    timeoutMs = LIMITS.timeouts.stream,
    maxBytes = LIMITS.bytes.stream,
  } = {},
) {
  return net.gate.run(async () => {
    const release = net.streams.acquire();
    net.stats.stream++;
    const ac = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ac.abort();
    }, timeoutMs);
    const t0 = net.clock();
    const record = {
      scheme: schemeOf(url),
      host: hostLabel(net, url, base),
      originSent: origin === PROBE_ORIGIN ? 'app' : 'null',
      status: 0,
      ms: 0,
      bytes: 0,
    };
    let keep = false;
    let location = null;
    let text = null;
    let held = null;
    try {
      const headers = { Origin: origin };
      if (range) headers.Range = `bytes=0-${LIMITS.bytes.stream - 1}`;
      const res = await net.fetch(url, { redirect: 'manual', signal: ac.signal, headers });
      record.status = res.status;
      record.headersMs = net.clock() - t0;
      const h = res.headers;
      record.acao = acaoKind(h.get('access-control-allow-origin'), origin);
      record.acac = h.get('access-control-allow-credentials') === 'true';
      record.contentType = safeType(h.get('content-type'));
      record.acceptRanges = (h.get('accept-ranges') || '').toLowerCase() === 'bytes';
      record.contentRange = h.has('content-range');
      if (isRedirect(res.status)) {
        const loc = h.get('location');
        location = loc ? resolveUrl(loc, url) : null;
        record.location = loc
          ? {
              present: true,
              resolves: Boolean(location),
              scheme: location ? schemeOf(location) : null,
              sameHostAsRequest: location ? hostPortOf(location) === hostPortOf(url) : null,
              host: location ? hostLabel(net, location, base) : null,
            }
          : { present: false };
        await res.body?.cancel().catch(() => {});
      } else {
        // Only a playing (2xx) response is ever held open.
        const holdThis = hold && res.status >= 200 && res.status < 300;
        const limit = holdThis ? Math.min(maxBytes, LIMITS.secondStream.heldFirstBytes) : maxBytes;
        let first = null;
        const body = await readBody(res.body, limit, {
          keepOpen: holdThis,
          onFirstByte: () => (first = net.clock() - t0),
        });
        record.bytes = body.bytes;
        record.firstByteMs = first;
        record.capped = body.capped;
        const head = body.buf.subarray(0, 7).toString('latin1');
        if (head === '#EXTM3U') text = body.buf.toString('utf8');
        record.looksLikePlaylist = head === '#EXTM3U';
        record.looksLikeMpegTs = body.buf.length > 0 && body.buf[0] === 0x47;
        if (holdThis && body.reader) {
          keep = true;
          held = makeHeld({
            net,
            ac,
            reader: body.reader,
            release,
            timer,
            readSoFar: body.bytes,
            maxBytes,
          });
        }
      }
    } catch (err) {
      record.error = errorCode(err, timedOut);
    } finally {
      record.ms = net.clock() - t0;
      if (!keep) {
        clearTimeout(timer);
        ac.abort();
        release();
      }
    }
    return { record, location, text, held };
  });
}

function makeHeld({ net, ac, reader, release, timer, readSoFar, maxBytes }) {
  clearTimeout(timer); // the hold has its own deadline per read
  let total = readSoFar;
  let closed = false;
  return {
    /**
     * Reads up to n more bytes (never past maxBytes in total) within timeoutMs. Never
     * throws: a connection reset or another read error comes back as `error` (a code).
     */
    async readMore(n, timeoutMs) {
      const want = Math.min(n, maxBytes - total);
      let got = 0;
      let ended = false;
      let timedOut = false;
      let error = null;
      if (want <= 0 || closed) return { bytes: 0, ended: false, timedOut: false, error: null };
      const deadline = net.clock() + timeoutMs;
      while (got < want) {
        const left = deadline - net.clock();
        if (left <= 0) {
          timedOut = true;
          break;
        }
        let t;
        let r;
        try {
          r = await Promise.race([
            reader.read(),
            new Promise((res) => (t = setTimeout(() => res({ timeout: true }), left))),
          ]);
        } catch (err) {
          error = errorCode(err, false);
          break;
        } finally {
          clearTimeout(t);
        }
        if (r.timeout) {
          timedOut = true;
          break;
        }
        if (r.done) {
          ended = true;
          break;
        }
        got += Math.min(r.value.byteLength, want - got);
      }
      total += got;
      return { bytes: got, ended, timedOut, error };
    },
    async close() {
      if (closed) return;
      closed = true;
      await reader.cancel().catch(() => {});
      ac.abort();
      release();
    },
  };
}
