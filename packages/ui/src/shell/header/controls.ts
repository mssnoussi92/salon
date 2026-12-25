// What the sections and the accounts do, wherever they are drawn (UI-07; 05 UX-5, §4.4, §5.4): the tabs'
// keys and the account switcher. The TV's top line and the laptop's (shell/stage/top-line.tsx), touch's
// title line and its table (shell/touch) use them.
import type { InputAction, InputEvent } from '@salon/core/ports';
import type { FocusSource, FocusTarget } from '@salon/focus';
import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../context.ts';
import { tabOf, type HeaderModel } from './header-model.ts';

/**
 * What the section tabs do with the focus, in the top line and on the table (05 UX-5): they select on
 * focus after 350 ms, and the key that leads into the screen (`into`: Down from the line, Up from
 * the table at the foot, Right from the one at the side) on a tab not selected yet selects it at once
 * and goes in.
 */
export function useTabKeys(model: HeaderModel, into: InputAction) {
  return useMemo(
    () => ({
      reveal: (at: FocusTarget, source: FocusSource) => {
        const focused = tabOf(at.id);
        if (focused !== undefined) model.focused(focused, source);
      },
      onAction: (event: InputEvent, at: FocusTarget) => {
        if (event.action !== into || event.phase !== 'down') return undefined;
        const focused = tabOf(at.id);
        return focused !== undefined && model.enter(focused) ? true : undefined;
      },
    }),
    [model, into],
  );
}

/**
 * The account switcher under the control that names the view (US-07; S06): a popover under
 * the top line's, a sheet from the touch line's button. `open` says so (`aria-expanded`).
 */
export function useSwitcher(): { readonly open: boolean; readonly onOpen: () => void } {
  const app = useApp();
  const [open, setOpen] = useState(false);
  return {
    open,
    onOpen() {
      const { switcher } = app;
      if (switcher === undefined || open) return;
      setOpen(true);
      switcher.open(app, { from: 'chip', onClose: () => setOpen(false) });
    },
  };
}
