// A mock Xtream Codes panel on 127.0.0.1 (random port) for the provider-probe tests.
// Placeholder data only (ADR-0001): "Example ..." names and the ADR-0019 marker words.
// It counts requests, concurrent requests and concurrent stream connections.

import http from 'node:http';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

/** Placeholder categories covering every ADR-0019 rule kind. */
export const CATEGORY_NAMES = {
  live: [
    'FR | Example Live',
    'AR | Example Live',
    'France',
    'Tunisia تونس',
    'Germany',
    'Example Sports',
    'Adult Example',
  ],
  vod: [
    'French Movies | أفلام فرنسية',
    '[مترجم] Example Films',
    'EN | Example Films',
    'Example Films English Sub',
    '[AR-DUB] Example Films',
    'Turkish Example Films',
    'VOSTFR Example',
    'Example Films',
  ],
  series: [
    'FR | Example Series',
    'Example Series Multi-Sub',
    'Example Series مدبلج',
    'Example Series',
  ],
};

export function makeCatalogue({ idOffset = 0, bigVodItems = 120 } = {}) {
  const cats = {};
  const lists = { live: [], vod: [], series: [] };
  let id = 1000 + idOffset;
  for (const kind of ['live', 'vod', 'series']) {
    cats[kind] = CATEGORY_NAMES[kind].map((name, i) => ({
      category_id: String((kind === 'live' ? 10 : kind === 'vod' ? 100 : 200) + i),
      category_name: name,
      parent_id: 0,
    }));
    cats[kind].forEach((c, ci) => {
      const n = kind === 'vod' && ci === 1 ? bigVodItems : 3 + ci;
      for (let j = 0; j < n; j++) {
        id++;
        const adult = /Adult/.test(c.category_name) ? '1' : '0';
        const name = `Example ${kind} ${String(id).padStart(5, '0')}`;
        if (kind === 'live')
          lists.live.push({
            num: id,
            name,
            stream_type: 'live',
            stream_id: id,
            stream_icon: '',
            epg_channel_id: j % 2 ? `example.ch${id}` : '',
            added: '0',
            is_adult: adult,
            category_id: c.category_id,
            category_ids: [Number(c.category_id)],
            tv_archive: 0,
          });
        else if (kind === 'vod')
          lists.vod.push({
            num: id,
            name,
            stream_type: 'movie',
            stream_id: id,
            stream_icon: '',
            rating: '',
            added: '0',
            is_adult: adult,
            category_id: c.category_id,
            container_extension: ['mp4', 'mkv', 'avi'][j % 3],
          });
        else
          lists.series.push({
            num: id,
            name,
            series_id: id,
            cover: '',
            plot: 'Example plot',
            category_id: c.category_id,
          });
      }
    });
  }
  return { cats, lists };
}

/**
 * @param {object} cfg
 *  accounts: [{ user, pass, behaviour?: 'ok'|'auth0'|'401'|'403'|'500'|'drop'|'html'|'expired',
 *              idOffset?, noActiveCons?, refuseUserInfoAfter?: n (user_info answers 403
 *              from call n+1 on), actionStatus?: { [action]: HTTP status } (that
 *              player_api action answers the status, an empty body) }]
 *  cors: boolean for every answer (default true), or per hop
 *        { api, redirect, playlist, segment, stream, error } (a missing key counts as true)
 *  acao: the Access-Control-Allow-Origin value sent (default '*')
 *  playlistStatus: HTTP status of the live .m3u8 token answer (default 200)
 *  masterPlaylist: the live .m3u8 answers a master playlist; its variant (variant.m3u8,
 *                  relative) answers the media playlist
 *  emptyPlaylist: the live media playlist lists no segment
 *  secondRefusedAt: while a stream plays (or the slot is busy), a new stream is refused
 *                   'start' (its first token request, default), 'segment' (playlists are
 *                   served, segments refused) or 'never' (two connections allowed)
 *  stallAfterBytes: a playing live stream sends this many bytes, then nothing more
 *  resetFirstOnSecond: the next stream request of a user whose stream plays resets the
 *                      playing connection (socket destroyed)
 *  hlsSessionMs: after a live playlist is served, the account counts one active connection
 *                for this long, and a film or .ts start is refused meanwhile (default 0)
 *  busyMs: how long the slot stays busy after a playing stream closes (default 0)
 *  tokenTtlMs: token lifetime (default 60 s)
 *  refuseStatus / expiredStatus: HTTP status for a refused second stream / an expired token
 */
