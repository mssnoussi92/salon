// Track preferences (PLY-01f; ADR-0019 §6, ADR-0005 §7; PRD US-44 AC1–AC8; DESIGN.md §10.1): the
// rules on the policy alone, the item's remembered choice, the menus' call, and the policy inside
// the controller on the fake engines (late tracks, no reload).
import { afterEach, describe, expect, it } from 'vitest';
import type {
  ItemKey,
  ItemPrefs,
  LangTag,
  TrackChoice as Remembered,
  TrackPreferences,
} from '../../domain/index.ts';
import type { PlaybackTrack, PlayContext, Track } from '../../ports/index.ts';
import { flush } from './testing/fake-clock.ts';
import { createFakeLogger } from './testing/fake-platform.ts';
import { channelList, film, keyOf, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs } from './testing/spec.ts';
import { trackLangOf } from './track-langs.ts';
import { chooseTrack, createTrackPolicy, type ItemTrackMemory } from './track-policy.ts';
import type { TrackChoice, TrackLists, TrackPolicy } from './types.ts';

const NOW = 1_700_000_000_000;
const clock = { now: () => NOW };

const FILM = vodContext(film());
const OTHER_FILM = vodContext(film('202'));

const audio = (id: string, more: Omit<Track, 'id' | 'kind'> = {}): Track => ({
  id,
  kind: 'audio',
  ...more,
});
const text = (id: string, more: Omit<Track, 'id' | 'kind'> = {}): Track => ({
  id,
  kind: 'text',
  ...more,
});

/** The lists as the tracks store passes them: `trackLang` set, the default audio selected. */
function lists(audioList: readonly Track[], textList: readonly Track[] = []): TrackLists {
  const withLang = (t: Track): PlaybackTrack => {
    const trackLang = trackLangOf(t);
    return trackLang === undefined ? t : { ...t, trackLang };
  };
  const a = audioList.map(withLang);
  return {
    audio: a,
    text: textList.map(withLang),
    audioId: (a.find((t) => t.isDefault === true) ?? a[0])?.id ?? null,
  };
}

const hinted = (langHint: readonly LangTag[], ctx: PlayContext = FILM): PlayContext => ({
  ...ctx,
  langHint,
});

/** A policy with no memory answers at once. */
function choose(
  l: TrackLists,
  ctx: PlayContext = FILM,
  prefs?: TrackPreferences,
): TrackChoice | Promise<TrackChoice> {
  const policy = createTrackPolicy({
    log: createFakeLogger().log,
    clock,
    ...(prefs === undefined ? {} : { prefs: () => prefs }),
  });
  return policy.choose(l, ctx);
}

const FR = audio('a-fr', { lang: 'fre', label: 'Français' });
const AR = audio('a-ar', { lang: 'ara', label: 'العربية' });
const EN = audio('a-en', { lang: 'eng', label: 'English', isDefault: true });
const TR = audio('a-tr', { lang: 'tur', label: 'Türkçe', isDefault: true });
const S_AR = text('t-ar', { lang: 'ar' });
const S_FR = text('t-fr', { label: 'Français' });
const S_EN = text('t-en', { lang: 'en' });

describe('audio: the first track in the audio order, FR → AR → EN (US-44 AC4)', () => {
  it('picks French over the engine’s English default, then Arabic, then English', () => {
    expect(choose(lists([EN, AR, FR]))).toEqual({ audioId: 'a-fr' });
    expect(choose(lists([EN, AR]))).toEqual({ audioId: 'a-ar' });
    expect(choose(lists([TR, EN]))).toEqual({ audioId: 'a-en' });
  });

  it('leaves the engine’s track when no track has a recognised language', () => {
    expect(
      choose(lists([TR, audio('a2', { lang: 'und' }), audio('a3', { label: 'Track 3' })])),
    ).toEqual({});
    expect(choose(lists([]))).toEqual({});
  });

  it('follows the device setting, read at each choice (US-44 AC8)', () => {
    let prefs: TrackPreferences = { audio: ['ar', 'fr', 'en'], subtitles: [], autoSubtitles: true };
    const policy = createTrackPolicy({ log: createFakeLogger().log, clock, prefs: () => prefs });
    expect(policy.choose(lists([FR, AR]), FILM)).toEqual({ audioId: 'a-ar' });
    prefs = { ...prefs, audio: ['en', 'fr'] };
    expect(policy.choose(lists([FR, AR, EN]), FILM)).toEqual({ audioId: 'a-en' });
  });
});

