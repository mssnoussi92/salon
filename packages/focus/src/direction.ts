// Arrows as logical directions (ADR-0006 §2; 05 §5.3 rule 10, §7.7). Arrow keys always move the
// way they point on screen: in a right-to-left layout the rail's first item is on the right, so
// Left is "next" there. Index moves and links are written in logical terms and need no RTL code.
import type { InputAction } from '@salon/core/ports';
import type { ArrowAction, LogicalDir, WritingDirection } from './types.ts';

const ARROWS: readonly InputAction[] = ['up', 'down', 'left', 'right'];

export function isArrow(action: InputAction): action is ArrowAction {
  return ARROWS.includes(action);
}

/** Up and Down stay; Left is prev and Right is next in 'ltr', and the other way round in 'rtl'. */
export function toLogicalDir(arrow: ArrowAction, dir: WritingDirection): LogicalDir {
  switch (arrow) {
    case 'up':
    case 'down':
      return arrow;
    case 'left':
      return dir === 'rtl' ? 'next' : 'prev';
    case 'right':
      return dir === 'rtl' ? 'prev' : 'next';
  }
}
