// What stands around a screen, in a chunk of its own by UI mode: the TV's frame and the laptop's (UI-13b),
// touch's (UI-13c). The navigation asks for it with the screen's chunk, which waits for it, and the shell's
// view when a device changes its mode.
import type { UiMode } from '@salon/core/ports';
import { loadDesktopStage } from './desktop/entry.ts';
import { loadTouchStage } from './touch/entry.ts';
import { loadTvFrame } from './tv/entry.ts';

export function loadAround(mode: UiMode): Promise<void> {
  if (mode === 'touch') return loadTouchStage();
  return mode === 'desktop' ? loadDesktopStage() : loadTvFrame();
}
