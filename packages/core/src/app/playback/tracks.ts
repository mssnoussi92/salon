// The tracks store (DESIGN.md §10; US-44 AC1–AC3, AC7; ADR-0019 §6, ADR-0005 §7). The engine's
// lists with `trackLang` from the TrackPolicy; the selected ids keep the user's pick or the current
// id while that track exists, else the engine's default. With a policy and no user pick, its
// choice (PLY-01f's `createTrackPolicy`) is applied through selectAudio/selectText, never a reload,
// credited to `'auto'`, or to `'user'` for the item's remembered choice. Which track an engine
// really selects is GA-10 (UNVERIFIED): until then the default is the track marked `isDefault`.
// The outside subtitles (PLY-07a; DESIGN.md §10.2) come last in the text list, by their label. While
// they are on they are the user's pick, the engine's own subtitles stay off, and the policy, which
// never sees them, still chooses the sound but no subtitles; another pick turns them off.
import type {
  Logger,
  PlaybackTrack,
  PlaybackTracks,
  PlayContext,
  PlayerEngine,
  Track,
} from '../../ports/index.ts';
import { writable } from '../../ports/index.ts';
import type { OutsideTextPart, TracksModel } from './internal.ts';
import { OUTSIDE_TEXT_ID, type TrackChoice, type TrackPolicy } from './types.ts';

const NO_TRACKS: PlaybackTracks = {
  audio: [],
  text: [],
  audioId: null,
  textId: null,
  audioBy: 'engine',
  textBy: 'engine',
};

const has = (list: readonly Track[], id: string): boolean => list.some((t) => t.id === id);

/** The engine's own text tracks: the list without the outside subtitles. */
const ownText = (list: readonly PlaybackTrack[]): readonly PlaybackTrack[] =>
  list.filter((t) => t.id !== OUTSIDE_TEXT_ID);

