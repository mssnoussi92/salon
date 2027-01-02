// The fake Android app keeps the contract's rules (AND-01; ADR-0021 §4 to §6), so that a test that
// passes against it says something of the real one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountIdFromBytes } from '@salon/core/domain';
import type { AppMessage, PageMessage, SalonNativePort } from '@salon/core/ports';
import { readAppMessage } from '@salon/core/schemas';
import {
  createFakeSalonNative,
  type FakeSalonNative,
  type FakeSalonNativeOptions,
} from './index.ts';

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

const FILM = 'http://provider.example:8080/movie/USER/PASS/202.mkv';
const account = accountIdFromBytes(new Uint8Array(16));

/** A page that says what the test says, and keeps what it hears without its `id`s. */
class Page {
  private ids = 0;
  private last = 0;
  heard: WithoutId<AppMessage>[] = [];
  private readonly native: SalonNativePort;

  constructor(app: FakeSalonNative) {
    this.native = app.connect();
    this.native.onmessage = ({ data }) => {
      const read = readAppMessage(data);
      if (!read.ok) throw new Error('not in the contract');
      const { id, ...message } = read.value;
      if (id !== this.last + 1) throw new Error('its numbers count up from 1');
      this.last = id;
      this.heard.push(message);
    };
  }

  say(message: WithoutId<PageMessage> | { readonly type: string }): number {
    this.ids += 1;
    this.native.postMessage(JSON.stringify({ ...message, id: this.ids }));
    return this.ids;
  }

  hello(): void {
    this.last = 0;
    this.say({ type: 'hello', protocol: { oldest: 1, newest: 1 }, buildId: 'b1' });
  }

  load(seq: number, more: { readonly startAtSec?: number; readonly paused?: boolean } = {}): void {
    this.say({ type: 'player.load', seq, url: FILM, mode: 'vod', container: 'mkv', ...more });
  }

  /** What came since the last time, and only the types asked for (their start), when asked. */
  async hears(start = ''): Promise<WithoutId<AppMessage>[]> {
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    const all = this.heard;
    this.heard = [];
    return all.filter(({ type }) => type.startsWith(start));
  }
}

const start = async (options?: FakeSalonNativeOptions) => {
  const app = createFakeSalonNative(options);
  const page = new Page(app);
  page.hello();
  await page.hears();
  return { app, page };
};
const released = (seq: number) => ({ type: 'player.released', seq });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('hello', () => {
  it('comes first: before it everything is refused, and Back leaves', async () => {
    const app = createFakeSalonNative();
    const page = new Page(app);
    const id = page.say({ type: 'library.load' });
    expect(await page.hears()).toEqual([{ type: 'error', to: id, code: 'not-ready' }]);
    app.back();
    expect(app.left).toBe(true);
  });

  it('gives the family, the device’s facts and the edges', async () => {
    const app = createFakeSalonNative({
      ui: 'touch',
      insets: { top: 90, right: 0, bottom: 60, left: 0 },
    });
    const page = new Page(app);
    page.hello();
    const [hello, insets] = await page.hears();
    expect(hello).toMatchObject({ type: 'hello.ok', to: 1, ui: 'touch' });
    expect(insets).toEqual({ type: 'insets', top: 90, right: 0, bottom: 60, left: 0 });
  });

  it('a newer app is an app of this page’s protocol; one with none in common only leaves', async () => {
    const newer = createFakeSalonNative({ protocol: { oldest: 1, newest: 3 } });
    const page = new Page(newer);
    page.hello();
    page.say({ type: 'library.load' });
    expect(await page.hears('library')).toEqual([{ type: 'library.copy', to: 2, copy: null }]);

    const stranger = createFakeSalonNative({ protocol: { oldest: 2, newest: 3 } });
    const other = new Page(stranger);
    other.hello();
    other.load(1);
    expect(await other.hears()).toEqual([
      expect.objectContaining({ type: 'hello.ok', protocol: { oldest: 2, newest: 3 } }),
      expect.objectContaining({ type: 'insets' }),
      { type: 'error', to: 2, code: 'unsupported' },
    ]);
    expect(stranger.player.history).toEqual([]);
    other.say({ type: 'app.exit' });
    expect(stranger.left).toBe(true);
  });
});

