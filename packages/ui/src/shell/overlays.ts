// The overlay layer (UI-01; 05 §4.14.1, §4.16, §5.2 rule 2, §8.2 AppShell): modal dialogs above the
// screen, and toasts at the bottom end. Framework-free; the shell's view renders its state.
import { derived, writable } from '@salon/core/app';
import type { Clock, ReadableStore, Unsubscribe } from '@salon/core/ports';
import type { CloseReason, DialogSpec, FocusKeeper, Overlays } from './types.ts';

/** A confirmation stays 3 s (05 §4.14.1). */
export const TOAST_MS = 3000;
/** More at once would cover the screen; the oldest goes first. */
export const MAX_TOASTS = 3;

export interface DialogEntry {
  readonly key: number;
  readonly spec: DialogSpec;
  /** Closes it as its own action (`'action'`). */
  readonly close: () => void;
}

interface ToastEntry {
  readonly key: number;
  readonly text: string;
}

interface OverlayState {
  /** Bottom first; only the last one is interactive. */
  readonly dialogs: readonly DialogEntry[];
  readonly toasts: readonly ToastEntry[];
}

export interface OverlayController extends Overlays {
  readonly state: ReadableStore<OverlayState>;
  /** Back step 2 (03 §3.6): closes the top dialog, as Cancel does (05 §4.16). False when none is open. */
  closeTopDialog(): boolean;
  /** The view calls it once a dialog is in the document; the top dialog takes the focus. */
  dialogShown(key: number, element: HTMLElement): void;
  /**
   * Closes every dialog, because the screen is changing, without moving the focus. Returns the
   * focus the screen had when the first one opened (for the screen's snapshot), or undefined.
   */
  dismissDialogs(): { readonly focus: unknown } | undefined;
  /** Cancels the toasts' timers and forgets everything (the shell unmounts). */
  stop(): void;
}

export interface OverlayOptions {
  readonly clock: Clock;
  readonly focus: FocusKeeper;
  /** Where the focus goes when a closed dialog's opener is gone and no dialog is left. */
  readonly focusScreen: () => void;
}

interface OpenDialog {
  readonly entry: DialogEntry;
  /** The focus before it opened (05 §5.2 rule 2: it goes back there). */
  readonly opener: unknown;
  element?: HTMLElement;
}

interface OpenToast {
  readonly entry: ToastEntry;
  cancel: Unsubscribe;
}

export function createOverlays(options: OverlayOptions): OverlayController {
  let nextKey = 0;
  let dialogs: readonly OpenDialog[] = [];
  let toasts: readonly OpenToast[] = [];
  const state = writable<OverlayState>({ dialogs: [], toasts: [] });
  const publish = (): void =>
    state.set({ dialogs: dialogs.map((d) => d.entry), toasts: toasts.map((t) => t.entry) });
  const top = (): OpenDialog | undefined => dialogs[dialogs.length - 1];

  function close(dialog: OpenDialog, reason: CloseReason): void {
    if (!dialogs.includes(dialog)) return; // closing twice does nothing
    const wasTop = top() === dialog;
    dialogs = dialogs.filter((d) => d !== dialog);
    publish();
    // The focus goes back to the opener; if the opener is gone, to the dialog below or the screen.
    if (wasTop && reason !== 'navigation' && !options.focus.restore(dialog.opener)) {
      const below = top();
      if (below === undefined) options.focusScreen();
      else if (below.element !== undefined) options.focus.enter(below.element);
    }
    dialog.entry.spec.onClose?.(reason);
  }

  function dismissToast(toast: OpenToast): void {
    if (!toasts.includes(toast)) return;
    toast.cancel();
    toasts = toasts.filter((t) => t !== toast);
    publish();
  }

  return {
    state,
    dialogOpen: derived([state], ([s]) => s.dialogs.length > 0),

    openDialog(spec) {
      nextKey += 1;
      const dialog: OpenDialog = {
        entry: { key: nextKey, spec, close: () => close(dialog, 'action') },
        opener: options.focus.save(),
      };
      dialogs = [...dialogs, dialog];
      publish();
      return dialog.entry.close;
    },

    showToast({ text, durationMs = TOAST_MS }) {
      nextKey += 1;
      const toast: OpenToast = { entry: { key: nextKey, text }, cancel: () => undefined };
      toast.cancel = options.clock.after(durationMs, () => dismissToast(toast));
      const kept = [...toasts, toast];
      for (const dropped of kept.slice(0, -MAX_TOASTS)) dropped.cancel();
      toasts = kept.slice(-MAX_TOASTS);
      publish();
      return () => dismissToast(toast);
    },

    closeTopDialog() {
      const dialog = top();
      if (dialog === undefined) return false;
      close(dialog, 'back');
      return true;
    },

    dialogShown(key, element) {
      const dialog = dialogs.find((d) => d.entry.key === key);
      if (dialog === undefined) return;
      dialog.element = element;
      if (dialog === top()) options.focus.enter(element);
    },

    dismissDialogs() {
      const bottom = dialogs[0];
      if (bottom === undefined) return undefined;
      for (const dialog of [...dialogs].reverse()) close(dialog, 'navigation');
      return { focus: bottom.opener };
    },

    stop() {
      for (const toast of toasts) toast.cancel();
      toasts = [];
      dialogs = [];
      publish();
    },
  };
}