export function createTracksModel(deps: {
  readonly log: Logger;
  readonly policy?: TrackPolicy;
  readonly outside?: OutsideTextPart;
}): TracksModel {
  const { log, policy, outside } = deps;
  const store = writable<PlaybackTracks>(NO_TRACKS);
  let engine: PlayerEngine | null = null;
  let ctx: PlayContext | null = null;
  /** The user picked a track during this playback: the policy is done (US-44 AC7). */
  let picked = false;
  /** Bumped by every update, begin and reset: an older policy answer is dropped. */
  let asked = 0;

  const withLang = (track: Track): PlaybackTrack => {
    const trackLang = policy?.langOf(track);
    return trackLang === undefined ? track : { ...track, trackLang };
  };

  /** The engine's text list with the outside subtitles after it, when there are any. */
  const withOutside = (own: readonly PlaybackTrack[]): readonly PlaybackTrack[] => {
    const extra = outside?.track() ?? null;
    return extra === null ? own : [...own, extra];
  };
  const outsideOn = (): boolean => outside?.showing() === true;

  /**
   * An engine may report its tracks from inside a select call (hls.js does when it switches at
   * once): `update` has then written the store with the engine's new report, so each write below
   * starts from the store as it is after the call, never from a copy taken before it (US-44b).
   */
  function apply(on: PlayerEngine, choice: TrackChoice): void {
    const { audioId, textId, audioBy = 'auto', textBy = 'auto' } = choice;
    const before = store.get();
    if (audioId !== undefined && has(before.audio, audioId)) {
      if (audioId !== before.audioId || before.audioBy !== audioBy) on.selectAudio(audioId);
      store.set({ ...store.get(), audioId, audioBy });
    }
    // The outside subtitles, while on, are the user's: the policy turns nothing on or off.
    if (outsideOn()) return;
    const now = store.get();
    if (textId !== undefined && (textId === null || has(ownText(now.text), textId))) {
      if (textId !== now.textId || now.textBy !== textBy) on.selectText(textId);
      store.set({ ...store.get(), textId, textBy });
    }
  }

  function ask(on: PlayerEngine, at: PlayContext): void {
    if (policy === undefined || picked) return;
    const turn = (asked += 1);
    const { audio, text, audioId } = store.get();
    let answer: TrackChoice | Promise<TrackChoice>;
    try {
      answer = policy.choose({ audio, text: ownText(text), audioId }, at);
    } catch {
      log.warn('playback: track policy failed');
      return;
    }
    Promise.resolve(answer).then(
      (choice) => {
        if (turn === asked && !picked) apply(on, choice);
      },
      () => {
        log.warn('playback: track policy failed');
      },
    );
  }

  return {
    store,
    begin(next, nextCtx) {
      engine = next;
      ctx = nextCtx;
      picked = false;
      asked += 1;
      // The item's outside subtitles, if any, are listed (and on) while it loads again.
      const on = outsideOn();
      store.set({
        ...NO_TRACKS,
        text: withOutside([]),
        textId: on ? OUTSIDE_TEXT_ID : null,
        textBy: on ? 'user' : 'engine',
      });
    },
    adopt(nextCtx) {
      ctx = nextCtx;
    },
    update(tracks) {
      if (engine === null || ctx === null) return;
      const prev = store.get();
      const audio = tracks.audio.map(withLang);
      const text = withOutside(tracks.text.map(withLang));
      const keepAudio = prev.audioId !== null && has(audio, prev.audioId);
      const on = outsideOn();
      // Subtitles off by a choice (user or policy) stay off; an id is kept while its track exists.
      // The outside subtitles, while on, stay the user's pick.
      const keepText = prev.textId === null ? prev.textBy !== 'engine' : has(text, prev.textId);
      const textId = on
        ? OUTSIDE_TEXT_ID
        : keepText
          ? prev.textId
          : (text.find((t) => t.isDefault === true)?.id ?? null);
      // What else the engine says with its lists goes on: `soundLost` (types.ts).
      store.set({
        ...tracks,
        audio,
        text,
        audioId: keepAudio
          ? prev.audioId
          : ((audio.find((t) => t.isDefault === true) ?? audio[0])?.id ?? null),
        audioBy: keepAudio ? prev.audioBy : 'engine',
        textId,
        textBy: on ? 'user' : keepText ? prev.textBy : 'engine',
      });
      // The outside subtitles on: an engine that shows a track of its own by default hides it.
      if (on && tracks.text.some((t) => t.isDefault === true)) engine.selectText(null);
      ask(engine, ctx);
    },
    select(kind, id) {
      if (engine === null || ctx === null) return;
      const now = store.get();
      // The pick ends the policy before the engine call, which may report the tracks at once (see
      // `apply`): that report is kept, and the policy isn't asked about it.
      if (kind === 'audio') {
        const track = id === null ? undefined : now.audio.find((t) => t.id === id);
        if (track === undefined) return;
        picked = true;
        engine.selectAudio(track.id);
        store.set({ ...store.get(), audioId: track.id, audioBy: 'user' });
        remember(ctx, 'audio', track, now.audio.indexOf(track));
        return;
      }
      if (id === OUTSIDE_TEXT_ID) {
        // The outside subtitles: on, the engine's own off. Not remembered for the item: the file
        // goes with the session (PLY-07a).
        if (outside?.track() == null) return;
        picked = true;
        engine.selectText(null);
        outside.show(true);
        store.set({ ...store.get(), textId: OUTSIDE_TEXT_ID, textBy: 'user' });
        return;
      }
      const track = id === null ? null : now.text.find((t) => t.id === id);
      if (track === undefined) return;
      picked = true;
      outside?.show(false);
      engine.selectText(id);
      store.set({ ...store.get(), textId: id, textBy: 'user' });
      remember(ctx, 'text', track, track === null ? -1 : now.text.indexOf(track));
    },
    outsideAdded() {
      if (engine === null || outside === undefined) return;
      const on = outside.showing();
      // On, they are the user's pick: the policy is done for this playback, and the engine's own
      // subtitles go off, so only one shows.
      if (on) {
        picked = true;
        const now = store.get().textId;
        if (now !== null && now !== OUTSIDE_TEXT_ID) engine.selectText(null);
      }
      const after = store.get();
      store.set({
        ...after,
        text: withOutside(ownText(after.text)),
        ...(on ? { textId: OUTSIDE_TEXT_ID, textBy: 'user' as const } : {}),
      });
    },
    reset() {
      engine = null;
      ctx = null;
      picked = false;
      asked += 1;
      store.set(NO_TRACKS);
    },
  };

  function remember(
    at: PlayContext,
    kind: 'audio' | 'text',
    track: PlaybackTrack | null,
    index: number,
  ): void {
    try {
      policy?.remember?.(at, kind, track, index);
    } catch {
      log.warn('playback: track policy failed');
    }
  }
}
