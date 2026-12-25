// Back in a section on the TV (J4; 05 §5.2 row 7; DESIGN.md §5): from anywhere below the top line,
// the view goes to its top and the focus to the open section in the top line; from there, Back goes on
// (Home, row 9). The focus is read at the press from the engine's one store: the top line is a scope of
// its own (`header`), so "is the focus in it" is its ID's first part, and nothing is remembered.
// Pure: the shell calls it after the dialogs and before the navigation; the virtual lists call it too,
// to know that Back is the shell's there and only their view goes to the top.
import type { UiMode } from '@salon/core/ports';
import type { FocusId } from '@salon/focus';

/** The sections it is for. Home goes to its first card (row 10), Settings from pane to list (row 6). */
const CLIMBING: readonly string[] = ['live', 'movies', 'series'];

export interface BackClimbsAt {
  readonly mode: UiMode;
  /** The top route's section: a page one level down has none, and Back leaves it (row 8). */
  readonly section: string | null;
  /** `engine.focused.get()?.id`: nothing focused yet (a screen loading) is nowhere to climb from. */
  readonly focused: FocusId | undefined;
  /** The top line's focus scope (`HEADER_SCOPE`). */
  readonly topLine: string;
}

export function backClimbs({ mode, section, focused, topLine }: BackClimbsAt): boolean {
  return (
    mode === 'tv' &&
    section !== null &&
    CLIMBING.includes(section) &&
    focused !== undefined &&
    !focused.startsWith(`${topLine}/`)
  );
}
