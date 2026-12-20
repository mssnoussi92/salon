// Chrome's `intent:` URL for a stream (US-45d): the data part, the escaping, the MIME type per
// container, the fallback to Salon's page. Placeholder URLs only (provider.example, USER, PASS).
import type { PlaybackSource } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { intentUrlOf, videoTypeOf } from './intent-url.ts';

const SALON = 'http://192.0.2.10:8080/#/movie/42';

const vod = (container: string, url?: string): PlaybackSource => ({
  url: url ?? `http://provider.example:8080/movie/USER/PASS/42.${container}`,
  mode: 'vod',
  container,
});

/** Android's reading of the intent's fields: `name=value` between `#Intent;` and `;end`. */
function fieldsOf(intent: string): Record<string, string> {
  const at = intent.lastIndexOf('#');
  expect(intent.startsWith('#Intent;', at)).toBe(true);
  expect(intent.endsWith(';end')).toBe(true);
  const fields: Record<string, string> = {};
  for (const part of intent.slice(at + '#Intent;'.length, -';end'.length).split(';')) {
    const eq = part.indexOf('=');
    fields[part.slice(0, eq)] = decodeURIComponent(part.slice(eq + 1));
  }
  return fields;
}

/** What Android rebuilds as the intent's data: the scheme, then what follows `intent:`. */
const dataOf = (intent: string): string =>
  `${fieldsOf(intent).scheme ?? ''}:${intent.slice('intent:'.length, intent.lastIndexOf('#'))}`;

describe('intentUrlOf (US-45d)', () => {
  it('a film: the stream as the data, its scheme, a video type and the fallback to Salon', () => {
    const intent = intentUrlOf(vod('avi'), { title: 'Film', fallback: SALON });
    expect(intent).toBe(
      'intent://provider.example:8080/movie/USER/PASS/42.avi#Intent;scheme=http;' +
        'type=video/x-msvideo;S.title=Film;' +
        'S.browser_fallback_url=http%3A%2F%2F192.0.2.10%3A8080%2F%23%2Fmovie%2F42;end',
    );
    expect(intent === null ? '' : dataOf(intent)).toBe(vod('avi').url);
    expect(fieldsOf(intent ?? '')['S.browser_fallback_url']).toBe(SALON);
  });

  it('https keeps its scheme; a query stays in the data; a fragment is dropped', () => {
    const url = 'https://provider.example/live/USER/PASS/7.m3u8?token=abc#frag';
    const intent = intentUrlOf(
      { url, mode: 'live', container: 'm3u8' },
      { title: 'Ch', fallback: SALON },
    );
    expect(
      intent?.startsWith('intent://provider.example/live/USER/PASS/7.m3u8?token=abc#Intent;'),
    ).toBe(true);
    expect(fieldsOf(intent ?? '').scheme).toBe('https');
    expect(dataOf(intent ?? '')).toBe('https://provider.example/live/USER/PASS/7.m3u8?token=abc');
    // Only the intent's own `#`: Android reads the fields from the last one.
    expect(intent?.split('#')).toHaveLength(2);
  });

  it('an account already percent-encoded in the path stays as the source wrote it', () => {
    const url = 'http://provider.example:8080/movie/US%3BER/P%23A%25SS/42.mkv';
    const intent = intentUrlOf(vod('mkv', url), { title: 'Film', fallback: SALON });
    expect(dataOf(intent ?? '')).toBe(url);
    expect(intent?.split('#')).toHaveLength(2);
  });

  it('a title with ; # = & and Arabic or French letters is escaped and reads back whole', () => {
    const title = 'Le film ; #1 = « été » & فيلم';
    const intent = intentUrlOf(vod('mkv'), { title, fallback: SALON });
    expect(intent?.split('#')).toHaveLength(2);
    expect(intent?.split(';end')).toHaveLength(2);
    expect(fieldsOf(intent ?? '')['S.title']).toBe(title);
  });

  it('an empty title, or one that cannot be encoded (a lone surrogate), is left out', () => {
    for (const title of ['', 'bad \uD800 title']) {
      const fields = fieldsOf(intentUrlOf(vod('mp4'), { title, fallback: SALON }) ?? '');
      expect(fields).not.toHaveProperty('S.title');
      expect(fields.type).toBe('video/mp4');
    }
  });

  it('the fallback is Salon’s page, only when it is http(s); never the stream URL', () => {
    const none = fieldsOf(intentUrlOf(vod('mp4'), { title: 'F', fallback: 'about:blank' }) ?? '');
    expect(none).not.toHaveProperty('S.browser_fallback_url');
    const bad = fieldsOf(intentUrlOf(vod('mp4'), { title: 'F', fallback: 'not a url' }) ?? '');
    expect(bad).not.toHaveProperty('S.browser_fallback_url');
    const fields = fieldsOf(intentUrlOf(vod('mp4'), { title: 'F', fallback: SALON }) ?? '');
    expect(fields['S.browser_fallback_url']).toBe(SALON);
    expect(fields['S.browser_fallback_url']).not.toContain('provider.example');
  });

  it('a stream that is not http(s), or not a URL, gives null', () => {
    for (const url of ['rtmp://provider.example/live/1', 'file:///tmp/1.mkv', 'not a url', '']) {
      expect(intentUrlOf(vod('mkv', url), { title: 'F', fallback: SALON }), url).toBeNull();
    }
  });
});

describe('videoTypeOf (US-45d): a video MIME type for each container', () => {
  it.each([
    ['mp4', 'video/mp4'],
    ['m4v', 'video/mp4'],
    ['MKV', 'video/x-matroska'],
    ['avi', 'video/x-msvideo'],
    ['ts', 'video/mp2t'],
    ['webm', 'video/webm'],
    ['mov', 'video/quicktime'],
    ['m3u8', 'video/*'],
    ['', 'video/*'],
    ['xyz', 'video/*'],
  ])('%s → %s', (container, type) => {
    expect(videoTypeOf(container)).toBe(type);
  });

  it('the intent carries it', () => {
    const live: PlaybackSource = {
      url: 'http://provider.example:8080/live/USER/PASS/7.ts',
      mode: 'live',
      container: 'ts',
    };
    expect(fieldsOf(intentUrlOf(live, { title: 'Ch', fallback: SALON }) ?? '').type).toBe(
      'video/mp2t',
    );
  });
});
