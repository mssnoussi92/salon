// What the first download has of the touch stage (UI-13c): whether the title's line and the tabs stand
// over a screen, what a route's `touchLight` says to the stage, and the import of the rest, the chunk
// touch-stage.tsx. A TV and a laptop never load it. On touch a screen waits for it
// (navigation.ts `around`), so nothing moves when it comes: both are asked for at once.
import { derived, type ReadableStore } from '@salon/core/ports';
import type { HeaderModel } from '../header/header-model.ts';
import { lazyPart } from '../lazy-part.ts';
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

const part = lazyPart(() => import('./touch-stage.tsx'));

/** The chunk's views once they are there. */
export const touchStage = part.views;

export const loadTouchStage = part.load;
