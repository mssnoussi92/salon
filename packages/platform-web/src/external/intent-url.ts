// Chrome's `intent:` URL for a stream (US-45d; PRD US-45 AC2, PLY-13): what a browser on Android
// navigates to so that Android offers the stream to a video player (VLC, MX Player…), through
// Chrome's intent syntax:
//   intent://provider.example:8080/movie/USER/PASS/1.avi#Intent;scheme=http;type=video/x-msvideo;
//     S.title=<title>;S.browser_fallback_url=<Salon's page>;end
// - The data part is the stream URL without its scheme and fragment (a fragment never reaches the
//   server, and Android reads the intent from the last `#`). It stays as the source wrote it,
//   already percent-encoded (core/sources/xtream encodes the account in the path).
// - Every value is percent-encoded, so a `;`, `#` or `=` in a title can't end it early; Android
//   decodes each value (`Intent.parseUri`).
// - `type` is a video MIME type, so Android lists the apps that play video and not the browser.
// - `S.browser_fallback_url` is where Chrome goes when no app takes it: Salon's page, never the
//   stream URL (left to itself, Chrome may load an http data URL in the tab).
// No `package`: whichever video player the household has.
// The URL holds the account's password: it goes to the browser's navigation only, never to a
// log, storage, a route or history (AGENTS.md rule 12).
import type { PlaybackSource } from '@salon/core/ports';

/**
 * The type each container is announced with (lower case, as the provider reports it). HLS (`m3u8`)
 * and anything else get `video/*`: HLS's own types are application types that some players don't
 * list, and every video player lists `video/*` (Android matches it against any `video/` type).
 */
const VIDEO_TYPES: Readonly<Record<string, string>> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  ts: 'video/mp2t',
  webm: 'video/webm',
  mov: 'video/quicktime',
  flv: 'video/x-flv',
  wmv: 'video/x-ms-wmv',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  '3gp': 'video/3gpp',
};

const ANY_VIDEO = 'video/*';

/** The video MIME type the intent carries for a container. */
export function videoTypeOf(container: string): string {
  return VIDEO_TYPES[container.toLowerCase()] ?? ANY_VIDEO;
}

export interface IntentFacts {
  /** The item's name (provider text), the other app's title: VLC and MX Player read `title`. */
  readonly title: string;
  /** Where Chrome comes back to when no app takes the stream: Salon's page as it is now. */
  readonly fallback: string;
}

/** A value of the intent, percent-encoded; null when it can't be (a lone surrogate in a title). */
function encoded(value: string): string | null {
  try {
    return encodeURIComponent(value);
  } catch {
    return null;
  }
}

/** An http(s) URL, or null. */
function webUrl(text: string): URL | null {
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/**
 * The `intent:` URL that hands `source` to a video player; null when the stream isn't an http(s)
 * URL. An empty title is left out; a fallback that isn't http(s) is left out (Chrome would ignore
 * it).
 */
export function intentUrlOf(source: PlaybackSource, facts: IntentFacts): string | null {
  const stream = webUrl(source.url);
  if (stream === null) return null;
  const scheme = stream.protocol.slice(0, -1);
  stream.hash = '';
  // "//host:port/path?query": the scheme goes in the intent's `scheme` field.
  const data = stream.href.slice(stream.protocol.length);
  const fields = [`scheme=${scheme}`, `type=${videoTypeOf(source.container)}`];
  const title = facts.title === '' ? null : encoded(facts.title);
  if (title !== null) fields.push(`S.title=${title}`);
  const back = webUrl(facts.fallback);
  const fallback = back === null ? null : encoded(back.href);
  if (fallback !== null) fields.push(`S.browser_fallback_url=${fallback}`);
  return `intent:${data}#Intent;${fields.join(';')};end`;
}
