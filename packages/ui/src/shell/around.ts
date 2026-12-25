// What stands around a screen and comes in a chunk of its own, by UI mode: touch's (UI-13c) and the
// laptop's (UI-13b). The navigation asks for it with the screen's chunk, which waits for it, and the
// frame when a device changes its mode. A TV's is in the first download.
import type { UiMode } from '@salon/core/ports';
import { loadDesktopStage } from './desktop/entry.ts';
import { loadTouchStage } from './touch/entry.ts';

export function loadAround(mode: UiMode): Promise<void> | undefined {
  if (mode === 'touch') return loadTouchStage();
  return mode === 'desktop' ? loadDesktopStage() : undefined;
}
