// The UI mode (US-15; NAV-13, PERF-11; 05 §1 P1, §3.1; 03 §3.5 `ui.mode`): the one store the
// screens read to pick their layout family, and the root attributes the stylesheets read. The web
// root reads the page (the user-agent table's hint, the main pointer, `?ui=`, `salon.boot`) and
// stores the Settings choice (apps/web/src/ui-mode.ts); this file decides. Which mode, first match:
//   1. `?ui=tv|touch|desktop`, kept for the tab's session until `?ui=auto` or a Settings choice;
//   2. the Settings choice stored on this device (Display → Interface mode);
//   3. the device (`detectUiMode`): TV when the user-agent table says TV, else touch when the main
//      pointer is a finger, else the table's hint.
// Low effects (PERF-11) go with TV mode. A switch keeps the screen and its data (US-15 AC4): the
// shell stays mounted, the root attributes change, and the views that read the mode render again.
import { AppFailure, appError, toAppError } from '@salon/core/domain';
import {
  derived,
  writable,
  type ReadableStore,
  type UiMode,
  type Unsubscribe,
} from '@salon/core/ports';
import type { UiModeChoice, UiModeControl, UiModeSource, UiModeState } from './types.ts';

const UI_MODES: readonly UiMode[] = ['tv', 'touch', 'desktop'];

/** A UI mode from text (`?ui=`, `salon.boot`), or undefined when it isn't one. */
export function parseUiMode(value: unknown): UiMode | undefined {
  return UI_MODES.find((mode) => mode === value);
}

/** A Settings choice from a stored value: a mode or `auto`; undefined when it is neither. */
export function parseUiModeChoice(value: unknown): UiModeChoice | undefined {
  return value === 'auto' ? 'auto' : parseUiMode(value);
}

/**
 * The automatic mode (05 §3.1; US-15 AC1). TV when the user-agent table (PLT-03) says the browser
 * is a TV (webOS, Android TV, Google TV, the launcher's WebView), whatever its pointer: the Magic
 * Remote is a pointer too. Otherwise touch when the main pointer is a finger, `(pointer: coarse)`:
 * a phone or a tablet, even one whose browser asks for the desktop site. Otherwise the table's
 * hint: touch on a phone or tablet the table knows, desktop elsewhere. The screen's width picks
 * only the columns within the family, never the mode (UX-1).
 */
export function detectUiMode(hint: UiMode, coarsePointer: boolean): UiMode {
  if (hint === 'tv') return 'tv';
  return coarsePointer ? 'touch' : hint;
}

export interface UiModeOptions {
  /** `detectUiMode(device.uiModeHint, coarsePointer)`. */
  readonly detected: UiMode;
  /** The `?ui=` this tab's session keeps: it wins over Settings until a Settings choice. */
  readonly session?: UiMode;
  /** Forgets the session's `?ui=` (a Settings choice replaces it). */
  readonly forgetSession?: () => void;
  /** The Settings choice known before the library opens: `salon.boot`'s copy. Default `auto`. */
  readonly setting?: UiModeChoice;
}

/** The control plus what the root does once `salon-library` is open. */
export interface UiModeHandle extends UiModeControl {
  /**
   * The library opened (the root's step 4): its Settings choice replaces `salon.boot`'s copy (the
   * library holds the record), and `save` stores the next ones. Until then, or when the library
   * doesn't open, a choice holds for the page only and `choose` rejects.
   */
  connect(setting: UiModeChoice, save: (choice: UiModeChoice) => Promise<void>): void;
}

function stateOf(
  detected: UiMode,
  session: UiMode | undefined,
  setting: UiModeChoice,
): UiModeState {
  const source: UiModeSource =
    session !== undefined ? 'url' : setting === 'auto' ? 'auto' : 'setting';
  const mode = session ?? (setting === 'auto' ? detected : setting);
  return { mode, source, detected, setting, lowEffects: mode === 'tv' };
}

const sameState = (a: UiModeState, b: UiModeState): boolean =>
  a.mode === b.mode &&
  a.source === b.source &&
  a.detected === b.detected &&
  a.setting === b.setting &&
  a.lowEffects === b.lowEffects;

export function createUiMode(options: UiModeOptions): UiModeHandle {
  const { detected } = options;
  let session = options.session;
  let save: ((choice: UiModeChoice) => Promise<void>) | undefined;
  const state = writable(stateOf(detected, session, options.setting ?? 'auto'), sameState);
  // Read-only to the screens: only `connect` and `choose` set it.
  const store: ReadableStore<UiModeState> = {
    get: () => state.get(),
    subscribe: (listener) => state.subscribe(listener),
  };
  return {
    state: store,
    mode: derived([store], ([current]) => current.mode),
    connect(setting, saveChoice) {
      save = saveChoice;
      state.set(stateOf(detected, session, setting));
    },
    async choose(choice) {
      if (session !== undefined) {
        session = undefined;
        options.forgetSession?.();
      }
      // Before the first await: the mode changes in this call (US-15 AC4).
      state.set(stateOf(detected, undefined, choice));
      if (save === undefined) {
        throw new AppFailure(appError('UNKNOWN', 'save-settings', { details: 'no library' }));
      }
      try {
        await save(choice);
      } catch (caught) {
        throw new AppFailure({ ...toAppError(caught, 'save-settings'), op: 'save-settings' });
      }
    },
  };
}

/**
 * Keeps the root attributes the stylesheets read (03 §3.4.10) in step with the mode: `data-ui`
 * (tokens.css, the layout families) and `data-effects="low"` while low effects are on. Returns the
 * unbind, which removes both.
 */
export function bindUiModeRoot(state: ReadableStore<UiModeState>, root: Element): Unsubscribe {
  const write = ({ mode, lowEffects }: UiModeState): void => {
    root.setAttribute('data-ui', mode);
    if (lowEffects) root.setAttribute('data-effects', 'low');
    else root.removeAttribute('data-effects');
  };
  write(state.get());
  const stop = state.subscribe(write);
  return () => {
    stop();
    root.removeAttribute('data-ui');
    root.removeAttribute('data-effects');
  };
}
