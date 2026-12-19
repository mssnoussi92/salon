// The hls.js track mapping on its own (hlsjs-tracks.ts), over a stand-in for an `Hls` instance;
// hlsjs-engine.test.ts lists and switches the mock provider's real renditions.
import { describe, expect, it } from 'vitest';
import {
  readHlsTracks,
  selectHlsAudio,
  selectHlsText,
  type HlsTrackState,
} from './hlsjs-tracks.ts';

function state(overrides: Partial<HlsTrackState> = {}): HlsTrackState {
  return {
    audioTracks: [
      { name: 'Français', lang: 'fr' },
      { name: 'العربية', lang: 'ar' },
    ],
    audioTrack: 0,
    subtitleTracks: [{ name: 'Arabic', lang: 'ar' }, { name: '' }],
    subtitleTrack: -1,
    subtitleDisplay: true,
    ...overrides,
  };
}

describe('readHlsTracks', () => {
  it('lists the renditions with their language and name; the one playing is the default', () => {
    expect(readHlsTracks(state())).toEqual({
      audio: [
        { id: 'audio-0', kind: 'audio', lang: 'fr', label: 'Français', isDefault: true },
        { id: 'audio-1', kind: 'audio', lang: 'ar', label: 'العربية', isDefault: false },
      ],
      text: [
        { id: 'text-0', kind: 'text', lang: 'ar', label: 'Arabic', isDefault: false },
        { id: 'text-1', kind: 'text', isDefault: false },
      ],
    });
  });

  it('leaves out an empty language or name', () => {
    const tracks = readHlsTracks(state({ audioTracks: [{ name: '', lang: '' }] }));
    expect(tracks.audio).toEqual([{ id: 'audio-0', kind: 'audio', isDefault: true }]);
  });

  it('a subtitle track is the default only while it shows', () => {
    expect(readHlsTracks(state({ subtitleTrack: 1 })).text.map((t) => t.isDefault)).toEqual([
      false,
      true,
    ]);
    expect(
      readHlsTracks(state({ subtitleTrack: 1, subtitleDisplay: false })).text.map(
        (t) => t.isDefault,
      ),
    ).toEqual([false, false]);
  });

  it('no stream yet: nothing', () => {
    expect(readHlsTracks(state({ audioTracks: [], audioTrack: -1, subtitleTracks: [] }))).toEqual({
      audio: [],
      text: [],
    });
  });
});

describe('selectHlsAudio', () => {
  it('switches to the rendition the id names', () => {
    const hls = state();
    selectHlsAudio(hls, 'audio-1');
    expect(hls.audioTrack).toBe(1);
  });

  it('leaves the rendition playing alone, and ignores an id it did not make', () => {
    const hls = state({ audioTrack: 1 });
    let sets = 0;
    const watched = {
      ...hls,
      get audioTrack() {
        return 1;
      },
      set audioTrack(_value: number) {
        sets += 1;
      },
    };
    for (const id of ['audio-1', 'audio-2', 'text-0', 'audio-', 'audio-01x', '']) {
      selectHlsAudio(watched, id);
    }
    expect(sets).toBe(0);
  });
});

describe('selectHlsText', () => {
  it('shows the track the id names, turning the display on', () => {
    const hls = state({ subtitleDisplay: false });
    selectHlsText(hls, 'text-0');
    expect(hls).toMatchObject({ subtitleTrack: 0, subtitleDisplay: true });
  });

  it('null turns subtitles off', () => {
    const hls = state({ subtitleTrack: 0 });
    selectHlsText(hls, null);
    expect(hls.subtitleTrack).toBe(-1);
    selectHlsText(hls, null);
    expect(hls.subtitleTrack).toBe(-1);
  });

  it('ignores an id it did not make', () => {
    const hls = state({ subtitleTrack: 0, subtitleDisplay: false });
    for (const id of ['text-2', 'audio-0', 'text-x']) selectHlsText(hls, id);
    expect(hls).toMatchObject({ subtitleTrack: 0, subtitleDisplay: false });
  });
});