describe('the second lock on the stream', () => {
  it('a load plays, and its release closes the connection', async () => {
    const { app, page } = await start({
      tracks: { audio: [{ id: 'a:0', playable: false }, { id: 'a:1' }], text: [] },
    });
    page.load(1);
    expect((await page.hears()).map(({ type }) => type)).toEqual([
      'player.tracks',
      'player.firstFrame',
      'player.playing',
    ]);
    page.say({ type: 'player.release', seq: 1 });
    expect(await page.hears()).toEqual([released(1)]);
    // Once: a second release has nothing to close.
    page.say({ type: 'player.release', seq: 1 });
    expect(await page.hears()).toEqual([]);
    expect(app.player.history).toEqual(['open 1', 'close 1']);
  });

  it('a new load closes the old stream first, and the old one says only that', async () => {
    const { app, page } = await start({ closes: false });
    page.load(1);
    await page.hears();
    page.load(2);
    expect(await page.hears()).toEqual([]);
    expect(app.player.history).toEqual(['open 1']);
    // Pause for the film that is closing: too late, and not for the next one.
    page.say({ type: 'player.pause', seq: 1 });
    app.player.closed();
    expect(
      (await page.hears()).map((message) => [message.type, 'seq' in message && message.seq]),
    ).toEqual([
      ['player.released', 1],
      ['player.tracks', 2],
      ['player.firstFrame', 2],
      ['player.playing', 2],
    ]);
    expect(app.player.history).toEqual(['open 1', 'close 1', 'open 2']);
    expect(app.player.mostOpen).toBe(1);
    expect(app.player.paused).toBe(false);
  });

  it('three loads in a row open the first and the last; each is released once', async () => {
    const { app, page } = await start({ closes: false });
    for (const seq of [1, 2, 3]) page.load(seq);
    app.player.closed();
    expect(await page.hears('player.released')).toEqual([released(2), released(1)]);
    expect(app.player.history).toEqual(['open 1', 'close 1', 'open 3']);
    // The one that waits is released by its number, with no connection to close.
    page.load(4);
    page.say({ type: 'player.release', seq: 4 });
    app.player.closed();
    expect(await page.hears('player.released')).toEqual([released(4), released(3)]);
    expect(app.player.open).toBeNull();
  });

  it('a number that was used is refused', async () => {
    const { app, page } = await start();
    page.load(2);
    page.load(2);
    page.load(1);
    const refusal = { code: 'invalid', fields: ['seq'] };
    expect(app.refused).toEqual([
      { to: 3, ...refusal },
      { to: 4, ...refusal },
    ]);
    expect(app.player.history).toEqual(['open 2']);
  });

  it('an error closes the connection by itself', async () => {
    const { app, page } = await start({ plays: false });
    page.load(1);
    app.player.fail({ kind: 'http', httpStatus: 403 });
    expect(await page.hears()).toEqual([
      { type: 'player.error', seq: 1, kind: 'http', httpStatus: 403 },
      released(1),
    ]);
    expect(app.player.open).toBeNull();
  });

  it('plays, pauses, seeks, chooses and goes silent as the page says', async () => {
    const { app, page } = await start();
    page.load(1);
    page.say({ type: 'player.pause', seq: 1 });
    expect(app.player.paused).toBe(true);
    page.say({ type: 'player.play', seq: 1 });
    page.say({ type: 'player.seek', seq: 1, sec: 600 });
    page.say({ type: 'player.mute', seq: 1, muted: true });
    page.say({ type: 'player.selectAudio', seq: 1, track: 'a:1' });
    page.say({ type: 'player.selectText', seq: 1, track: 't:0' });
    expect(app.player).toMatchObject({
      paused: false,
      sec: 600,
      muted: true,
      audio: 'a:1',
      text: 't:0',
    });
    app.player.stall();
    app.player.time(601, 7200);
    app.player.end();
    expect((await page.hears()).slice(3)).toEqual([
      { type: 'player.paused', seq: 1 },
      { type: 'player.playing', seq: 1 },
      { type: 'player.time', seq: 1, sec: 600 },
      { type: 'player.stalled', seq: 1 },
      { type: 'player.time', seq: 1, sec: 601, durationSec: 7200 },
      { type: 'player.ended', seq: 1 },
    ]);
  });
});

describe('a load that opens paused (protocol 2)', () => {
  const film = { startAtSec: 600, paused: true };

  it('shows its picture, and never says that it plays before the page’s Play', async () => {
    const { app, page } = await start();
    page.load(1, film);
    expect(await page.hears()).toEqual([
      { type: 'player.tracks', seq: 1, audio: [], text: [] },
      { type: 'player.firstFrame', seq: 1 },
      { type: 'player.paused', seq: 1 },
    ]);
    expect(app.player).toMatchObject({ paused: true, sec: 600 });
    page.say({ type: 'player.play', seq: 1 });
    expect(app.player.paused).toBe(false);
    expect(await page.hears()).toEqual([{ type: 'player.playing', seq: 1 }]);
  });

  it('a Play before the first picture counts, and is heard of after it', async () => {
    const { app, page } = await start({ plays: false });
    page.load(1, film);
    page.say({ type: 'player.play', seq: 1 });
    expect(await page.hears()).toEqual([]);
    app.player.start();
    expect((await page.hears()).slice(1)).toEqual([
      { type: 'player.firstFrame', seq: 1 },
      { type: 'player.playing', seq: 1 },
    ]);
  });

  it('so does one that comes while it waits for the stream before it', async () => {
    const { app, page } = await start({ closes: false });
    page.load(1);
    page.load(2, film);
    page.load(3, film);
    page.say({ type: 'player.play', seq: 3 });
    await page.hears();
    app.player.closed();
    expect(app.player.open).toMatchObject({ seq: 3 });
    expect((await page.hears()).at(-1)).toEqual({ type: 'player.playing', seq: 3 });
  });
});

