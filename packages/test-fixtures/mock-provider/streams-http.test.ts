// The mock provider's streams on an ephemeral port: the 302 to a fresh token, byte ranges, HLS
// live and VOD, and the account's one connection with its counters (03 §8.3, ADR-0005); and
// BUG-SEEK-1's provider: short-lived tokens, every request counted, a paced and long film; and
// US-46's line that stalls.
import { request } from 'node:http';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MediaLibrary } from './media.ts';
import { MockProvider, startMockProvider, type MockProviderOptions } from './server.ts';
import { follow, open, send, type OpenReply } from './test-client.ts';

const media = new MediaLibrary();
const fileBytes = (name: string): Buffer => media.file(name) ?? Buffer.alloc(0);
const clock = { now: 1_000_000 };
let mock: MockProvider;

beforeAll(async () => {
  mock = await startMockProvider({ now: () => clock.now });
});
afterEach(() => {
  mock.reset();
});
afterAll(async () => {
  await mock.close();
});

/** The 302's target for a stream URL with the placeholder account. */
async function tokenUrl(
  kind: 'live' | 'movie' | 'series',
  id: string,
  ext: string,
  provider: MockProvider = mock,
): Promise<string> {
  const reply = await send(provider.streamUrl(kind, id, ext));
  expect(reply.status).toBe(302);
  return reply.headers.location ?? '';
}

/** A live `.ts` stream, open: it holds the account's connection until closed. */
async function liveStream(provider: MockProvider = mock): Promise<OpenReply> {
  const reply = await open(await tokenUrl('live', '101', 'ts', provider));
  expect(reply.status).toBe(200);
  expect((await reply.firstBytes()).length).toBeGreaterThan(0);
  return reply;
}

async function closed(reply: OpenReply, provider: MockProvider = mock): Promise<void> {
  reply.close();
  await vi.waitFor(() => {
    expect(provider.counters().openConnections).toBe(0);
  });
}

async function withProvider(
  options: MockProviderOptions,
  run: (provider: MockProvider) => Promise<void>,
): Promise<void> {
  const provider = await startMockProvider(options);
  try {
    await run(provider);
  } finally {
    await provider.close();
  }
}

describe('stream URLs (research §2.4)', () => {
  it('answer 302 to a fresh token on every request', async () => {
    const first = await send(mock.streamUrl('movie', '92001', 'mp4'));
    const second = await send(mock.streamUrl('movie', '92001', 'mp4'));
    const pattern = new RegExp(`^${mock.url}/play/(tok[0-9a-z]{6})/92001\\.mp4$`);
    expect(first.status).toBe(302);
    expect(first.headers.location).toMatch(pattern);
    expect(second.headers.location).toMatch(pattern);
    expect(second.headers.location).not.toBe(first.headers.location);
    expect(mock.counters().streamStarts).toBe(2);
    expect(mock.streams().map((s) => [s.kind, s.id, s.ext])).toEqual([
      ['movie', '92001', 'mp4'],
      ['movie', '92001', 'mp4'],
    ]);
  });

  it('answer 401 to wrong credentials, without a token', async () => {
    const reply = await send(`${mock.url}/movie/USER/PASS_2/92001.mp4`);
    expect(reply.status).toBe(401);
    expect(reply.headers.location).toBeUndefined();
    expect(mock.counters().streamStarts).toBe(0);
  });

  it('redirect to the other loopback name when asked, as panels redirect to another host', async () => {
    mock.configure({ redirectHost: 'other' });
    const location = await tokenUrl('series', '1000001', 'mkv');
    expect(location).toMatch(new RegExp(`^http://localhost:${mock.port}/play/tok`));
    const reply = await send(location.replace('localhost', '127.0.0.1'));
    expect(reply.status).toBe(200);
    expect(reply.headers['content-type']).toBe('video/x-matroska');
  });

  it('let a test replace the stream answer', async () => {
    mock.use({ status: 503, body: 'busy' }, { route: 'stream', times: 1 });
    const busy = await send(mock.streamUrl('live', '1', 'ts'));
    expect(busy.status).toBe(503);
    expect(busy.text).toBe('busy');
    expect(mock.counters().streamStarts).toBe(0);
  });
});

