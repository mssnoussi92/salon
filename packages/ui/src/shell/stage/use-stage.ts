// The hooks a screen speaks to its stage with (UI-13b design; docs/briefs/UI-13b.md §3). Each takes
// null for "nothing now", because a hook can't be called on a condition. Where the shell has no stage
// (a test's shell) they do nothing; where the family has no such part (the slot on a TV) the shell
// draws nothing, and the screen need not ask. They write stores: the screen itself never renders for
// its own words.
import { useLayoutEffect, useMemo } from 'preact/hooks';
import { useApp } from '../context.ts';
import type {
  CategoryChoices,
  NoticeLine,
  StageParts,
  StageSpec,
  TableSlot,
  TitleLine,
  WallSays,
} from './types.ts';

/**
 * The place is taken in the first render, where a parent comes before its children: the layout
 * effects run child first, and a screen's root would then speak over the part inside it (Home's
 * evening, restored with its screen by Back).
 */
function useClaim<K extends keyof StageParts>(part: K, value: StageParts[K] | null): void {
  const claims = useApp().stage?.parts[part];
  const claim = useMemo(() => claims?.claim(), [claims]);
  useLayoutEffect(() => () => claim?.leave(), [claim]);
  // Before the paint, on every render: the words change in the frame of the focus (05 §2.14).
  useLayoutEffect(() => claim?.say(value));
}

/** Changes the stage while the screen is open: Home's evening, a failure. Null: the route's. */
export function useStage(spec: StageSpec | null): void {
  useClaim('stage', spec);
}

/**
 * What the wall says now, on TV and desktop. The shell draws it and keeps the last picture until the
 * next is decoded. On touch it draws nothing: a screen puts the window and its words in its own page.
 */
export function useWall(says: WallSays | null): void {
  useClaim('wall', says);
}

/** The open category's choices: the accounts' sheet, second group (J3); on touch, behind ⋯. */
export function useCategoryChoices(choices: CategoryChoices | null): void {
  useClaim('choices', choices);
}

/** The expiry line. Filled by the accounts feature alone; "Update available" is the shell's own. */
export function useNoticeLine(line: NoticeLine | null): void {
  useClaim('notice', line);
}

/** Touch: the title at the top, and the page's own ⋯. */
export function useTitleLine(line: TitleLine | null): void {
  useClaim('titleLine', line);
}

/** Touch: what lies on the table beside the tabs; null: the slot takes no height. */
export function useTableSlot(slot: TableSlot | null): void {
  useClaim('slot', slot);
}
