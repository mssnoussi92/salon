// The hlsjs engine's subtitle nodes (BUG-CSP-VTT-1), alone on a `<video>` in a real Chromium under
// the app's worker and media policies (03 §7.3). hls.js using them on a playing stream, a media
// recovery included, is in hlsjs-engine.test.ts.
import type { MediaPlaylist } from 'hls.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { giveTrackNodes } from './hlsjs-track-nodes.ts';
import { assertNoViolation, watchAppMediaPolicy } from './test-support.ts';

const WAIT = { timeout: 3_000, interval: 20 };
const violations: string[] = [];
let stopWatching: () => void = () => undefined;
let video: HTMLVideoElement;

/** A subtitle playlist as hls.js lists it: the fields the nodes read. */
function playlist(name: string, more: Partial<MediaPlaylist> = {}): MediaPlaylist {
  return { name, ...more } as MediaPlaylist;
}

beforeAll(() => {
  stopWatching = watchAppMediaPolicy(violations);
});

afterAll(() => {
  stopWatching();
});

beforeEach(() => {
  video = document.createElement('video');
  document.body.append(video);
});

afterEach(() => {
  video.remove();
  assertNoViolation(violations);
});

describe('giveTrackNodes', () => {
  it('gives each track a node as hls.js makes them: kind, label, language, off, on the element', () => {
    const tracks = [
      playlist('العربية', { lang: 'ar' }),
      playlist('Français (SDH)', {
        lang: 'fr',
        characteristics:
          'public.accessibility.transcribes-spoken-dialog,public.accessibility.describes-music-and-sound',
      }),
      playlist('Subtitles 1', { lang: '' }),
    ];
    giveTrackNodes(video, tracks);
    const nodes = [...video.querySelectorAll('track')];
    expect(nodes.map((n) => [n.kind, n.label, n.srclang, n.track.mode])).toEqual([
      ['subtitles', 'العربية', 'ar', 'disabled'],
      ['captions', 'Français (SDH)', 'fr', 'disabled'],
      ['subtitles', 'Subtitles 1', '', 'disabled'],
    ]);
    expect(tracks.map((t) => t.trackNode)).toEqual(nodes);
    expect(nodes[2]?.hasAttribute('srclang')).toBe(false);
  });

  it('every src is the same blob: URL; a track that has a node keeps it', () => {
    const mine = document.createElement('track');
    const tracks = [playlist('A'), playlist('B', { trackNode: mine })];
    giveTrackNodes(video, tracks);
    giveTrackNodes(video, tracks);
    expect(tracks[1]?.trackNode).toBe(mine);
    const nodes = [...video.querySelectorAll('track')];
    expect(nodes).toHaveLength(1);
    giveTrackNodes(video, [playlist('C')]);
    const srcs = [...video.querySelectorAll('track')].map((n) => n.src);
    expect(srcs).toHaveLength(2);
    expect(srcs[0]).toMatch(/^blob:/);
    expect(srcs[1]).toBe(srcs[0]);
  });

  it('turned on, a node loads its empty WebVTT under media-src (no data: URL) and takes cues', async () => {
    const track = playlist('العربية', { lang: 'ar' });
    giveTrackNodes(video, [track]);
    const node = track.trackNode;
    if (node === undefined) throw new Error('no node');
    node.track.mode = 'showing';
    await vi.waitFor(() => {
      expect(node.readyState).toBe(HTMLTrackElement.LOADED);
    }, WAIT);
    expect(node.track.cues?.length).toBe(0);
    node.track.addCue(new VTTCue(0, 1, 'ترجمة مثال'));
    expect(node.track.cues?.length).toBe(1);
    expect(violations).toEqual([]);
  });
});
