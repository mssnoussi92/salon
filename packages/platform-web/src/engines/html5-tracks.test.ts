// Reading and picking tracks (html5-tracks.ts) over stand-in lists: the shapes Safari's audioTracks
// and every browser's textTracks have. html5-engine.test.ts reads the real ones in Chromium.
import { describe, expect, it } from 'vitest';
import {
  audioTracksOf,
  readTracks,
  selectAudioTrack,
  selectTextTrack,
  textTracksNow,
  type AudioTrackLike,
  type AudioTrackListLike,
  type TextTrackLike,
  type TrackLists,
} from './html5-tracks.ts';

/** An AudioTrack whose `enabled` writes are logged. */
function audioTrack(
  id: string,
  language: string,
  enabled: boolean,
  log: string[] = [],
  label = '',
): AudioTrackLike {
  let on = enabled;
  return {
    id,
    kind: 'main',
    label,
    language,
    get enabled() {
      return on;
    },
    set enabled(value: boolean) {
      log.push(`${id}=${String(value)}`);
      on = value;
    },
  };
}

function audioList(tracks: AudioTrackLike[]): AudioTrackListLike {
  return Object.assign(new EventTarget(), { length: tracks.length }, tracks);
}

function textTrack(id: string, kind: string, language: string, mode: TextTrackMode): TextTrackLike {
  return { id, kind, label: '', language, mode };
}

function lists(audio: AudioTrackLike[] | undefined, text: TextTrackLike[]): TrackLists {
  return {
    audio: audio === undefined ? undefined : audioList(audio),
    text: Object.assign({ length: text.length }, text),
  };
}

describe('readTracks', () => {
  it('lists audio with the element’s ids, languages and labels; the enabled one is the default', () => {
    const read = readTracks(
      lists([audioTrack('2', 'fre', true, [], 'Main'), audioTrack('', '', false)], []),
    );
    expect(read.audio).toEqual([
      { id: '2', kind: 'audio', lang: 'fre', label: 'Main', isDefault: true },
      { id: 'audio-1', kind: 'audio', isDefault: false },
    ]);
  });

  it('lists subtitles and captions only; the showing one is the default; ids fall back to the place', () => {
    const read = readTracks(
      lists(undefined, [
        textTrack('', 'metadata', '', 'hidden'),
        textTrack('', 'subtitles', 'ar', 'showing'),
        textTrack('cc', 'captions', 'en', 'disabled'),
        textTrack('ch', 'chapters', '', 'disabled'),
      ]),
    );
    expect(read).toEqual({
      audio: [],
      text: [
        { id: 'text-1', kind: 'text', lang: 'ar', isDefault: true },
        { id: 'cc', kind: 'text', lang: 'en', isDefault: false },
      ],
    });
  });

  it('leaves out the text tracks that were on the element before the source', () => {
    const old = textTrack('', 'subtitles', 'fr', 'hidden');
    const mine = textTrack('', 'subtitles', 'ar', 'disabled');
    const before = textTracksNow(lists(undefined, [old]));
    expect(readTracks(lists(undefined, [old, mine]), before).text).toEqual([
      { id: 'text-1', kind: 'text', lang: 'ar', isDefault: false },
    ]);
  });
});

describe('selectAudioTrack', () => {
  it('enables the chosen track first, then disables the others', () => {
    const log: string[] = [];
    const tracks = [audioTrack('2', 'fre', true, log), audioTrack('3', 'ara', false, log)];
    selectAudioTrack(lists(tracks, []), '3');
    expect(log).toEqual(['3=true', '2=false']);
    expect(tracks.map((t) => t.enabled)).toEqual([false, true]);
  });

  it('an unknown id, or no audio list, changes nothing', () => {
    const log: string[] = [];
    const tracks = [audioTrack('2', 'fre', true, log)];
    selectAudioTrack(lists(tracks, []), '9');
    selectAudioTrack(lists(undefined, []), '2');
    expect(log).toEqual([]);
  });

  it('finds a track by its place-based id', () => {
    const tracks = [audioTrack('', 'fre', true), audioTrack('', 'ara', false)];
    selectAudioTrack(lists(tracks, []), 'audio-1');
    expect(tracks.map((t) => t.enabled)).toEqual([false, true]);
  });
});

describe('selectTextTrack', () => {
  it('shows the chosen subtitle track, disables the others, and leaves other kinds alone', () => {
    const text = [
      textTrack('m', 'metadata', '', 'hidden'),
      textTrack('a', 'subtitles', 'ar', 'disabled'),
      textTrack('f', 'subtitles', 'fr', 'showing'),
    ];
    selectTextTrack(lists(undefined, text), 'a');
    expect(text.map((t) => t.mode)).toEqual(['hidden', 'showing', 'disabled']);
    selectTextTrack(lists(undefined, text), null);
    expect(text.map((t) => t.mode)).toEqual(['hidden', 'disabled', 'disabled']);
  });

  it('an unknown id, or one of another kind, changes nothing', () => {
    const text = [
      textTrack('m', 'metadata', '', 'hidden'),
      textTrack('a', 'subtitles', 'ar', 'showing'),
    ];
    selectTextTrack(lists(undefined, text), 'm');
    selectTextTrack(lists(undefined, text), 'zz');
    expect(text.map((t) => t.mode)).toEqual(['hidden', 'showing']);
  });
});

describe('the outside subtitles’ track (PLY-07a)', () => {
  it('is never offered, and doesn’t move the place-based ids of the source’s tracks', () => {
    // A `<track>` element's text track comes first in `textTracks`.
    const outside = textTrack('', 'subtitles', '', 'showing');
    const text = [outside, textTrack('', 'subtitles', 'fr', 'disabled')];
    const read = readTracks({ ...lists(undefined, text), outside });
    expect(read.text).toEqual([{ id: 'text-0', kind: 'text', lang: 'fr', isDefault: false }]);
  });

  it('keeps its mode when the source’s subtitles are picked or turned off', () => {
    const outside = textTrack('', 'subtitles', '', 'hidden');
    const text = [outside, textTrack('', 'subtitles', 'fr', 'disabled')];
    selectTextTrack({ ...lists(undefined, text), outside }, 'text-0');
    expect(text.map((t) => t.mode)).toEqual(['hidden', 'showing']);
    selectTextTrack({ ...lists(undefined, text), outside }, null);
    expect(text.map((t) => t.mode)).toEqual(['hidden', 'disabled']);
  });
});

describe('audioTracksOf', () => {
  it('returns the element’s list where it has one, and nothing for a missing or odd value', () => {
    const video = document.createElement('video');
    const list = audioList([]);
    Object.defineProperty(video, 'audioTracks', { value: list, configurable: true });
    expect(audioTracksOf(video)).toBe(list);
    Object.defineProperty(video, 'audioTracks', { value: undefined, configurable: true });
    expect(audioTracksOf(video)).toBeUndefined();
    Object.defineProperty(video, 'audioTracks', { value: {}, configurable: true });
    expect(audioTracksOf(video)).toBeUndefined();
  });
});
