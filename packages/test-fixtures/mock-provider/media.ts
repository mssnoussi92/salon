// The mock provider's synthetic media (QA-02; 04 §6.4): the files `tools/make-test-media` writes
// to `media/`, byte ranges over them, and the live HLS window made from the VOD playlists.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `packages/test-fixtures/mock-provider/media/`. */
export const MEDIA_DIR = fileURLToPath(new URL('./media/', import.meta.url));

/** Content types by served extension. */
export const MEDIA_TYPES: Readonly<Record<string, string>> = {
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  ts: 'video/mp2t',
  m3u8: 'application/vnd.apple.mpegurl',
  vtt: 'text/vtt; charset=utf-8',
};

/**
 * A served media name (`vod.mp4`, `master.m3u8`, `hls/video-0.ts`) → its file under `media/`.
 * Segments are served as `.ts` but stored as `.mpegts`: tsc, ESLint and Prettier read `.ts` as
 * TypeScript. Anything else (another folder, `..`) is not media.
 */
export function mediaFileName(name: string): string | undefined {
  if (!/^(hls\/)?[a-z0-9-]+\.(mp4|mkv|ts|m3u8|vtt)$/.test(name)) return undefined;
  return name.replace(/\.ts$/, '.mpegts');
}

interface MediaSegment {
  readonly duration: number;
  readonly uri: string;
}

export interface MediaPlaylist {
  readonly targetDuration: number;
  readonly segments: readonly MediaSegment[];
}

/** Reads the `#EXTINF` segments of a VOD media playlist (the ones make-test-media writes). */
export function parseMediaPlaylist(text: string): MediaPlaylist {
  let targetDuration = 0;
  const segments: MediaSegment[] = [];
  let duration: number | undefined;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('#EXT-X-TARGETDURATION:')) targetDuration = Number(line.slice(22));
    else if (line.startsWith('#EXTINF:')) duration = parseFloat(line.slice(8));
    else if (line !== '' && !line.startsWith('#') && duration !== undefined) {
      segments.push({ duration, uri: line });
      duration = undefined;
    }
  }
  if (!(targetDuration > 0) || segments.length === 0) throw new Error('not a media playlist');
  return { targetDuration, segments };
}

/**
 * A live media playlist (RFC 8216 §6.2.2): a window of `size` segments that moves on by one every
 * target duration, looping over the VOD segments. The window is full from the start, the media
 * sequence counts every segment ever published, and a discontinuity marks each loop, with
 * `EXT-X-DISCONTINUITY-SEQUENCE` counting the ones that left the window. Renditions with as many
 * segments stay aligned.
 */
export function livePlaylist(vod: MediaPlaylist, elapsedMs: number, size: number): string {
  const count = vod.segments.length;
  const last = Math.floor(Math.max(0, elapsedMs) / (vod.targetDuration * 1000)) + size - 1;
  const first = last - size + 1;
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${vod.targetDuration}`,
    `#EXT-X-MEDIA-SEQUENCE:${first}`,
    `#EXT-X-DISCONTINUITY-SEQUENCE:${first === 0 ? 0 : Math.floor((first - 1) / count)}`,
  ];
  for (let seq = first; seq <= last; seq += 1) {
    const segment = vod.segments[seq % count];
    if (segment === undefined) continue;
    if (seq > 0 && seq % count === 0) lines.push('#EXT-X-DISCONTINUITY');
    lines.push(`#EXTINF:${segment.duration.toFixed(6)},`, segment.uri);
  }
  return `${lines.join('\n')}\n`;
}

export type ByteRange = { readonly start: number; readonly end: number } | 'unsatisfiable';

/**
 * One `bytes=` range of a `size`-byte file (RFC 9110 §14): `a-b`, `a-` or `-suffix`. Undefined
 * means "send the whole file": no header, several ranges, another unit or a range that doesn't
 * parse, which a server may ignore.
 */
export function parseRange(header: string | undefined, size: number): ByteRange | undefined {
  if (header === undefined) return undefined;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (match === null) return undefined;
  const [, from = '', to = ''] = match;
  if (from === '' && to === '') return undefined;
  if (from === '') {
    const suffix = Number(to);
    return suffix === 0 || size === 0
      ? 'unsatisfiable'
      : { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(from);
  if (to !== '' && Number(to) < start) return undefined;
  if (start >= size) return 'unsatisfiable';
  return { start, end: to === '' ? size - 1 : Math.min(Number(to), size - 1) };
}

/** The committed media, read once each. */
export class MediaLibrary {
  private readonly dir: string;
  private readonly files = new Map<string, Buffer | undefined>();
  private readonly playlists = new Map<string, MediaPlaylist>();

  constructor(dir: string = MEDIA_DIR) {
    this.dir = dir;
  }

  /** The bytes of a served name, or undefined when there is no such media. */
  file(name: string): Buffer | undefined {
    const fileName = mediaFileName(name);
    if (fileName === undefined) return undefined;
    if (!this.files.has(fileName)) {
      let bytes: Buffer | undefined;
      try {
        bytes = readFileSync(join(this.dir, fileName));
      } catch {
        bytes = undefined;
      }
      this.files.set(fileName, bytes);
    }
    return this.files.get(fileName);
  }

  /** A VOD media playlist under `hls/`, parsed. */
  playlist(name: string): MediaPlaylist | undefined {
    let playlist = this.playlists.get(name);
    if (playlist === undefined) {
      const bytes = name.endsWith('.m3u8') ? this.file(name) : undefined;
      if (bytes === undefined) return undefined;
      playlist = parseMediaPlaylist(bytes.toString('utf8'));
      this.playlists.set(name, playlist);
    }
    return playlist;
  }

  /** How long the synthetic clip lasts, from the video playlist (10 s). */
  durationMs(): number {
    const video = this.playlist('hls/video.m3u8');
    if (video === undefined) throw new Error('mock provider: media/hls/video.m3u8 is missing');
    return Math.round(video.segments.reduce((sum, s) => sum + s.duration, 0) * 1000);
  }
}
