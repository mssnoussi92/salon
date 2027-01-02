// How the kit's controls join the focus engine (UI-02b; packages/focus/DESIGN.md §6, §9). Two ways:
// - a standalone control (a button, a field, a tab) registers its own item: it takes a local `id`;
// - a tile (a card, a row) is one position of a VirtualGrid or VirtualList: it spreads the
//   `control` the virtualiser hands its Tile (UI-04 `TileControl`), or `{ ref: useFocusItem(id) }`
//   when it stands alone.
// Either way the engine rings the element, gives it the DOM focus and clicks it on OK, so every
// control acts through `onClick`: one path for keys, pointer and touch.
import type { InputEvent } from '@salon/core/ports';
import type { ActionResult, FocusTarget } from '@salon/focus';
import { useFocusItem, type FocusItemProps } from '../shell/focus/index.ts';

/** What every standalone control of the kit takes. */
export interface FocusableProps {
  /** The control's local focus ID; `FocusScope` scopes it. Unique in its scope. */
  readonly id: string;
  /** More focus-node fields: links (`next`), `order`, `onBack`, `onAction` (they run after the control's own). */
  readonly focus?: FocusItemProps;
}

/**
 * What a tile spreads on its control: UI-04's `TileControl` (or `SecondTileControl`) inside a
 * virtual list, or `{ ref: useFocusItem(id) }` outside one.
 */
export interface ControlBinding {
  readonly ref: (element: HTMLElement | null) => void;
  readonly tabIndex?: number;
  readonly 'data-focus-index'?: number;
  readonly 'data-focus-id'?: string;
}

/** Class names, with the absent ones left out. */
export function cx(...names: readonly (string | false | null | undefined)[]): string {
  return names.filter((name): name is string => typeof name === 'string' && name !== '').join(' ');
}

/**
 * On a TV, Up or Down pressed while a field is typed in: it ends the editing and moves on. Android's
 * keyboard tells the page nothing when Back closes it, and an arrow left to the browser opens the next
 * field's keyboard (AND-04). One that is let go counts for nothing: it may have been held since before.
 */
export const leavesField = ({ action, phase }: InputEvent): boolean =>
  phase !== 'up' && (action === 'up' || action === 'down');

type ActionHandler = NonNullable<FocusItemProps['onAction']>;
type BackHandler = NonNullable<FocusItemProps['onBack']>;

/** The control's own handler first; the screen's runs when the control's didn't decide. */
function chainAction(own: ActionHandler | undefined, theirs: ActionHandler | undefined) {
  if (own === undefined) return theirs;
  if (theirs === undefined) return own;
  return (event: InputEvent, at: FocusTarget): ActionResult => {
    const result = own(event, at);
    return result === undefined || result === false ? theirs(event, at) : result;
  };
}

function chainBack(own: BackHandler | undefined, theirs: BackHandler | undefined) {
  if (own === undefined) return theirs;
  if (theirs === undefined) return own;
  return (at: FocusTarget): boolean => own(at) || theirs(at);
}

/**
 * A standalone control's item: `useFocusItem` with the screen's fields and the control's own
 * handlers chained (a text field edits on OK before the screen's `onAction` sees it).
 */
export function useControl(
  id: string,
  focus: FocusItemProps | undefined,
  own: Pick<FocusItemProps, 'onAction' | 'onBack'> = {},
): (element: HTMLElement | null) => void {
  const onAction = chainAction(own.onAction, focus?.onAction);
  const onBack = chainBack(own.onBack, focus?.onBack);
  return useFocusItem(id, {
    ...focus,
    ...(onAction === undefined ? {} : { onAction }),
    ...(onBack === undefined ? {} : { onBack }),
  });
}
