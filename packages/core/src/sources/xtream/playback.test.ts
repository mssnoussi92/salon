import { describe, expect, it } from 'vitest';
import { AppFailure, type AppError } from '../../domain/index.ts';
import type { PlaybackPrefs, PlayTarget } from '../../ports/index.ts';
import { playbackSource } from './playback.ts';

// Placeholders only (AGENTS.md rule 2). These URLs exist only inside the tests: the app never logs
// or stores one (AGENTS.md rule 12).
const BASE = 'http://provider.example:8080';
const ACCOUNT = { baseUrl: BASE, username: 'USER', password: 'PASS' };
const M3U8: PlaybackPrefs = { liveFormat: 'm3u8' };
const TS: PlaybackPrefs = { liveFormat: 'ts' };

function failureOf(run: () => unknown): AppError {
  try {
    run();
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}

describe('playbackSource: the original URL (research §2.4)', () => {
  it.each([
    [{ kind: 'live', id: '91001' }, M3U8, `${BASE}/live/USER/PASS/91001.m3u8`, 'live', 'm3u8'],
    [{ kind: 'live', id: '91001' }, TS, `${BASE}/live/USER/PASS/91001.ts`, 'live', 'ts'],
    // Live takes the profile's format, never an item's container.
    [
      { kind: 'live', id: '91001', container: 'mkv' },
      TS,
      `${BASE}/live/USER/PASS/91001.ts`,
      'live',
      'ts',
    ],
    [
      { kind: 'movie', id: '92001', container: 'mkv' },
      M3U8,
      `${BASE}/movie/USER/PASS/92001.mkv`,
      'vod',
      'mkv',
    ],
    [
      { kind: 'movie', id: '92002', container: ' MP4 ' },
      M3U8,
      `${BASE}/movie/USER/PASS/92002.mp4`,
      'vod',
      'mp4',
    ],
    [
      { kind: 'episode', id: '94001', container: 'avi' },
      TS,
      `${BASE}/series/USER/PASS/94001.avi`,
      'vod',
      'avi',
    ],
  ] as const)('%j with %j', (target, prefs, url, mode, container) => {
    expect(playbackSource(ACCOUNT, target, prefs)).toStrictEqual({ url, mode, container });
  });

  it('encodes the credentials as path segments (the redactor knows these forms)', () => {
    const account = { baseUrl: BASE, username: 'U/S R', password: 'p@ss?#%' };
    expect(playbackSource(account, { kind: 'live', id: '1' }, M3U8).url).toBe(
      `${BASE}/live/U%2FS%20R/p%40ss%3F%23%25/1.m3u8`,
    );
  });

  it('builds a new source on every call (never cached)', () => {
    const target: PlayTarget = { kind: 'movie', id: '92001', container: 'mkv' };
    const first = playbackSource(ACCOUNT, target, M3U8);
    const second = playbackSource(ACCOUNT, target, M3U8);
    expect(second).not.toBe(first);
    expect(second).toStrictEqual(first);
  });

  it.each([
    [{ kind: 'movie', id: '92001' }, M3U8, 'no-container'],
    [{ kind: 'episode', id: '94001', container: '' }, M3U8, 'no-container'],
    [{ kind: 'movie', id: '92001', container: 'mkv?x=1' }, M3U8, 'no-container'],
    [{ kind: 'movie', id: '92001', container: '../mkv' }, M3U8, 'no-container'],
    [{ kind: 'live', id: '91001' }, { liveFormat: 'rtmp' }, 'invalid-live-format'],
    [{ kind: 'live', id: '' }, M3U8, 'invalid-target'],
    [{ kind: 'movie', id: '1/../2', container: 'mkv' }, M3U8, 'invalid-target'],
    [{ kind: 'movie', id: '1?x', container: 'mkv' }, M3U8, 'invalid-target'],
    [{ kind: 'series', id: '93001', container: 'mkv' }, M3U8, 'invalid-target'],
  ])('refuses %j with %j: no URL is guessed', (target, prefs, details) => {
    expect(
      failureOf(() => playbackSource(ACCOUNT, target as PlayTarget, prefs as PlaybackPrefs)),
    ).toStrictEqual({ code: 'UNKNOWN', op: 'play', details });
  });
});
