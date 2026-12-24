// What the first download has of the touch stage (UI-13c): whether the title's line and the tabs stand
// over a screen, what a route's `touchLight` says to the stage, and the import of the rest, the chunk
// touch-stage.tsx. A TV and a laptop never load it. On touch a screen waits for it
// (navigation.ts `around`), so nothing moves when it comes: both are asked for at once.
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import type { HeaderModel } from '../header/header-model.ts';
import { PLAIN_STAGE } from '../stage/stage-store.ts';
import type { StageControl, StageSpec } from '../stage/types.ts';
import type { TouchLight } from '../types.ts';
import { useStore } from '../use-store.ts';
import { tabsOf } from './tabs.ts';

/** Whether the title's line stands over the top screen: a section's, or one that says its title. */
export function useHasTitleLine(model: HeaderModel, stage: StageControl): boolean {
  const section = useStore(model.section);
  return useStore(stage.parts.titleLine) !== null || tabsOf(section);
}

/** What a route's word says to the stage: its colours when it is one, and none in the player. */
export function stageOfTouch(
  word: ReadableStore<TouchLight | null>,
): ReadableStore<StageSpec | null> {
  return derived([word], ([at]) => {
    if (at === 'player') return { ...PLAIN_STAGE, light: 'off' };
    return at === 'films' || at === 'series' ? { ...PLAIN_STAGE, light: at } : null;
  });
}

type TouchStage = typeof import('./touch-stage.tsx');

const loaded = writable<TouchStage | null>(null);
let loading: Promise<void> | undefined;

/** The chunk's views once they are there. */
export const touchStage: ReadableStore<TouchStage | null> = loaded;

const fetched = async (): Promise<void> => loaded.set(await import('./touch-stage.tsx'));

/** Loads the chunk once; one that didn't come is asked for again the next time. */
export function loadTouchStage(): Promise<void> {
  // Caught here and not on the import itself, as the player's sheets are (features/player/sheets.ts):
  // a stylesheet that fails goes past a handler there, and no screen would open again.
  loading ??= fetched().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}
