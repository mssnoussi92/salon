import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MEDIA_DIR,
  MediaLibrary,
  livePlaylist,
  mediaFileName,
  parseMediaPlaylist,
  parseRange,
} from './media.ts';

const library = new MediaLibrary();
const text = (name: string): string => library.file(name)?.toString('utf8') ?? '';

function allFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? allFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

describe('the committed synthetic media (tools/make-test-media)', () => {
  it('stays within the 2 MB budget', () => {
    const total = allFiles(MEDIA_DIR).reduce((sum, path) => sum + statSync(path).size, 0);
    expect(total).toBeGreaterThan(100_000);
    expect(total).toBeLessThanOrEqual(2 * 1024 * 1024);
  });

  it('has an MP4, an MKV and an MPEG-TS clip', () => {
    expect(library.file('vod.mp4')?.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(library.file('vod.mkv')?.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    const ts = library.file('live.ts');
    expect(ts?.length).toBeGreaterThan(0);
    expect((ts?.length ?? 1) % 188).toBe(0);
    expect(ts?.[0]).toBe(0x47);
    expect(ts?.[188]).toBe(0x47);
  });

  it('has the two films of the Android app: a sound many devices lack, a picture all do', () => {
    const codecs = (name: string) =>
      readFileSync(join(MEDIA_DIR, name), 'latin1').match(
        /V_(?:MPEG4\/ISO\/AVC|THEORA)|A_(?:AC3|AAC)|S_TEXT\/UTF8/g,
      );
    expect(codecs('vod-sounds.mkv')).toEqual(['V_MPEG4/ISO/AVC', 'A_AC3', 'A_AAC', 'S_TEXT/UTF8']);
    expect(codecs('vod-theora.mkv')).toEqual(['V_THEORA', 'A_AAC']);
  });

  it('has a film of a minute with one full picture, for a start far after it', () => {
    const film = readFileSync(join(MEDIA_DIR, 'vod-far.mp4'));
    // The list of full pictures (`stss`): its name, 4 bytes, how many.
    expect(film.readUInt32BE(film.indexOf('stss') + 8)).toBe(1);
  });

  it('has an HLS stream with two audio renditions (fr, ar) and an Arabic WebVTT track', () => {
    const master = text('master.m3u8');
    const media = master.split('\n').filter((line) => line.startsWith('#EXT-X-MEDIA:'));
    const audio = media.filter((line) => line.includes('TYPE=AUDIO'));
    expect(audio).toHaveLength(2);
    expect(audio[0]).toContain('LANGUAGE="fr"');
    expect(audio[0]).toContain('URI="hls/audio-fr.m3u8"');
    expect(audio[1]).toContain('LANGUAGE="ar"');
    expect(audio[1]).toContain('URI="hls/audio-ar.m3u8"');
    const subtitles = media.filter((line) => line.includes('TYPE=SUBTITLES'));
    expect(subtitles).toHaveLength(1);
    expect(subtitles[0]).toContain('LANGUAGE="ar"');
    expect(subtitles[0]).toContain('URI="hls/subs-ar.m3u8"');
    expect(master).toMatch(/#EXT-X-STREAM-INF:.*AUDIO="aud",SUBTITLES="subs"\nhls\/video\.m3u8\n/);
  });

  it('has every segment its playlists list, as many for each rendition', () => {
    const counts = ['video', 'audio-fr', 'audio-ar', 'subs-ar'].map((name) => {
      const playlist = library.playlist(`hls/${name}.m3u8`);
      expect(playlist?.targetDuration).toBe(2);
      for (const segment of playlist?.segments ?? []) {
        const bytes = library.file(`hls/${segment.uri}`);
        expect(bytes?.length, segment.uri).toBeGreaterThan(0);
        // MPEG-TS segments start with the sync byte, cues with WEBVTT.
        const head = segment.uri.endsWith('.ts') ? bytes?.[0] : bytes?.subarray(0, 6).toString();
        expect(head, segment.uri).toBe(segment.uri.endsWith('.ts') ? 0x47 : 'WEBVTT');
      }
      return playlist?.segments.length;
    });
    expect(new Set(counts)).toEqual(new Set([5]));
    expect(library.durationMs()).toBe(10_000);
  });

  it('has placeholder Arabic cues tied to the MPEG-TS clock', () => {
    for (const segment of library.playlist('hls/subs-ar.m3u8')?.segments ?? []) {
      const cue = text(`hls/${segment.uri}`);
      expect(cue).toMatch(/^WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:\d+,LOCAL:00:00:00\.000\n\n/);
      expect(cue).toMatch(/\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3}\nترجمة مثال \d\n$/);
    }
  });

  it('keeps segments as .mpegts on disk (a .ts file would be read as TypeScript)', () => {
    const names = allFiles(MEDIA_DIR).map((path) => path.slice(MEDIA_DIR.length));
    expect(names.filter((name) => name.endsWith('.ts'))).toEqual([]);
    expect(names).toContain('hls/video-0.mpegts');
    expect(readFileSync(join(MEDIA_DIR, 'hls/video.m3u8'), 'utf8')).toContain('video-0.ts\n');
  });
});

describe('mediaFileName', () => {
  it('maps served names to files, .ts to .mpegts', () => {
    expect(mediaFileName('vod.mp4')).toBe('vod.mp4');
    expect(mediaFileName('live.ts')).toBe('live.mpegts');
    expect(mediaFileName('hls/audio-ar-3.ts')).toBe('hls/audio-ar-3.mpegts');
    expect(mediaFileName('hls/subs-ar-0.vtt')).toBe('hls/subs-ar-0.vtt');
  });

  it('refuses anything else', () => {
    for (const name of [
      '../package.json',
      'hls/../vod.mp4',
      'other/vod.mp4',
      'vod.exe',
      'a/b/c.ts',
      '',
    ]) {
      expect(mediaFileName(name), name).toBeUndefined();
    }
    expect(library.file('../package.json')).toBeUndefined();
    expect(library.file('missing.mp4')).toBeUndefined();
    expect(library.playlist('vod.mp4')).toBeUndefined();
  });
});

describe('parseMediaPlaylist', () => {
  it('reads the target duration and the segments', () => {
    const playlist = parseMediaPlaylist(
      '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:3.5,\na.ts\n#EXTINF:4.0,\n\nb.ts\n#EXT-X-ENDLIST\n',
    );
    expect(playlist).toEqual({
      targetDuration: 4,
      segments: [
        { duration: 3.5, uri: 'a.ts' },
        { duration: 4, uri: 'b.ts' },
      ],
    });
  });

  it('refuses a playlist without a target duration or segments', () => {
    expect(() => parseMediaPlaylist('#EXTM3U\n#EXTINF:2,\na.ts\n')).toThrow('not a media playlist');
    expect(() => parseMediaPlaylist('#EXTM3U\n#EXT-X-TARGETDURATION:2\n')).toThrow();
  });
});

describe('livePlaylist (RFC 8216 §6.2.2)', () => {
  const vod = parseMediaPlaylist(
    '#EXTM3U\n#EXT-X-TARGETDURATION:2\n' +
      ['s0', 's1', 's2', 's3', 's4'].map((s) => `#EXTINF:2.0,\n${s}.ts\n`).join(''),
  );
  const uris = (text: string) => text.split('\n').filter((line) => line.endsWith('.ts'));
  const tag = (text: string, name: string) => new RegExp(`#EXT-X-${name}:(\\d+)`).exec(text)?.[1];

  it('starts with a full window at sequence 0, without ENDLIST', () => {
    const text = livePlaylist(vod, 0, 3);
    expect(uris(text)).toEqual(['s0.ts', 's1.ts', 's2.ts']);
    expect(tag(text, 'MEDIA-SEQUENCE')).toBe('0');
    expect(tag(text, 'DISCONTINUITY-SEQUENCE')).toBe('0');
    expect(tag(text, 'TARGETDURATION')).toBe('2');
    expect(text).not.toContain('ENDLIST');
    expect(text).not.toContain('#EXT-X-DISCONTINUITY\n');
  });

  it('moves on one segment per target duration', () => {
    expect(uris(livePlaylist(vod, 1_999, 3))).toEqual(['s0.ts', 's1.ts', 's2.ts']);
    const next = livePlaylist(vod, 2_000, 3);
    expect(uris(next)).toEqual(['s1.ts', 's2.ts', 's3.ts']);
    expect(tag(next, 'MEDIA-SEQUENCE')).toBe('1');
    expect(uris(livePlaylist(vod, -5, 3))).toEqual(['s0.ts', 's1.ts', 's2.ts']);
  });

  it('loops with a discontinuity and counts the ones that left the window', () => {
    const looping = livePlaylist(vod, 6_000, 3);
    expect(uris(looping)).toEqual(['s3.ts', 's4.ts', 's0.ts']);
    expect(looping).toContain('s4.ts\n#EXT-X-DISCONTINUITY\n#EXTINF:2.000000,\ns0.ts');
    expect(tag(looping, 'DISCONTINUITY-SEQUENCE')).toBe('0');
    // Sequence 5 (the loop start) heads the window: its tag is still listed.
    const atLoop = livePlaylist(vod, 10_000, 3);
    expect(atLoop.split('\n').slice(5, 7)).toEqual(['#EXT-X-DISCONTINUITY', '#EXTINF:2.000000,']);
    expect(tag(atLoop, 'DISCONTINUITY-SEQUENCE')).toBe('0');
    // Sequence 6: the loop start has left the window.
    const after = livePlaylist(vod, 12_000, 3);
    expect(uris(after)).toEqual(['s1.ts', 's2.ts', 's3.ts']);
    expect(tag(after, 'DISCONTINUITY-SEQUENCE')).toBe('1');
    expect(after).not.toContain('#EXT-X-DISCONTINUITY\n');
  });
});

describe('parseRange (RFC 9110 §14)', () => {
  it('reads one range: a-b, a- and -suffix', () => {
    expect(parseRange('bytes=0-99', 1_000)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=900-', 1_000)).toEqual({ start: 900, end: 999 });
    expect(parseRange('bytes=990-5000', 1_000)).toEqual({ start: 990, end: 999 });
    expect(parseRange('bytes=-100', 1_000)).toEqual({ start: 900, end: 999 });
    expect(parseRange('bytes=-5000', 1_000)).toEqual({ start: 0, end: 999 });
  });

  it('answers unsatisfiable past the end or for an empty suffix', () => {
    expect(parseRange('bytes=1000-', 1_000)).toBe('unsatisfiable');
    expect(parseRange('bytes=-0', 1_000)).toBe('unsatisfiable');
    expect(parseRange('bytes=-10', 0)).toBe('unsatisfiable');
  });

  it('ignores what it does not take: no header, several ranges, other units, nonsense', () => {
    for (const header of [
      undefined,
      'bytes=0-1,5-6',
      'items=0-1',
      'bytes=5-1',
      'bytes=-',
      'bytes=a-b',
    ]) {
      expect(parseRange(header, 1_000), String(header)).toBeUndefined();
    }
  });
});