describe('leaving the screen', () => {
  it('hidden: the page has 2 s, then the app closes the stream itself', async () => {
    const { app, page } = await start();
    page.load(1);
    app.home();
    expect(await page.hears('lifecycle')).toEqual([
      { type: 'lifecycle', state: 'hidden', playsOn: false },
    ]);
    vi.advanceTimersByTime(1999);
    expect(app.player.open).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(await page.hears()).toEqual([released(1)]);
    // Nothing starts while hidden.
    page.load(2);
    expect(await page.hears()).toEqual([
      { type: 'player.error', seq: 2, kind: 'aborted' },
      released(2),
    ]);
    app.comeBack();
    page.load(3);
    expect(app.player.history).toEqual(['open 1', 'close 1', 'open 3']);
  });

  it('one that waited when the person left isn’t opened', async () => {
    const { app, page } = await start({ closes: false });
    page.load(1);
    page.load(2);
    app.home();
    app.player.closed();
    expect((await page.hears('player')).slice(-3)).toEqual([
      released(1),
      { type: 'player.error', seq: 2, kind: 'aborted' },
      released(2),
    ]);
    expect(app.player.history).toEqual(['open 1', 'close 1']);
  });

  it('a page that comes back in time keeps its film', async () => {
    const { app, page } = await start();
    page.load(1);
    app.home();
    app.comeBack();
    vi.advanceTimersByTime(5000);
    expect(app.player.history).toEqual(['open 1']);
    app.home();
    app.dispose();
    vi.advanceTimersByTime(5000);
    expect(app.player.history).toEqual(['open 1']);
  });

  it('on a phone the film goes on in its small window, or by its sound, when the page said so', async () => {
    const { app, page } = await start({ ui: 'touch' });
    page.load(1);
    page.say({ type: 'session.mode', onLeave: 'picture-in-picture' });
    app.home();
    expect(await page.hears('lifecycle')).toEqual([
      { type: 'lifecycle', state: 'small', playsOn: true },
    ]);
    app.comeBack();
    page.say({ type: 'session.mode', onLeave: 'sound-only', now: true });
    vi.advanceTimersByTime(5000);
    expect((await page.hears('lifecycle')).pop()).toEqual({
      type: 'lifecycle',
      state: 'hidden',
      playsOn: true,
    });
    expect(app.player.history).toEqual(['open 1']);
    // For one film: the next one stops again.
    app.comeBack();
    page.load(2);
    app.home();
    vi.advanceTimersByTime(2000);
    expect(app.player.open).toBeNull();
  });

  it('a TV has neither', async () => {
    const { app, page } = await start({ ui: 'tv' });
    page.load(1);
    await page.hears();
    const id = page.say({ type: 'session.mode', onLeave: 'picture-in-picture' });
    expect(await page.hears()).toEqual([{ type: 'error', to: id, code: 'unsupported' }]);
    app.home();
    vi.advanceTimersByTime(2000);
    expect(app.player.open).toBeNull();
  });

  it('a page loaded again starts from zero, with nothing open', async () => {
    const { app, page } = await start();
    page.load(7);
    page.hello();
    page.load(1);
    expect(app.player.history).toEqual(['open 7', 'close 7', 'open 1']);
    expect((await page.hears('player')).slice(-3).map(({ type }) => type)).toEqual([
      'player.tracks',
      'player.firstFrame',
      'player.playing',
    ]);
  });

  it('a lost renderer closes the stream; the page after it hears nothing of the one before', async () => {
    const { app, page } = await start();
    page.load(1);
    app.loseRenderer();
    expect(app.player.history).toEqual(['open 1', 'close 1']);
    page.load(2);
    expect(app.player.history).toHaveLength(2);
    app.home();
    const next = new Page(app);
    next.hello();
    expect((await next.hears()).map(({ type }) => type)).toEqual([
      'hello.ok',
      'insets',
      // The app is still hidden, and says so.
      'lifecycle',
    ]);
    expect(await page.hears()).toEqual([]);
  });
});

