// What the first download has of the touch stage (UI-13c): whether the title's line and the tabs stand
// over a screen, what a route's `touchLight` says to the stage, and the import of the rest, the chunk
// touch-stage.tsx. A TV and a laptop never load it. On touch a screen waits for it
// (navigation.ts `around`), so nothing moves when it comes: both are asked for at once.
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import type { HeaderModel } from '../header/header-model.ts';
import { TOP_SECTIONS } from '../header/sections.ts';
import { PLAIN_STAGE } from '../stage/stage-store.ts';
import type { StageControl, StageSpec } from '../stage/types.ts';
import type { TopSection, TouchLight } from '../types.ts';
import { useStore } from '../use-store.ts';

/** Settings has no tab: it is the last row of the accounts' sheet (05 §4.4). */
export const TABS = TOP_SECTIONS.filter((def) => def.apart !== true);

/** Whether the tabs stand under a screen of `section`: the four sections', and what is inside them. */
export const tabsOf = (section: TopSection | null): section is TopSection =>
  TABS.some((def) => def.id === section);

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

/** Loads the chunk once; one that didn't come is asked for again the next time. */
export function loadTouchStage(): Promise<void> {
  loading ??= import('./touch-stage.tsx').then(
    (chunk) => loaded.set(chunk),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}