export async function startMock(cfg = {}) {
  const conf = {
    cors: true,
    acao: '*',
    playlistStatus: 200,
    masterPlaylist: false,
    emptyPlaylist: false,
    secondRefusedAt: 'start',
    stallAfterBytes: 0,
    resetFirstOnSecond: false,
    hlsSessionMs: 0,
    busyMs: 0,
    tokenTtlMs: 60_000,
    refuseStatus: 403,
    expiredStatus: 410,
    ...cfg,
  };
  const accounts = (conf.accounts || [{ user: 'USER', pass: 'PASS' }]).map((a) => ({
    behaviour: 'ok',
    ...a,
    catalogue: makeCatalogue({ idOffset: a.idOffset || 0 }),
  }));
  const stats = {
    requests: 0,
    active: 0,
    maxActive: 0,
    streamRequests: 0,
    streamActive: 0,
    maxStreamActive: 0,
    byAction: {},
    loginAttempts: {},
    apiByUser: {},
    streamByUser: {},
    timeline: [], // { seq, kind, start, end }
    streamsWithoutOrigin: 0,
    rangeRequests: 0,
    refusedSecond: 0,
    tokenExpired: 0,
    segmentRequests: 0,
    segmentRangeRequests: 0,
    movieTargetRequests: 0,
    variantRequests: 0,
    resets: 0,
  };
  const users = new Map(
    accounts.map((a) => [a.user, { playing: 0, busyUntil: 0, hlsUntil: 0, playingRes: new Set() }]),
  );
  const tokens = new Map();
  let tokenSeq = 0;
  let base = '';

  const findAccount = (u, p) => accounts.find((a) => a.user === u && a.pass === p);
  const corsOn = (hop) =>
    typeof conf.cors === 'object' && conf.cors ? conf.cors[hop] !== false : Boolean(conf.cors);
  const corsHeaders = (hop) => (corsOn(hop) ? { 'Access-Control-Allow-Origin': conf.acao } : {});
  const json = (res, status, body) => {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(text),
      ...corsHeaders('api'),
    });
    res.end(text);
  };
  const activeCons = (a) => {
    const u = users.get(a.user);
    const now = Date.now();
    return u.playing + (u.playing === 0 && (now < u.busyUntil || now < u.hlsUntil) ? 1 : 0);
  };

  function playerApi(req, res, q) {
    const user = q.get('username');
    const pass = q.get('password');
    const action = q.get('action') || 'user_info';
    stats.byAction[action] = (stats.byAction[action] || 0) + 1;
    stats.apiByUser[user] = (stats.apiByUser[user] || 0) + 1;
    if (action === 'user_info') stats.loginAttempts[user] = (stats.loginAttempts[user] || 0) + 1;
    const a = findAccount(user, pass);
    if (!a) return json(res, 200, { user_info: { auth: 0 } });
    if (
      action === 'user_info' &&
      a.refuseUserInfoAfter !== undefined &&
      stats.loginAttempts[user] > a.refuseUserInfoAfter
    ) {
      res.writeHead(403, corsHeaders('error'));
      return res.end('refused');
    }
    if (a.actionStatus && a.actionStatus[action]) {
      res.writeHead(a.actionStatus[action], corsHeaders('error'));
      return res.end();
    }
    switch (a.behaviour) {
      case 'auth0':
        return json(res, 200, { user_info: { auth: 0 } });
      case '401':
      case '403':
      case '500':
        res.writeHead(Number(a.behaviour), corsHeaders('error'));
        return res.end('refused');
      case 'drop':
        return req.socket.destroy();
      case 'html':
        res.writeHead(200, { 'Content-Type': 'text/html' });
        return res.end('<html><body>Example</body></html>');
      default:
    }
    const C = a.catalogue;
    const now = Math.floor(Date.now() / 1000);
    const port = new URL(base).port;
    if (action === 'user_info') {
      const ui = {
        username: a.user,
        password: a.pass,
        message: 'Example message',
        auth: 1,
        status: a.behaviour === 'expired' ? 'Expired' : 'Active',
        exp_date: String(now + 6 * 86400 + 3600),
        is_trial: '1',
        created_at: String(now - 86400),
        max_connections: '1',
        allowed_output_formats: ['m3u8', 'ts'],
      };
      if (!a.noActiveCons) ui.active_cons = String(activeCons(a));
      return json(res, 200, {
        user_info: ui,
        server_info: {
          url: '127.0.0.1',
          port,
          https_port: '',
          server_protocol: 'http',
          rtmp_port: '',
          timezone: 'UTC',
          timestamp_now: now,
          time_now: 'now',
        },
      });
    }
    const kindOf = {
      get_live_categories: 'live',
      get_vod_categories: 'vod',
      get_series_categories: 'series',
    };
    if (kindOf[action]) return json(res, 200, C.cats[kindOf[action]]);
    const listOf = { get_live_streams: 'live', get_vod_streams: 'vod', get_series: 'series' };
    if (listOf[action]) {
      const cat = q.get('category_id');
      const items = C.lists[listOf[action]];
      return json(res, 200, cat ? items.filter((x) => x.category_id === cat) : items);
    }
    if (action === 'get_vod_info') {
      const it = C.lists.vod.find((x) => String(x.stream_id) === q.get('vod_id'));
      if (!it) return json(res, 200, []);
      return json(res, 200, {
        info: {
          name: it.name,
          plot: 'Example plot',
          duration_secs: 5400,
          bitrate: 2000,
          video: {
            codec_name: it.container_extension === 'mkv' ? 'hevc' : 'h264',
            width: 1920,
            height: 1080,
          },
          audio: { codec_name: 'aac', channels: 2 },
        },
        movie_data: {
          stream_id: it.stream_id,
          name: it.name,
          container_extension: it.container_extension,
        },
      });
    }
    if (action === 'get_series_info') {
      const it = C.lists.series.find((x) => String(x.series_id) === q.get('series_id'));
      if (!it) return json(res, 200, []);
      return json(res, 200, {
        seasons: [{ season_number: 1, name: 'Season 1' }],
        info: { name: it.name },
        episodes: {
          1: [1, 2, 3].map((e) => ({
            id: String(it.series_id * 10 + e),
            episode_num: e,
            title: `Example episode ${e}`,
            container_extension: 'mp4',
            info: { video: { codec_name: 'h264' }, audio: { codec_name: 'aac' } },
          })),
        },
      });
    }
    if (action === 'get_short_epg') {
      return json(res, 200, {
        epg_listings: [
          {
            id: '1',
            title: b64('Example programme'),
            description: b64('Example description'),
            start: '2026-01-01 10:00:00',
            end: '2026-01-01 11:00:00',
          },
        ],
      });
    }
    return json(res, 200, []);
  }

  function redirectToToken(res, a, kind, id, ext) {
    const u = users.get(a.user);
    if (conf.resetFirstOnSecond && u.playingRes.size) {
      for (const playing of u.playingRes) playing.socket.destroy();
      stats.resets++;
    }
    const tok = `t${++tokenSeq}x${Math.random().toString(36).slice(2, 8)}`;
    tokens.set(tok, { user: a.user, created: Date.now() });
    res.writeHead(302, {
      Location: `${base}/token/${kind}/${tok}/${id}.${ext}`,
      ...corsHeaders('redirect'),
    });
    res.end();
  }

  function sendBytes(req, res, size, hop, status = 200) {
    let start = 0;
    let end = size - 1;
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      stats.rangeRequests++;
      start = Number(range[1]);
      end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      status = 206;
    }
    const len = end - start + 1;
    const h = {
      'Content-Type': 'video/mp4',
      'Content-Length': len,
      'Accept-Ranges': 'bytes',
      ...corsHeaders(hop),
    };
    if (status === 206) h['Content-Range'] = `bytes ${start}-${end}/${size}`;
    res.writeHead(status, h);
    res.end(Buffer.alloc(len, 0x47));
  }

  function endless(res) {
    res.writeHead(200, { 'Content-Type': 'video/mp2t', ...corsHeaders('stream') });
    const chunk = Buffer.alloc(8 * 188, 0x47);
    let sent = 0;
    const timer = setInterval(() => {
      if (conf.stallAfterBytes && sent >= conf.stallAfterBytes) return;
      if (!res.writableNeedDrain) {
        res.write(chunk);
        sent += chunk.length;
      }
    }, 5);
    res.on('close', () => clearInterval(timer));
  }

  function token(req, res, parts) {
    const [, , kind, tok, file] = parts;
    const t = tokens.get(tok);
    if (!t) {
      res.writeHead(404, corsHeaders('error'));
      return res.end();
    }
    const u = users.get(t.user);
    if (Date.now() - t.created > conf.tokenTtlMs) {
      stats.tokenExpired++;
      res.writeHead(conf.expiredStatus, corsHeaders('error'));
      return res.end();
    }
    const segment = kind === 'live' && file.startsWith('seg-');
    const hlsBusy = !segment && !file.endsWith('.m3u8') && Date.now() < u.hlsUntil;
    const slotTaken = u.playing > 0 || Date.now() < u.busyUntil;
    const refuse =
      conf.secondRefusedAt === 'never'
        ? false
        : conf.secondRefusedAt === 'segment'
          ? segment && slotTaken
          : slotTaken || hlsBusy;
    if (refuse) {
      stats.refusedSecond++;
      res.writeHead(conf.refuseStatus, corsHeaders('error'));
      return res.end();
    }
    if (kind === 'live' && file.endsWith('.m3u8')) {
      if (conf.playlistStatus !== 200) {
        res.writeHead(conf.playlistStatus, corsHeaders('error'));
        return res.end();
      }
      const variant = file === 'variant.m3u8';
      if (variant) stats.variantRequests++;
      u.hlsUntil = Date.now() + conf.hlsSessionMs;
      const body =
        conf.masterPlaylist && !variant
          ? '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1280000\nvariant.m3u8\n'
          : conf.emptyPlaylist
            ? '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n'
            : '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:1\n#EXTINF:6.0,\nseg-1.ts\n#EXTINF:6.0,\nseg-2.ts\n';
      res.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl',
        ...corsHeaders('playlist'),
      });
      return res.end(body);
    }
    if (segment) {
      stats.segmentRequests++;
      if (req.headers.range) stats.segmentRangeRequests++;
      return sendBytes(req, res, 256 * 1024, 'segment');
    }
    // a playing stream: holds the account's slot while open
    u.playing++;
    u.playingRes.add(res);
    res.on('close', () => {
      u.playing--;
      u.playingRes.delete(res);
      u.busyUntil = Date.now() + conf.busyMs;
    });
    if (kind === 'live') return endless(res);
    stats.movieTargetRequests++;
    return sendBytes(req, res, 1024 * 1024, 'stream');
  }

  const server = http.createServer((req, res) => {
    const seq = ++stats.requests;
    const url = new URL(req.url, base);
    const parts = url.pathname.split('/');
    const isStream = ['live', 'movie', 'series', 'token'].includes(parts[1]);
    const entry = {
      seq,
      kind: isStream ? 'stream' : 'api',
      path: parts[1],
      start: performance.now(),
      end: null,
    };
    stats.timeline.push(entry);
    stats.active++;
    stats.maxActive = Math.max(stats.maxActive, stats.active);
    if (isStream) {
      stats.streamRequests++;
      stats.streamActive++;
      stats.maxStreamActive = Math.max(stats.maxStreamActive, stats.streamActive);
      if (!req.headers.origin) stats.streamsWithoutOrigin++;
    }
    res.on('close', () => {
      entry.end = performance.now();
      stats.active--;
      if (isStream) stats.streamActive--;
    });
    if (parts[1] === 'player_api.php') return playerApi(req, res, url.searchParams);
    if (['live', 'movie', 'series'].includes(parts[1]) && parts.length === 5) {
      const [, seg, u, p, file] = parts;
      const a = findAccount(decodeURIComponent(u), decodeURIComponent(p));
      stats.streamByUser[decodeURIComponent(u)] =
        (stats.streamByUser[decodeURIComponent(u)] || 0) + 1;
      if (!a || a.behaviour !== 'ok') {
        res.writeHead(401, corsHeaders('error'));
        return res.end();
      }
      const m = /^(\d+)\.([a-z0-9]+)$/.exec(file);
      if (!m) {
        res.writeHead(404, corsHeaders('error'));
        return res.end();
      }
      return redirectToToken(res, a, seg === 'movie' ? 'movie' : seg, m[1], m[2]);
    }
    if (parts[1] === 'token') return token(req, res, parts);
    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    port: server.address().port,
    stats,
    openStreams: () => stats.streamActive,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