describe('subtitles: on for another language, AR → FR → EN (US-44 AC5)', () => {
  it('stay off when the audio is in a household language', () => {
    expect(choose(lists([FR], [S_AR, S_FR]))).toEqual({ audioId: 'a-fr', textId: null });
    expect(choose(lists([EN], [S_AR]), hinted(['sub']))).toEqual({
      audioId: 'a-en',
      textId: null,
    });
  });

  it('turn on in the subtitle order when the audio is another language', () => {
    expect(choose(lists([TR], [S_EN, S_FR, S_AR]))).toEqual({ textId: 't-ar' });
    expect(choose(lists([TR], [S_EN, S_FR]))).toEqual({ textId: 't-fr' });
    expect(choose(lists([TR], [S_EN]))).toEqual({ textId: 't-en' });
    // The track's own language wins over the category's.
    expect(choose(lists([TR], [S_AR]), hinted(['fr']))).toEqual({ textId: 't-ar' });
  });

  it('stay off when no subtitle track matches, or the switch is off', () => {
    expect(choose(lists([TR], [text('t-tr', { lang: 'tr' })]))).toEqual({ textId: null });
    const off: TrackPreferences = {
      audio: ['fr', 'ar', 'en'],
      subtitles: ['ar'],
      autoSubtitles: false,
    };
    expect(choose(lists([TR], [S_AR]), FILM, off)).toEqual({ textId: null });
  });

  it('follow the subtitle order of the setting, and leave the engine’s with no text track', () => {
    const prefs: TrackPreferences = {
      audio: ['fr', 'ar', 'en'],
      subtitles: ['en', 'fr', 'ar'],
      autoSubtitles: true,
    };
    expect(choose(lists([TR], [S_AR, S_FR, S_EN]), FILM, prefs)).toEqual({ textId: 't-en' });
    expect(choose(lists([TR], []))).toEqual({});
  });

  it('count a language left out of the audio order as another language', () => {
    const prefs: TrackPreferences = { audio: ['en'], subtitles: ['ar', 'fr'], autoSubtitles: true };
    expect(choose(lists([FR], [S_FR, S_AR]), FILM, prefs)).toEqual({ textId: 't-ar' });
  });
});

