// Settings → Playback → Audio and subtitles, the model (US-44a; PRD US-44 AC8; 05 §4.12.2): both
// orders and the switch, read from and written to the TrackService (`playback.trackPrefs`). Every
// change applies at once and is stored on this device (no Save button); the next play uses it.
// The page announces each change ("Français, 2 of 3"); when the device didn't keep it, a toast says
// so. Codes and parameters only: the view translates (UI-03).
import { moveLanguage, type TrackService } from '@salon/core/app';
import type { TrackLang, TrackPreferences } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import type { AppContext, ScreenModel } from '../../shell/types.ts';

/** The two orders of the page, as `TrackPreferences` names them. */
export type OrderKind = 'audio' | 'subtitles';

/** What the page last announced, for screen readers (05 §4.12.2, §4.12). */
export type Said =
  | { readonly s: 'place'; readonly lang: TrackLang; readonly place: number; readonly of: number }
  | { readonly s: 'switch'; readonly on: boolean };

export interface TrackSettingsModel extends ScreenModel {
  readonly prefs: ReadableStore<TrackPreferences>;
  readonly said: ReadableStore<Said | null>;
  /**
   * Move up (`-1`) or Move down (`1`): the language takes the next place in its order. Returns its
   * place now, from 0, so the focus can stay on the same button of the moved row (05 §4.12.2).
   */
  move(list: OrderKind, lang: TrackLang, by: -1 | 1): number;
  /** Subtitles for other languages (US-44 AC5). */
  setAuto(on: boolean): void;
  /** ‹ Back. */
  back(): void;
}

function serviceOf(ctx: AppContext): TrackService {
  const { tracks } = ctx.services;
  if (tracks === undefined) throw new Error('the composition root gave no TrackService');
  return tracks;
}

export function createTrackSettingsModel(ctx: AppContext): TrackSettingsModel {
  const service = serviceOf(ctx);
  const said = writable<Said | null>(null);
  let disposed = false;
  const save = (next: TrackPreferences): void => {
    service.setPrefs(next).catch(() => {
      if (!disposed) {
        ctx.overlays.showToast({ text: ctx.i18n.translator.get().t('tracks.settings.unsaved') });
      }
    });
  };
  return {
    prefs: service.prefs,
    said,
    move(list, lang, by) {
      const prefs = service.prefs.get();
      const order = moveLanguage(prefs[list], lang, by);
      const place = order.indexOf(lang);
      if (order !== prefs[list]) {
        save({ ...prefs, [list]: order });
        said.set({ s: 'place', lang, place: place + 1, of: order.length });
      }
      return place;
    },
    setAuto(on) {
      const prefs = service.prefs.get();
      if (prefs.autoSubtitles === on) return;
      save({ ...prefs, autoSubtitles: on });
      said.set({ s: 'switch', on });
    },
    back() {
      ctx.navigation.back();
    },
    dispose() {
      disposed = true;
    },
  };
}
