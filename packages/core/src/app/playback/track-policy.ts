// Track preferences (PLY-01f; ADR-0019 §6, ADR-0005 §7; PRD US-44 AC1–AC8; DESIGN.md §10.1): the
// TrackPolicy the controller asks after the first frame and on every `tracks` event, until the
// user picks a track during the playback. The provider sends no track information, so everything
// is decided from what the engine reports after load, and applied through selectAudio/selectText:
// never a reload (the tracks model, tracks.ts). Also the menus' one call, `chooseTrack`.
import type { LibraryRepository } from '../../data/index.ts';
import {
  DEFAULT_TRACK_PREFERENCES,
  type ItemKey,
  type ItemPrefs,
  type LangTag,
  type TrackChoice as RememberedTrack,
  type TrackLang,
  type TrackPreferences,
} from '../../domain/index.ts';
import type {
  Clock,
  Logger,
  PlaybackController,
  PlaybackTrack,
  PlayContext,
  Track,
} from '../../ports/index.ts';
import { carriesLanguage, trackLangOf } from './track-langs.ts';
import type { TrackChoice, TrackLists, TrackPolicy } from './types.ts';

/** Where an item's choices live: the LibraryRepository's two calls (US-44 AC1, AC2). */
export type ItemTrackMemory = Pick<LibraryRepository, 'itemPrefs' | 'setItemPrefs'>;

export interface TrackPolicyDeps {
  readonly log: Logger;
  /** Stamps a remembered choice. */
  readonly clock: Pick<Clock, 'now'>;
  /**
   * The device setting `playback.trackPrefs` (US-44 AC8), read at each choice, so a change in
   * Settings applies from the next play. Default `DEFAULT_TRACK_PREFERENCES`: audio FR → AR → EN,
   * subtitles AR → FR → EN, subtitles for other languages on.
   */
  readonly prefs?: () => TrackPreferences;
  /** The item's remembered choices (salon-library). Without it nothing is remembered. */
  readonly memory?: ItemTrackMemory;
}

/** What the audio is, for the subtitle rule (ADR-0019 §6 step 3). */
type Heard = 'preferred' | 'other' | 'unknown';

/** Category tags that mean "the audio is already in a household language" (ADR-0019 §6 step 3). */
const PREFERRED_TAGS: readonly LangTag[] = ['fr', 'ar', 'en', 'dub-ar'];

/** The store's `trackLang`, or the table's when a caller built the list itself. */
const langOf = (track: PlaybackTrack): TrackLang | undefined =>
  track.trackLang ?? trackLangOf(track);