describe('the category hint when tracks carry no language (US-44 AC6)', () => {
  const PLAIN_AUDIO = [audio('a0', { label: 'Audio 1', isDefault: true })];
  const PLAIN_TEXT = [text('t0', { label: 'Subtitles 1' }), text('t1', { label: 'Subtitles 2' })];

  it.each([
    [['sub'], 't0'],
    [['sub', 'fr'], 't0'],
    [['other'], 't0'],
    [['fr'], null],
    [['ar'], null],
    [['en'], null],
    [['dub-ar'], null],
    [['fr', 'other'], null],
    [[], null],
  ] as const)('tags %j give subtitles %s', (tags, expected) => {
    expect(choose(lists(PLAIN_AUDIO, PLAIN_TEXT), hinted(tags))).toEqual({ textId: expected });
  });

  it('turns on the text track the engine shows by default, if any', () => {
    const shown = [
      text('t0', { label: 'Subtitles 1' }),
      text('t1', { label: 'Subtitles 2', isDefault: true }),
    ];
    expect(choose(lists(PLAIN_AUDIO, shown), hinted(['sub']))).toEqual({ textId: 't1' });
  });

  it('decides when the engine lists no audio track at all (a `<video>` on Chrome)', () => {
    expect(choose(lists([], [S_FR, S_AR]), hinted(['sub']))).toEqual({ textId: 't-ar' });
    expect(choose(lists([], [S_AR]), hinted(['ar']))).toEqual({ textId: null });
  });

  it('is unknown without tags: subtitles stay off', () => {
    expect(choose(lists(PLAIN_AUDIO, PLAIN_TEXT))).toEqual({ textId: null });
  });

  it('comes from the zap entry when the context carries none (Favourites mix categories)', () => {
    const ctx = liveContext(channelList(2, ['sub']), 1);
    expect(ctx.langHint).toBeUndefined();
    expect(choose(lists(PLAIN_AUDIO, PLAIN_TEXT), ctx)).toEqual({ textId: 't0' });
  });

  it('stays off when the text tracks name languages and none is in the order', () => {
    const named = [text('t-tr', { lang: 'tr' }), text('t-x', { label: 'Subtitles' })];
    expect(choose(lists(PLAIN_AUDIO, named), hinted(['sub']))).toEqual({ textId: null });
  });
});

/** An in-memory salon-library for the item's choices, with its calls; `fail` makes them reject. */
function memoryOf(seed: readonly ItemPrefs[] = []) {
  const rows = new Map<ItemKey, ItemPrefs>(seed.map((p) => [p.itemKey, p]));
  const reads: ItemKey[] = [];
  const writes: ItemPrefs[] = [];
  const fail = { read: false, write: false };
  const memory: ItemTrackMemory = {
    itemPrefs(key) {
      reads.push(key);
      return fail.read ? Promise.reject(new Error('idb')) : Promise.resolve(rows.get(key));
    },
    setItemPrefs(prefs) {
      if (fail.write) return Promise.reject(new Error('quota'));
      writes.push(prefs);
      rows.set(prefs.itemKey, prefs);
      return Promise.resolve();
    },
  };
  return { memory, reads, writes, fail };
}

const savedFor = (
  ctx: PlayContext,
  audioTrack?: Remembered,
  textTrack?: Remembered | null,
): ItemPrefs => ({
  itemKey: ctx.itemKey,
  updatedAt: 1,
  ...(audioTrack === undefined ? {} : { audioTrack }),
  ...(textTrack === undefined ? {} : { textTrack }),
});

