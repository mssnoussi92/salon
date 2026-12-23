// The device's audio and subtitle preferences (US-44a; PRD US-44 AC8, AC9; ADR-0019 §6; 03 §5.2
// `Setting`, 05 §4.12.2, §4.18). One TrackService per app, made by the composition root:
// - `prefs`: the device setting `playback.trackPrefs`, a `Setting` record `{ key, value,
//   updatedAt }` in `salon-library`. The track policy (PLY-01f) reads it at each choice, so a
//   change in Settings → Playback → Audio and subtitles applies from the next play; that page
//   reads and writes it. Both orders always hold the same three languages: a stored value that
//   doesn't is ignored, and the household's defaults stay (OD-01).
// - `subtitlesMayNotShow`: US-44 AC9's notice on a detail page, from capability data (the
//   containers whose subtitle tracks this device's engine can't show), never code.
// It stores languages and a switch only: no URL, account or provider text; it logs codes only.
import {
  DEFAULT_TRACK_PREFERENCES,
  TRACK_LANGS,
  toAppError,
  AppFailure,
  type LangTag,
  type TrackLang,
  type TrackPreferences,
} from '../../domain/index.ts';
import {
  writable,
  type Clock,
  type Db,
  type Logger,
  type ReadableStore,
} from '../../ports/index.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';

/** The `Setting` record's key (03 §5.2: "track preferences (`playback.trackPrefs`)"). */
export const TRACK_PREFS_SETTING = 'playback.trackPrefs';

/** A device setting in `salon-library` (03 §5.2 `Setting`). */
interface SettingRecord {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The three languages, each once, in some order (05 §4.12.2: "never emptied"). */
function orderOf(value: unknown): readonly TrackLang[] | undefined {
  if (!Array.isArray(value) || value.length !== TRACK_LANGS.length) return undefined;
  const seen = new Set<TrackLang>();
  for (const lang of value) {
    if (!TRACK_LANGS.includes(lang as TrackLang) || seen.has(lang as TrackLang)) return undefined;
    seen.add(lang as TrackLang);
  }
  return [...seen];
}

/** A stored value as TrackPreferences, checked field by field; undefined when it isn't one. */
export function parseTrackPreferences(value: unknown): TrackPreferences | undefined {
  if (!isRecord(value) || typeof value.autoSubtitles !== 'boolean') return undefined;
  const audio = orderOf(value.audio);
  const subtitles = orderOf(value.subtitles);
  if (audio === undefined || subtitles === undefined) return undefined;
  return { audio, subtitles, autoSubtitles: value.autoSubtitles };
}

/**
 * `order` with `lang` moved one place up (`-1`) or down (`1`), as Move up and Move down do (05
 * §4.12.2). At the first or last place, or for a language the order lacks, the same order.
 */
export function moveLanguage(
  order: readonly TrackLang[],
  lang: TrackLang,
  by: -1 | 1,
): readonly TrackLang[] {
  const from = order.indexOf(lang);
  const to = from + by;
  if (from === -1 || to < 0 || to >= order.length) return order;
  const next = [...order];
  next[from] = next[to] as TrackLang;
  next[to] = lang;
  return next;
}

/** The read and write sides the screens use (`AppServices.tracks`). */
export interface TrackService {
  /** `playback.trackPrefs`, the household's defaults until it is read or when it isn't stored. */
  readonly prefs: ReadableStore<TrackPreferences>;
  /**
   * Applies at once (the next play uses it), then stores it on this device. Rejects with an
   * AppFailure, op `save-settings`, when it couldn't be stored: it then holds for this page only.
   */
  setPrefs(next: TrackPreferences): Promise<void>;
  /**
   * US-44 AC9: an item with the **Sub** chip (`tags` holds `sub`) in a container whose subtitle
   * tracks this device's engine can't show (capability data, G0-18): the detail page says
   * "Subtitles may not show on this device". The container is the item's own (`container`, the
   * provider's extension), any case.
   */
  subtitlesMayNotShow(
    item: { readonly container?: string | undefined },
    tags: readonly LangTag[] | undefined,
  ): boolean;
}

/** What the composition root holds. */
export interface TrackServiceHandle extends TrackService {
  /**
   * Reads the stored preferences (salon-library open): at start, and again after an import
   * (US-41). A `setPrefs` made meanwhile wins. Never rejects: a failed read logs its code and
   * keeps what `prefs` holds.
   */
  load(): Promise<void>;
}

export interface TrackServiceDeps {
  /** `salon-library`, open. Absent (it didn't open): the preferences hold for the page only. */
  readonly db?: Db;
  /** `now()` stamps the record's `updatedAt`. */
  readonly clock: Pick<Clock, 'now'>;
  readonly log: Logger;
  /**
   * The containers whose subtitle tracks this device's engine can't show, lower case
   * (`subtitleGapsFor(profile.id)`, core/capabilities). Default none.
   */
  readonly subtitleGaps?: readonly string[];
}

export function createTrackService(deps: TrackServiceDeps): TrackServiceHandle {
  const { db, clock, log } = deps;
  const gaps = new Set((deps.subtitleGaps ?? []).map((c) => c.toLowerCase()));
  const prefs = writable<TrackPreferences>(DEFAULT_TRACK_PREFERENCES);
  /** Counts the choices: a read that one of them overtook doesn't replace it. */
  let choices = 0;
  /** Writes in order, so two quick moves land in the order they were made. */
  let saving: Promise<unknown> = Promise.resolve();

  return {
    prefs,
    async load() {
      if (db === undefined) return;
      const before = choices;
      try {
        const record = await db.get<SettingRecord>(LIBRARY_STORES.settings, TRACK_PREFS_SETTING);
        const stored = parseTrackPreferences(record?.value);
        if (before === choices && stored !== undefined) prefs.set(stored);
      } catch (caught) {
        log.warn('tracks: the preferences were not read', {
          code: toAppError(caught, 'load-library').code,
        });
      }
    },
    setPrefs(next) {
      choices += 1;
      prefs.set(next);
      if (db === undefined) {
        return Promise.reject(new AppFailure(toAppError(undefined, 'save-settings')));
      }
      const record: SettingRecord = {
        key: TRACK_PREFS_SETTING,
        value: next,
        updatedAt: clock.now(),
      };
      const write = saving.then(() => db.put<SettingRecord>(LIBRARY_STORES.settings, record));
      saving = write.catch(() => undefined);
      return write.then(
        () => undefined,
        (caught: unknown) => {
          const error = toAppError(caught, 'save-settings');
          log.warn('tracks: the preferences were not saved', { code: error.code });
          throw new AppFailure(error);
        },
      );
    },
    subtitlesMayNotShow(item, tags) {
      const container = item.container?.toLowerCase();
      return tags?.includes('sub') === true && container !== undefined && gaps.has(container);
    },
  };
}
