// The passive line after an automatic choice (US-44a; PLY-06; 05 §4.18): subtitles turned on, or a
// sound other than the engine's own, said once per playback for 4 s; a pick of the user's ends it.
// The tracks store is written as the PlaybackController writes it (tracks.ts): the engine's lists
// first, credited to the engine, then the policy's choice, then the engine's report after the
// switch, where `isDefault` follows the track playing now (GA-10).
import { writable, type PlaybackTrack, type PlaybackTracks } from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import { manualClock } from '../player/test-support.tsx';
import { AUTO_LINE_MS, watchAutoChoice, type AutoLine } from './auto-line.ts';

const FR: PlaybackTrack = { id: 'a0', kind: 'audio', lang: 'fr', trackLang: 'fr', isDefault: true };
const AR: PlaybackTrack = { id: 'a1', kind: 'audio', lang: 'ar', trackLang: 'ar' };
const SUB: PlaybackTrack = { id: 't0', kind: 'text', lang: 'ar', trackLang: 'ar' };

const NOTHING: PlaybackTracks = {
  audio: [],
  text: [],
  audioId: null,
  textId: null,
  audioBy: 'engine',
  textBy: 'engine',
};

/** What the engine reports when the stream starts: French plays, no subtitles. */
const STARTED: PlaybackTracks = {
  audio: [FR, AR],
  text: [SUB],
  audioId: 'a0',
  textId: null,
  audioBy: 'engine',
  textBy: 'engine',
};

let watching: AutoLine | undefined;
afterEach(() => watching?.dispose());

function setUp(start: PlaybackTracks = NOTHING) {
  const tracks = writable(start);
  const clock = manualClock();
  watching = watchAutoChoice(tracks, clock);
  return { tracks, clock, line: watching.line };
}

describe('watchAutoChoice', () => {
  it('says the subtitles the preferences turned on, for 4 s, then goes', () => {
    const { tracks, clock, line } = setUp();
    tracks.set(STARTED);
    expect(line.get()).toBeNull();
    tracks.set({ ...STARTED, textId: 't0', textBy: 'auto' });
    expect(line.get()).toEqual({ kind: 'text', track: SUB, list: [SUB] });
    clock.advance(AUTO_LINE_MS - 1);
    expect(line.get()).not.toBeNull();
    clock.advance(1);
    expect(line.get()).toBeNull();
  });

  it('says a sound other than the engine’s own, and keeps it once the engine has switched', () => {
    const { tracks, clock, line } = setUp();
    tracks.set(STARTED);
    tracks.set({ ...STARTED, audioId: 'a1', audioBy: 'auto' });
    expect(line.get()).toMatchObject({ kind: 'audio', track: AR });
    // The engine reports again after the switch: Arabic is the one playing now.
    tracks.set({
      ...STARTED,
      audio: [
        { ...FR, isDefault: false },
        { ...AR, isDefault: true },
      ],
      audioId: 'a1',
      audioBy: 'auto',
    });
    expect(line.get()).toMatchObject({ kind: 'audio', track: { id: 'a1' } });
    clock.advance(AUTO_LINE_MS);
    expect(line.get()).toBeNull();
  });

  it('stays quiet when the preferences keep the engine’s sound and leave subtitles off', () => {
    const { tracks, line } = setUp();
    tracks.set(STARTED);
    tracks.set({ ...STARTED, audioBy: 'auto', textBy: 'auto' });
    expect(line.get()).toBeNull();
  });

  it('stays quiet for a sound when it never saw the engine’s own', () => {
    const { line } = setUp({ ...STARTED, audioId: 'a1', audioBy: 'auto' });
    expect(line.get()).toBeNull();
  });

  it('says each choice once per playback: a track list that changes again stays quiet', () => {
    const { tracks, clock, line } = setUp();
    tracks.set(STARTED);
    const on: PlaybackTracks = { ...STARTED, textId: 't0', textBy: 'auto' };
    tracks.set(on);
    clock.advance(AUTO_LINE_MS);
    // Live HLS reports its lists again; the same choice is applied again.
    tracks.set({ ...on, text: [{ ...SUB, label: 'العربية' }] });
    expect(line.get()).toBeNull();
    expect(clock.pending()).toBe(0);
  });

  it('a pick of the user’s ends the line at once', () => {
    const { tracks, clock, line } = setUp();
    tracks.set(STARTED);
    tracks.set({ ...STARTED, textId: 't0', textBy: 'auto' });
    expect(line.get()).not.toBeNull();
    tracks.set({ ...STARTED, textId: null, textBy: 'user' });
    expect(line.get()).toBeNull();
    expect(clock.pending()).toBe(0);
  });

  it('the next playback starts afresh: its choices are said again', () => {
    const { tracks, clock, line } = setUp();
    tracks.set(STARTED);
    tracks.set({ ...STARTED, textId: 't0', textBy: 'auto' });
    clock.advance(AUTO_LINE_MS);
    tracks.set(NOTHING);
    tracks.set(STARTED);
    tracks.set({ ...STARTED, textId: 't0', textBy: 'auto' });
    expect(line.get()).toMatchObject({ kind: 'text' });
  });

  it('dispose hides the line and stops following', () => {
    const { tracks, clock, line } = setUp();
    tracks.set(STARTED);
    tracks.set({ ...STARTED, textId: 't0', textBy: 'auto' });
    watching?.dispose();
    expect(line.get()).toBeNull();
    expect(clock.pending()).toBe(0);
    tracks.set(NOTHING);
    tracks.set(STARTED);
    tracks.set({ ...STARTED, audioId: 'a1', audioBy: 'auto' });
    expect(line.get()).toBeNull();
  });
});