describe('a choice made earlier for the item wins (US-44 AC1, AC2, AC7)', () => {
  const policyWith = (memory: ItemTrackMemory, log = createFakeLogger()): TrackPolicy =>
    createTrackPolicy({ log: log.log, clock, memory });

  it('applies the remembered audio as "user", and the subtitle rule after it', async () => {
    const { memory } = memoryOf([savedFor(FILM, { lang: 'ara', label: 'العربية', index: 1 })]);
    await expect(policyWith(memory).choose(lists([FR, AR], [S_AR]), FILM)).resolves.toEqual({
      audioId: 'a-ar',
      audioBy: 'user',
      textId: null,
    });
    const tr = savedFor(FILM, { lang: 'tur', label: 'Türkçe', index: 0 });
    await expect(
      policyWith(memoryOf([tr]).memory).choose(lists([TR, FR], [S_FR, S_AR]), FILM),
    ).resolves.toEqual({ audioId: 'a-tr', audioBy: 'user', textId: 't-ar' });
  });

  it('matches the track by language and label, at its place when it can', async () => {
    const moved = savedFor(FILM, { lang: 'ara', label: 'العربية', index: 0 });
    await expect(
      policyWith(memoryOf([moved]).memory).choose(lists([FR, AR]), FILM),
    ).resolves.toEqual({ audioId: 'a-ar', audioBy: 'user' });
    const twins = [audio('x0'), audio('x1'), audio('x2')];
    const second = savedFor(FILM, { index: 1 });
    await expect(policyWith(memoryOf([second]).memory).choose(lists(twins), FILM)).resolves.toEqual(
      { audioId: 'x1', audioBy: 'user' },
    );
    const gone = savedFor(FILM, { lang: 'deu', label: 'Deutsch', index: 2 });
    await expect(
      policyWith(memoryOf([gone]).memory).choose(lists([EN, FR]), FILM),
    ).resolves.toEqual({ audioId: 'a-fr' });
  });

  it('keeps subtitles off when the user turned them off, and on with the remembered track', async () => {
    const off = savedFor(FILM, undefined, null);
    await expect(
      policyWith(memoryOf([off]).memory).choose(lists([TR], [S_AR]), FILM),
    ).resolves.toEqual({ textId: null, textBy: 'user' });
    const french = savedFor(FILM, undefined, { label: 'Français', index: 1 });
    await expect(
      policyWith(memoryOf([french]).memory).choose(lists([FR], [S_AR, S_FR]), FILM),
    ).resolves.toEqual({ audioId: 'a-fr', textId: 't-fr', textBy: 'user' });
  });

  it('remembers picks in one record per item, read once per item, kept between plays', async () => {
    const { memory, reads, writes } = memoryOf();
    const policy = policyWith(memory);
    const l = lists([FR, AR], [S_AR, S_FR]);
    await policy.choose(l, FILM);
    await policy.choose(l, FILM);
    expect(reads).toEqual([FILM.itemKey]);
    policy.remember?.(FILM, 'audio', l.audio[1] ?? null, 1);
    policy.remember?.(FILM, 'text', null, -1);
    await flush();
    expect(writes).toEqual([
      {
        itemKey: FILM.itemKey,
        updatedAt: NOW,
        audioTrack: { index: 1, lang: 'ara', label: 'العربية' },
      },
      {
        itemKey: FILM.itemKey,
        updatedAt: NOW,
        audioTrack: { index: 1, lang: 'ara', label: 'العربية' },
        textTrack: null,
      },
    ]);
    // The next play of the item: the new choice, with no read.
    await expect(policy.choose(l, FILM)).resolves.toEqual({
      audioId: 'a-ar',
      audioBy: 'user',
      textId: null,
      textBy: 'user',
    });
    expect(reads).toEqual([FILM.itemKey]);
    // Another item has its own record.
    await expect(policy.choose(l, OTHER_FILM)).resolves.toEqual({ audioId: 'a-fr', textId: null });
    expect(reads).toEqual([FILM.itemKey, OTHER_FILM.itemKey]);
    policy.remember?.(OTHER_FILM, 'text', l.text[1] ?? null, 1);
    policy.remember?.(OTHER_FILM, 'audio', null, -1);
    await flush();
    expect(writes.slice(2)).toEqual([
      { itemKey: OTHER_FILM.itemKey, updatedAt: NOW, textTrack: { index: 1, label: 'Français' } },
    ]);
  });

  it('logs a failed read or write and goes on: the rules apply, the next pick is saved', async () => {
    const log = createFakeLogger();
    const { memory, writes, fail } = memoryOf();
    fail.read = true;
    fail.write = true;
    const policy = policyWith(memory, log);
    await expect(policy.choose(lists([EN, FR]), FILM)).resolves.toEqual({ audioId: 'a-fr' });
    policy.remember?.(FILM, 'audio', FR, 1);
    await flush();
    fail.write = false;
    policy.remember?.(FILM, 'audio', EN, 0);
    await flush();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.audioTrack).toEqual({ index: 0, lang: 'eng', label: 'English' });
    expect(log.entries.map((e) => [e.level, e.message])).toEqual([
      ['warn', 'playback: could not read the item’s track choice'],
      ['warn', 'playback: could not save the item’s track choice'],
    ]);
    // No item key (it holds the provider host) in a log line.
    expect(log.text()).not.toContain('provider.example');
  });

  it('without a memory, answers at once and remembers nothing', () => {
    const policy = createTrackPolicy({ log: createFakeLogger().log, clock });
    expect(policy.choose(lists([FR]), FILM)).toEqual({ audioId: 'a-fr' });
    expect(() => policy.remember?.(FILM, 'audio', FR, 0)).not.toThrow();
  });
});