describe('Back, the keys, the media session', () => {
  it('one press is one message; only the page’s app.exit leaves', async () => {
    const { app, page } = await start();
    app.back();
    app.press('channelUp');
    app.media({ command: 'seek', sec: 90 });
    expect(await page.hears()).toEqual([
      { type: 'back' },
      { type: 'key', action: 'channelUp', phase: 'down' },
      { type: 'key', action: 'channelUp', phase: 'up' },
      { type: 'media', command: 'seek', sec: 90 },
    ]);
    expect(app.left).toBe(false);
    page.load(1);
    page.say({ type: 'app.exit' });
    expect(app.left).toBe(true);
    expect(app.player.open).toBeNull();
  });
});

describe('questions and answers', () => {
  it('logins', async () => {
    const { app, page } = await start();
    page.say({ type: 'secrets.set', account, secrets: { username: 'USER', password: 'PASS' } });
    page.say({ type: 'secrets.get', account });
    page.say({ type: 'secrets.delete', account });
    page.say({ type: 'secrets.get', account });
    expect(await page.hears()).toEqual([
      { type: 'ok', to: 2 },
      { type: 'secrets.value', to: 3, secrets: { username: 'USER', password: 'PASS' } },
      { type: 'ok', to: 4 },
      { type: 'secrets.value', to: 5, secrets: null },
    ]);
    page.say({ type: 'secrets.set', account, secrets: { username: 'USER' } });
    page.say({ type: 'secrets.clear' });
    expect(app.secrets.size).toBe(0);
  });

  it('the library’s copy outlives the page', async () => {
    const { app, page } = await start();
    page.say({ type: 'library.save', copy: '{"format":"salon-export"}' });
    expect(await page.hears()).toEqual([{ type: 'ok', to: 2 }]);
    app.loseRenderer();
    const next = new Page(app);
    next.hello();
    next.say({ type: 'library.load' });
    expect(await next.hears('library')).toEqual([
      { type: 'library.copy', to: 2, copy: '{"format":"salon-export"}' },
    ]);
    expect(app.library).toBe('{"format":"salon-export"}');
  });

  it('requests, and one that is given up', async () => {
    let finish = (): void => undefined;
    const { page } = await start({
      http: ({ request, url }) => {
        const answer = { ok: true, status: 201, finalUrl: url, body: '{}' } as const;
        if (request === 'quick') return answer;
        return new Promise((resolve) => {
          finish = () => resolve(answer);
        });
      },
    });
    const ask = (request: string) =>
      page.say({
        type: 'http.send',
        request,
        method: 'POST',
        url: 'http://192.0.2.10/api/v1/handoff',
        timeoutMs: 8000,
      });
    ask('quick');
    expect(await page.hears()).toMatchObject([{ to: 2, result: { ok: true, status: 201 } }]);
    ask('slow');
    page.say({ type: 'http.abort', request: 'slow' });
    finish();
    expect(await page.hears()).toEqual([
      { type: 'http.answer', to: 3, result: { ok: false, failure: 'aborted' } },
    ]);
  });

  it('without an answer of the test’s, the server can’t be reached', async () => {
    const { page } = await start();
    page.say({
      type: 'http.send',
      request: 'r',
      method: 'PUT',
      url: 'http://192.0.2.10/api/v1/handoff/ABCD',
      timeoutMs: 8000,
    });
    expect(await page.hears()).toMatchObject([{ result: { failure: 'unreachable' } }]);
  });

  it('another app, a file: done, refused, or not there', async () => {
    const open = { type: 'app.openExternal', url: FILM, mimeType: 'video/x-matroska', title: 'F' };
    const save = { type: 'app.saveFile', name: 'a.json', mimeType: 'application/json', text: '{}' };
    const ends = async (options?: FakeSalonNativeOptions) => {
      const { page } = await start(options);
      page.say(open);
      page.say(save);
      return page.hears();
    };
    expect(await ends()).toEqual([
      { type: 'ok', to: 2 },
      { type: 'ok', to: 3 },
    ]);
    expect(await ends({ openExternal: 'no-app', saveFile: 'cancelled' })).toEqual([
      { type: 'error', to: 2, code: 'no-app' },
      { type: 'error', to: 3, code: 'cancelled' },
    ]);
    expect(await ends({ facts: { features: [] } })).toEqual([
      { type: 'error', to: 2, code: 'unsupported' },
      { type: 'error', to: 3, code: 'unsupported' },
    ]);
  });

  it('refuses what isn’t in the contract, and never says it itself', async () => {
    const { app, page } = await start();
    page.say({ type: 'player.rewind' });
    expect(await page.hears()).toEqual([{ type: 'error', to: 2, code: 'unknown-type' }]);
    page.say({ type: 'error', to: 1, code: 'unknown-type' });
    expect(await page.hears()).toEqual([]);
    expect(app.heard.map(({ type }) => type)).toEqual(['hello', 'error']);
    expect(() => app.say({ type: 'player.time', seq: 1, sec: -1 })).toThrow('breaks the contract');
    expect(() => app.player.end()).toThrow('plays nothing');
  });
});