/** The first track, in `order`'s order of languages, whose language is one of them. */
function firstIn(
  list: readonly PlaybackTrack[],
  order: readonly TrackLang[],
): PlaybackTrack | undefined {
  for (const lang of order) {
    const found = list.find((t) => langOf(t) === lang);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The category's tags: the context's, else its zap entry's (Favourites mix categories). */
function hintOf(ctx: PlayContext): readonly LangTag[] | undefined {
  if (ctx.langHint !== undefined) return ctx.langHint;
  const list = ctx.zapList;
  return list === undefined ? undefined : list.entries[list.index]?.langHint;
}

/** ADR-0019 §6 step 3 from the category: Sub, then a household language, then only `other`. */
function heardFromHint(tags: readonly LangTag[] | undefined): Heard {
  if (tags === undefined || tags.length === 0) return 'unknown';
  if (tags.includes('sub')) return 'other';
  if (tags.some((tag) => PREFERRED_TAGS.includes(tag))) return 'preferred';
  return tags.includes('other') ? 'other' : 'unknown';
}

/** The audio's language: the track's own when it carries one, else the category hint. */
function heard(
  audio: PlaybackTrack | undefined,
  ctx: PlayContext,
  order: readonly TrackLang[],
): Heard {
  if (audio !== undefined) {
    const lang = langOf(audio);
    if (lang !== undefined) return order.includes(lang) ? 'preferred' : 'other';
    // A language outside the three (`tr`, `deu`): another language.
    if (carriesLanguage(audio)) return 'other';
  }
  return heardFromHint(hintOf(ctx));
}

/**
 * The subtitles for another-language audio: the first text track in the subtitle order (US-44 AC5).
 * When no text track carries any language, the default one or the first: "subtitles turn on if a
 * track exists" (US-44 AC6; ADR-0005 §7). When tracks name languages and none is in the order: off.
 */
function subtitleFor(text: readonly PlaybackTrack[], order: readonly TrackLang[]): string | null {
  const ordered = firstIn(text, order);
  if (ordered !== undefined) return ordered.id;
  if (text.some((t) => carriesLanguage(t))) return null;
  return (text.find((t) => t.isDefault === true) ?? text[0])?.id ?? null;
}

/** The remembered track, if it is still there: same language and label, at its place if it can. */
function recalled(
  list: readonly PlaybackTrack[],
  saved: RememberedTrack,
): PlaybackTrack | undefined {
  const same = (t: Track): boolean =>
    (t.lang ?? '') === (saved.lang ?? '') && (t.label ?? '') === (saved.label ?? '');
  const at = list[saved.index];
  return at !== undefined && same(at) ? at : list.find(same);
}

/**
 * ADR-0019 §6, in its order: (1) the item's remembered choice, if its track still exists; (2) the
 * first audio track in the audio order, else the engine's stays; (3) the audio's language, from the
 * track or the category hint; (4) subtitles on for another language, else off.
 */
function decide(
  lists: TrackLists,
  ctx: PlayContext,
  prefs: TrackPreferences,
  saved: ItemPrefs | undefined,
): TrackChoice {
  const savedAudio =
    saved?.audioTrack === undefined ? undefined : recalled(lists.audio, saved.audioTrack);
  const ordered = savedAudio === undefined ? firstIn(lists.audio, prefs.audio) : undefined;
  let choice: TrackChoice = {};
  if (savedAudio !== undefined) choice = { audioId: savedAudio.id, audioBy: 'user' };
  else if (ordered !== undefined) choice = { audioId: ordered.id };
  if (lists.text.length === 0) return choice;

  if (saved?.textTrack === null) return { ...choice, textId: null, textBy: 'user' };
  const savedText =
    saved?.textTrack === undefined ? undefined : recalled(lists.text, saved.textTrack);
  if (savedText !== undefined) return { ...choice, textId: savedText.id, textBy: 'user' };

  const audio = savedAudio ?? ordered ?? lists.audio.find((t) => t.id === lists.audioId);
  const other = prefs.autoSubtitles && heard(audio, ctx, prefs.audio) === 'other';
  return { ...choice, textId: other ? subtitleFor(lists.text, prefs.subtitles) : null };
}

/** How a picked track is stored: its language and label as the engine gave them, and its place. */
function rememberedOf(track: Track, index: number): RememberedTrack {
  return {
    index: Math.max(0, index),
    ...(track.lang === undefined ? {} : { lang: track.lang }),
    ...(track.label === undefined ? {} : { label: track.label }),
  };
}

/** The item's record with one choice replaced; the other kind's choice is kept. */
function withChoice(
  saved: ItemPrefs | undefined,
  itemKey: ItemKey,
  kind: 'audio' | 'text',
  choice: RememberedTrack | null,
  now: number,
): ItemPrefs {
  const audioTrack = kind === 'audio' && choice !== null ? choice : saved?.audioTrack;
  const textTrack = kind === 'text' ? choice : saved?.textTrack;
  return {
    itemKey,
    updatedAt: now,
    ...(audioTrack === undefined ? {} : { audioTrack }),
    ...(textTrack === undefined ? {} : { textTrack }),
  };
}

export function createTrackPolicy(deps: TrackPolicyDeps): TrackPolicy {
  const { log, clock, memory } = deps;
  /** The last item read or written: one playback's `tracks` events read storage once. */
  let last: { readonly key: ItemKey; readonly prefs: Promise<ItemPrefs | undefined> } | null = null;
  /** Writes in order, so a quick audio pick then subtitle pick both land. */
  let saving: Promise<void> = Promise.resolve();

  function recall(store: ItemTrackMemory, key: ItemKey): Promise<ItemPrefs | undefined> {
    if (last !== null && last.key === key) return last.prefs;
    const prefs = store.itemPrefs(key).catch(() => {
      log.warn('playback: could not read the item’s track choice');
      return undefined;
    });
    last = { key, prefs };
    return prefs;
  }

  return {
    langOf: trackLangOf,
    choose(lists, ctx) {
      const prefs = deps.prefs?.() ?? DEFAULT_TRACK_PREFERENCES;
      if (memory === undefined) return decide(lists, ctx, prefs, undefined);
      return recall(memory, ctx.itemKey).then((saved) => decide(lists, ctx, prefs, saved));
    },
    remember(ctx, kind, track, index) {
      if (memory === undefined || (kind === 'audio' && track === null)) return;
      const key = ctx.itemKey;
      const choice = track === null ? null : rememberedOf(track, index);
      const next = recall(memory, key).then((saved) =>
        withChoice(saved, key, kind, choice, clock.now()),
      );
      last = { key, prefs: next };
      saving = saving
        .then(() => next)
        .then((record) => memory.setItemPrefs(record))
        .catch(() => {
          log.warn('playback: could not save the item’s track choice');
        });
    },
  };
}

/**
 * The audio and subtitle menus' one call (US-44 AC1, AC2; US-44a, US-44b): a track from
 * `PlaybackController.tracks`, or null for "Subtitles: Off". The pick is the user's: it ends the
 * automatic choice for this playback and is remembered for the item (US-44 AC7).
 */
export function chooseTrack(
  playback: Pick<PlaybackController, 'selectAudio' | 'selectText'>,
  track: Pick<Track, 'id' | 'kind'> | null,
): void {
  if (track === null) playback.selectText(null);
  else if (track.kind === 'audio') playback.selectAudio(track.id);
  else playback.selectText(track.id);
}