describe('/play/<token>: files and byte ranges (RFC 9110 §14)', () => {
  it('serves the MP4 and the MKV whole, with Accept-Ranges', async () => {
    for (const [ext, type] of [
      ['mp4', 'video/mp4'],
      ['mkv', 'video/x-matroska'],
    ] as const) {
      const reply = await follow(mock.streamUrl('movie', '92001', ext));
      expect(reply.status).toBe(200);
      expect(reply.headers['content-type']).toBe(type);
      expect(reply.headers['accept-ranges']).toBe('bytes');
      expect(reply.body.equals(fileBytes(`vod.${ext}`))).toBe(true);
    }
    expect(mock.counters().mediaBytes).toBe(
      fileBytes('vod.mp4').length + fileBytes('vod.mkv').length,
    );
  });

  it('answers a range with 206 and Content-Range', async () => {
    const location = await tokenUrl('movie', '92001', 'mp4');
    const whole = fileBytes('vod.mp4');
    const part = await send(location, { headers: { Range: 'bytes=100-199' } });
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 100-199/${whole.length}`);
    expect(part.headers['content-length']).toBe('100');
    expect(part.body.equals(whole.subarray(100, 200))).toBe(true);
    const tail = await send(location, { headers: { Range: 'bytes=-50' } });
    expect(tail.body.equals(whole.subarray(whole.length - 50))).toBe(true);
    const fromStart = await send(location, { headers: { Range: 'bytes=0-' } });
    expect(fromStart.status).toBe(206);
    expect(fromStart.body.length).toBe(whole.length);
    expect(mock.counters()).toMatchObject({ rangeRequests: 3, playRequests: 3 });
    expect(mock.streams()[0]?.requests).toBe(3);
  });

  it('answers 416 past the end and headers only to HEAD', async () => {
    const location = await tokenUrl('movie', '92001', 'mp4');
    const size = fileBytes('vod.mp4').length;
    const past = await send(location, { headers: { Range: `bytes=${size}-` } });
    expect(past.status).toBe(416);
    expect(past.headers['content-range']).toBe(`bytes */${size}`);
    const head = await send(location, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.headers['content-length']).toBe(String(size));
    expect(head.body.length).toBe(0);
  });

  it('holds a cut answer’s half open for bodyLatencyMs before the cut; reset() cuts it at once', async () => {
    const location = await tokenUrl('movie', '92001', 'mp4');
    mock.use('reset', { route: 'stream', times: 1, bodyLatencyMs: 60_000 });
    const held = await open(location);
    expect(held.status).toBe(200);
    expect(held.headers['content-length']).toBe(String(fileBytes('vod.mp4').length));
    // The half comes at once, long before the minute is up, on a connection still open.
    expect((await held.firstBytes()).length).toBeGreaterThan(0);
    expect(mock.counters().openConnections).toBe(1);
    mock.reset();
    await held.whenClosed();
  });

  it('serves a film as .ts whole, and 404 for containers it does not have', async () => {
    const ts = await follow(mock.streamUrl('movie', '92001', 'ts'));
    expect(ts.headers['content-type']).toBe('video/mp2t');
    expect(ts.body.equals(fileBytes('live.ts'))).toBe(true);
    expect((await follow(mock.streamUrl('movie', '92001', 'avi'))).status).toBe(404);
    const location = await tokenUrl('movie', '92001', 'mp4');
    expect((await send(location.replace('92001.mp4', 'other.mp4'))).status).toBe(404);
    expect((await send(location.replace('92001.mp4', 'hls/nope.ts'))).status).toBe(404);
  });

  it('refuses a token it never gave out, and one unused for tokenTtlMs', async () => {
    const unknown = await send(`${mock.url}/play/tok999999/1.mp4`);
    expect(unknown.status).toBe(403);
    mock.configure({ tokenTtlMs: 30_000 });
    const location = await tokenUrl('movie', '92001', 'mp4');
    clock.now += 29_000;
    expect((await send(location, { headers: { Range: 'bytes=0-0' } })).status).toBe(206);
    clock.now += 29_000;
    expect((await send(location, { headers: { Range: 'bytes=0-0' } })).status).toBe(206);
    clock.now += 30_000;
    expect((await send(location)).status).toBe(403);
    expect(mock.counters().badTokens).toBe(2);
  });
});

describe('/play/<token>: a provider stricter with a far seek (BUG-SEEK-1)', () => {
  it('a token takes no new request tokenLifeMs after its 302, however busy it was', async () => {
    mock.configure({ tokenLifeMs: 30_000 });
    const location = await tokenUrl('movie', '92001', 'mp4');
    clock.now += 29_000;
    expect((await send(location, { headers: { Range: 'bytes=0-0' } })).status).toBe(206);
    clock.now += 1_000;
    expect((await send(location, { headers: { Range: 'bytes=1-1' } })).status).toBe(403);
    expect(mock.counters().badTokens).toBe(1);
    // The original URL gives a fresh one.
    expect((await send(await tokenUrl('movie', '92001', 'mp4'))).status).toBe(200);
  });

  it('longFilm serves the 60-s film for a film’s .mp4, and nothing else changes', async () => {
    mock.configure({ longFilm: true });
    const mp4 = await follow(mock.streamUrl('movie', '92001', 'mp4'));
    expect(mp4.body.equals(fileBytes('vod-long.mp4'))).toBe(true);
    const mkv = await follow(mock.streamUrl('movie', '92001', 'mkv'));
    expect(mkv.body.equals(fileBytes('vod.mkv'))).toBe(true);
  });

  it('hevcStreams serves the HEVC film for the .mp4 of those IDs alone', async () => {
    mock.configure({ hevcStreams: ['92001'] });
    const hevc = await follow(mock.streamUrl('movie', '92001', 'mp4'));
    expect(hevc.body.equals(fileBytes('vod-hevc.mp4'))).toBe(true);
    const other = await follow(mock.streamUrl('movie', '92002', 'mp4'));
    expect(other.body.equals(fileBytes('vod.mp4'))).toBe(true);
  });

  it('mediaBytesPerSec paces the media: 10 kB at 20 kB/s takes about half a second', async () => {
    mock.configure({ mediaBytesPerSec: 20_000 });
    const location = await tokenUrl('movie', '92001', 'mp4');
    const started = Date.now();
    const part = await send(location, { headers: { Range: 'bytes=0-9999' } });
    expect(part.status).toBe(206);
    expect(part.body.equals(fileBytes('vod.mp4').subarray(0, 10_000))).toBe(true);
    expect(Date.now() - started).toBeGreaterThanOrEqual(350);
  });
});

describe('/play/<token>: a line that stalls (US-46)', () => {
  /** A GET whose body bytes are counted as they arrive, until `close()`. */
  function counted(
    url: string,
  ): Promise<{ status: number; received: () => number; close(): void }> {
    return new Promise((resolve, reject) => {
      const req = request(url, { agent: false });
      req.once('response', (res) => {
        let received = 0;
        res.on('data', (chunk: Buffer) => {
          received += chunk.length;
        });
        res.on('error', () => undefined);
        resolve({
          status: res.statusCode ?? 0,
          received: () => received,
          close: () => res.destroy(),
        });
      });
      req.once('error', reject);
      req.end();
    });
  }
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it('stallStreams stops the streams given out so far mid-body, keeping their connections; false lets them go on; a fresh 302 plays', async () => {
    mock.configure({ mediaBytesPerSec: 20_000 });
    const location = await tokenUrl('movie', '92001', 'mp4');
    const first = await counted(location);
    expect(first.status).toBe(200);
    await vi.waitFor(() => {
      expect(first.received()).toBeGreaterThan(0);
    });
    mock.configure({ stallStreams: true });
    // A piece already on its way may still land; after it, nothing.
    await pause(150);
    const stalledAt = first.received();
    await pause(400);
    expect(first.received()).toBe(stalledAt);
    expect(stalledAt).toBeLessThan(fileBytes('vod.mp4').length);
    expect(mock.counters()).toMatchObject({ openConnections: 1, activeStreams: 1 });
    // The line comes back.
    mock.configure({ stallStreams: false });
    await vi.waitFor(() => {
      expect(first.received()).toBeGreaterThan(stalledAt);
    });
    // Stalled again, then let go by the client: a new request on its token gets nothing.
    mock.configure({ stallStreams: true });
    first.close();
    await vi.waitFor(() => {
      expect(mock.counters().openConnections).toBe(0);
    });
    await expect(
      send(location, { headers: { Range: 'bytes=0-9' }, timeoutMs: 300 }),
    ).rejects.toThrow('timeout');
    await vi.waitFor(() => {
      expect(mock.counters().openConnections).toBe(0);
    });
    // The original URL again: a fresh token, not stalled.
    const fresh = await send(await tokenUrl('movie', '92001', 'mp4'), {
      headers: { Range: 'bytes=0-9' },
    });
    expect(fresh.status).toBe(206);
    expect(fresh.body.equals(fileBytes('vod.mp4').subarray(0, 10))).toBe(true);
    expect(mock.counters()).toMatchObject({ streamRefusals: 0, badTokens: 0 });
  });
});

describe('/play/<token>: HLS', () => {
  const lines = (text: string) =>
    text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));

  it('serves the live master, a moving window per rendition, segments and cues on one token', async () => {
    const location = await tokenUrl('live', '101', 'm3u8');
    const base = location.slice(0, location.lastIndexOf('/') + 1);
    const master = await send(location);
    expect(master.headers['content-type']).toBe('application/vnd.apple.mpegurl');
    expect(master.text).toBe(fileBytes('master.m3u8').toString('utf8'));

    const video = await send(`${base}hls/video.m3u8`);
    expect(video.headers['cache-control']).toBe('no-cache');
    expect(video.text).toContain('#EXT-X-MEDIA-SEQUENCE:0\n');
    expect(video.text).not.toContain('#EXT-X-ENDLIST');
    expect(lines(video.text)).toEqual(['video-0.ts', 'video-1.ts', 'video-2.ts']);
    clock.now += 4_000;
    expect(lines((await send(`${base}hls/audio-ar.m3u8`)).text)).toEqual([
      'audio-ar-2.ts',
      'audio-ar-3.ts',
      'audio-ar-4.ts',
    ]);
    expect(lines((await send(`${base}hls/subs-ar.m3u8`)).text)).toEqual([
      'subs-ar-2.vtt',
      'subs-ar-3.vtt',
      'subs-ar-4.vtt',
    ]);

    const segment = await send(`${base}hls/video-2.ts`);
    expect(segment.headers['content-type']).toBe('video/mp2t');
    expect(segment.body.equals(fileBytes('hls/video-2.ts'))).toBe(true);
    const cue = await send(`${base}hls/subs-ar-2.vtt`);
    expect(cue.headers['content-type']).toBe('text/vtt; charset=utf-8');
    expect(cue.text).toContain('ترجمة مثال 3');

    expect(mock.streams()).toMatchObject([{ kind: 'live', requests: 6, open: 0, maxOpen: 1 }]);
    expect(mock.counters()).toMatchObject({
      streamStarts: 1,
      playRequests: 6,
      maxActiveStreams: 1,
    });
  });

  it('serves the VOD playlists as they are, with ENDLIST', async () => {
    const location = await tokenUrl('movie', '92001', 'm3u8');
    const base = location.slice(0, location.lastIndexOf('/') + 1);
    expect((await send(location)).text).toBe(fileBytes('master.m3u8').toString('utf8'));
    const audio = await send(`${base}hls/audio-fr.m3u8`);
    expect(audio.text).toBe(fileBytes('hls/audio-fr.m3u8').toString('utf8'));
    expect(audio.text).toContain('#EXT-X-ENDLIST');
  });
});

describe('one connection per account (ADR-0005 §1, 03 §8.3)', () => {
  it('refuses a second stream with 403 while the first plays, then lets it start', async () => {
    const first = await liveStream();
    expect(mock.counters()).toMatchObject({ openConnections: 1, activeStreams: 1 });
    const second = await send(mock.streamUrl('live', '102', 'ts'));
    expect(second.status).toBe(403);
    expect(mock.counters()).toMatchObject({ streamRefusals: 1, streamStarts: 1 });
    await closed(first);
    expect(mock.counters().activeStreams).toBe(0);
    expect((await send(mock.streamUrl('live', '102', 'ts'))).status).toBe(302);
    expect(mock.counters().maxActiveStreams).toBe(1);
  });

  it('keeps the live .ts going until the client goes away, and nothing after', async () => {
    const live = await liveStream();
    const [record] = mock.streams();
    expect(record).toMatchObject({ open: 1, active: true });
    await closed(live);
    const after = mock.counters();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mock.counters()).toEqual(after);
    expect(after.playRequests).toBe(1);
    expect(mock.streams()[0]).toMatchObject({ open: 0, active: false });
  });

  it('refuses with 503, hangs, or lets the second stream through, as configured', async () => {
    const first = await liveStream();
    mock.configure({ secondStream: 'refuse-503' });
    expect((await send(mock.streamUrl('movie', '1', 'mp4'))).status).toBe(503);
    mock.configure({ secondStream: 'hang' });
    await expect(send(mock.streamUrl('movie', '1', 'mp4'), { timeoutMs: 150 })).rejects.toThrow(
      'timeout',
    );
    mock.configure({ secondStream: 'allow' });
    const allowed = await liveStream();
    expect(mock.counters()).toMatchObject({
      streamRefusals: 2,
      activeStreams: 2,
      maxActiveStreams: 2,
    });
    allowed.close();
    await closed(first);
  });

  it('refuses at /play/ when two tokens were given out before either played', async () => {
    const a = await tokenUrl('live', '1', 'ts');
    const b = await tokenUrl('live', '2', 'ts');
    const playing = await open(a);
    await playing.firstBytes();
    expect((await send(b)).status).toBe(403);
    expect(mock.counters()).toMatchObject({ streamRefusals: 1, maxActiveStreams: 1 });
    await closed(playing);
    const next = await open(b);
    expect(next.status).toBe(200);
    await closed(next);
    expect(mock.counters().maxActiveStreams).toBe(1);
  });

  it('keeps the slot for holdMs after the last request (panel-B)', async () => {
    mock.configure({ holdMs: 30_000 });
    const location = await tokenUrl('movie', '1', 'mp4');
    expect((await send(location, { headers: { Range: 'bytes=0-9' } })).status).toBe(206);
    expect(mock.counters().activeStreams).toBe(1);
    expect((await send(mock.streamUrl('movie', '2', 'mp4'))).status).toBe(403);
    clock.now += 29_999;
    expect((await send(mock.streamUrl('movie', '2', 'mp4'))).status).toBe(403);
    // The holder itself goes on.
    expect((await send(location, { headers: { Range: 'bytes=10-19' } })).status).toBe(206);
    clock.now += 30_000;
    expect((await send(mock.streamUrl('movie', '2', 'mp4'))).status).toBe(302);
  });

  it('with connectionsPer request, a stream’s own second range is refused while its first is open (BUG-SEEK-1)', async () => {
    // A body that takes a while: its connection stays open.
    mock.configure({ connectionsPer: 'request', mediaBytesPerSec: 1_000 });
    const location = await tokenUrl('movie', '1', 'mp4');
    const first = await open(location);
    expect(first.status).toBe(200);
    await first.firstBytes();
    expect((await send(location, { headers: { Range: 'bytes=100000-100009' } })).status).toBe(403);
    expect(mock.counters()).toMatchObject({ streamRefusals: 1, maxOpenConnections: 1 });
    await closed(first);
    expect((await send(location, { headers: { Range: 'bytes=0-9' } })).status).toBe(206);
    // Per stream (the default), the same range rides the stream's slot.
    mock.configure({ connectionsPer: 'stream' });
    const again = await open(location);
    await again.firstBytes();
    expect((await send(location, { headers: { Range: 'bytes=100000-100000' } })).status).toBe(206);
    await closed(again);
  });

  it('allows maxConnections streams at once', async () => {
    await withProvider({ maxConnections: 2 }, async (provider) => {
      const a = await liveStream(provider);
      const b = await liveStream(provider);
      expect((await send(provider.streamUrl('live', '3', 'ts'))).status).toBe(403);
      expect(provider.counters()).toMatchObject({ activeStreams: 2, maxActiveStreams: 2 });
      a.close();
      await closed(b, provider);
    });
  });

  it('cuts open streams on reset() and forgets the counts', async () => {
    const live = await liveStream();
    mock.reset();
    expect(mock.counters()).toMatchObject({ streamStarts: 0, openConnections: 0, playRequests: 0 });
    expect(mock.streams()).toEqual([]);
    await live.whenClosed();
    expect((await send(mock.streamUrl('live', '101', 'ts'))).status).toBe(302);
  });
});

describe('every request on a stream’s path, counted (US-47 AC4)', () => {
  it('whatever the answer, with the time of the last one and of the last stream answer that closed', async () => {
    const start = clock.now;
    try {
      expect(mock.counters()).toMatchObject({
        streamRequests: 0,
        lastStreamRequestAt: null,
        lastStreamClosedAt: null,
      });
      clock.now = start + 1_000;
      // The 302, then the stream itself on `/play/`.
      const live = await liveStream();
      expect(mock.counters()).toMatchObject({
        streamRequests: 2,
        lastStreamRequestAt: start + 1_000,
        lastStreamClosedAt: null,
      });
      clock.now = start + 2_000;
      // Refused (the connection is taken), and a token the mock never gave out.
      expect((await send(mock.streamUrl('live', '102', 'ts'))).status).toBe(403);
      expect((await send(`${mock.url}/play/tokzzzzzz/101.ts`)).status).toBe(403);
      clock.now = start + 3_000;
      await closed(live);
      // Panel calls and the control API are no stream requests.
      expect((await send(mock.apiUrl({ action: 'get_live_categories' }))).status).toBe(200);
      expect(mock.counters()).toMatchObject({
        streamRequests: 4,
        streamStarts: 1,
        streamRefusals: 1,
        badTokens: 1,
        lastStreamRequestAt: start + 2_000,
        lastStreamClosedAt: start + 3_000,
      });
      mock.reset();
      expect(mock.counters()).toMatchObject({
        streamRequests: 0,
        lastStreamRequestAt: null,
        lastStreamClosedAt: null,
      });
    } finally {
      clock.now = start;
    }
  });
});