describe('chooseTrack: the menus’ call (US-44a, US-44b)', () => {
  it('selects an audio or a text track by its kind; null turns subtitles off', () => {
    const calls: string[] = [];
    const playback = {
      selectAudio: (id: string) => calls.push(`audio ${id}`),
      selectText: (id: string | null) => calls.push(`text ${String(id)}`),
    };
    chooseTrack(playback, FR);
    chooseTrack(playback, S_AR);
    chooseTrack(playback, null);
    expect(calls).toEqual(['audio a-fr', 'text t-ar', 'text null']);
  });
});

describe('in the controller (DESIGN.md §10.1)', () => {
  const specs = createSpecs();
  afterEach(specs.verify);

  it('applies the preferences after the first frame and again when tracks arrive late: no reload', async () => {
    const spec = specs.open({
      deps: { tracks: createTrackPolicy({ log: createFakeLogger().log, clock }) },
    });
    const engine = spec.h.hlsjs.engine;
    const ctx = hinted(['sub'], liveContext(channelList(2), 0));
    const done = spec.pc.play(ctx);
    await flush();
    engine.firstFrame();
    await done;
    await flush();
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: null, textId: null, textBy: 'engine' });
    // hls.js reports the audio renditions, then a subtitle track.
    engine.emit('tracks', { audio: [EN, AR, FR], text: [] });
    await flush();
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'a-fr', audioBy: 'auto' });
    engine.emit('tracks', { audio: [EN, AR, FR], text: [S_AR] });
    await flush();
    expect(spec.pc.tracks.get()).toMatchObject({
      audioId: 'a-fr',
      audioBy: 'auto',
      textId: null,
      textBy: 'auto',
    });
    // The channel's renditions carry no language: the category hint (Sub) turns subtitles on.
    const plain = [audio('p0', { label: 'Audio 1', isDefault: true })];
    engine.emit('tracks', { audio: plain, text: [text('p1', { label: 'Subtitles 1' })] });
    await flush();
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'p0', textId: 'p1', textBy: 'auto' });
    expect(engine.calls).toEqual([
      'load 101.m3u8 muted=false at=-',
      'selectAudio a-fr',
      'selectText null',
      'selectText p1',
    ]);
  });

  it('remembers a pick and applies it as "user" the next time the item plays', async () => {
    const { memory, writes } = memoryOf();
    const spec = specs.open({
      deps: { tracks: createTrackPolicy({ log: createFakeLogger().log, clock, memory }) },
    });
    const engine = spec.h.html5.engine;
    const play = async (ctx: PlayContext): Promise<void> => {
      engine.emit('tracks', { audio: [FR, AR], text: [S_AR] });
      const done = spec.pc.play(ctx);
      await flush();
      engine.firstFrame();
      await done;
      await flush();
    };
    await play(FILM);
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'a-fr', audioBy: 'auto', textId: null });
    chooseTrack(spec.pc, spec.pc.tracks.get().audio[1] ?? null);
    chooseTrack(spec.pc, spec.pc.tracks.get().text[0] ?? null);
    await flush();
    expect(writes[writes.length - 1]).toMatchObject({
      itemKey: keyOf(FILM.item),
      audioTrack: { index: 1, lang: 'ara' },
      textTrack: { index: 0, lang: 'ar' },
    });
    await play(OTHER_FILM);
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'a-fr', audioBy: 'auto', textId: null });
    await play(FILM);
    expect(spec.pc.tracks.get()).toMatchObject({
      audioId: 'a-ar',
      audioBy: 'user',
      textId: 't-ar',
      textBy: 'user',
    });
  });
});
