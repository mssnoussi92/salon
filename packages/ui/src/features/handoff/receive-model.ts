// Receive from my phone's model (US-05a; ADR-0012 §8; 05 §4.3.1): the HandoffReceiver CORE-17
// makes, loaded with its lazy chunk when the screen opens, and what the screen does around it.
// - Its state and seconds are the receiver's, mirrored; before it loads, "Getting a code…".
// - The receiver lives as long as the screen: closing it (Back, Type the details instead, Keep)
//   drops the code, stops the polls and the checks, and forgets what was received (`dispose`).
// - Keep: the toast says what was saved and updated (US-05 AC11). A row that couldn't be saved
//   keeps the screen open, saying why. Otherwise the app goes back where the person came from:
//   the language step once when the account in use changed to a server with no choice yet (US-63
//   AC1), else the screen below (Accounts, Home), past the account form if S04 came from it, and
//   Home rather than Welcome.
// - Back asks first once accounts came and some aren't kept (05 §4.3.1, §4.16): the view asks.
// No I/O of its own, and nothing here holds a credential: CORE-17's rows hold none.
import type { HandoffReceiver, KeepOutcome, ReceiveState } from '@salon/core/app';
import { toAppError, type AppError } from '@salon/core/domain';
import { writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import { HOME_ROUTE, pathAfterAccountSaved } from '../languages/first-run.ts';
import type { ReceiveDeps } from './receive-types.ts';
import { toastText } from './receive-words.ts';

export interface ReceiveModel extends ScreenModel {
  /** The receiver's state; `opening` while its chunk loads. */
  readonly state: ReadableStore<ReceiveState>;
  /** Whole seconds the code still works. */
  readonly secondsLeft: ReadableStore<number>;
  /** The same channel's tailnet origin, for the QR code. */
  readonly tailnet: ReadableStore<string | null>;
  newCode(): void;
  /** From the helper not answering: the code again while it lasts, else a new one. */
  retry(): void;
  /** **Type the details instead**: the account form, in S04's place (or back to it). */
  typeDetails(): void;
  tick(key: string, on: boolean): void;
  tickAll(on: boolean): void;
  tickOffer(key: string, on: boolean): void;
  checkAgain(): void;
  /**
   * Keep, then where the app goes. Resolves with the error of an account that should have become
   * the one in use and didn't open (the view says so over Accounts), or of a save that failed as a
   * whole; null otherwise.
   */
  keep(): Promise<AppError | null>;
  /** Accounts came and some aren't kept: Back asks "Leave without keeping them?" first. */
  asksBeforeLeaving(): boolean;
  /** Back without asking (the question's Leave, ‹ Back before anything came). */
  leave(): void;
}

export function createReceiveModel(
  ctx: AppContext,
  params: RouteParams,
  deps: ReceiveDeps,
): ReceiveModel {
  const state = writable<ReceiveState>({ phase: 'opening' });
  const secondsLeft = writable(0);
  const fromForm = params['from'] === 'form';
  let receiver: HandoffReceiver | null = null;
  let loading = false;
  let stops: readonly Unsubscribe[] = [];
  let disposed = false;

  function attach(loaded: HandoffReceiver): void {
    receiver = loaded;
    state.set(loaded.state.get());
    secondsLeft.set(loaded.secondsLeft.get());
    stops = [
      loaded.state.subscribe((next) => state.set(next)),
      loaded.secondsLeft.subscribe((next) => secondsLeft.set(next)),
    ];
  }

  /** The service's chunk, then a receiver, which asks for a code at once. */
  function load(): void {
    if (loading || receiver !== null || disposed) return;
    loading = true;
    state.set({ phase: 'opening' });
    deps.receive().then(
      (loaded) => {
        loading = false;
        if (disposed) loaded.dispose();
        else attach(loaded);
      },
      (caught: unknown) => {
        loading = false;
        if (!disposed)
          state.set({ phase: 'unavailable', error: toAppError(caught, 'receive-handoff') });
      },
    );
  }

  /** Back to where S04 was opened from, past the form it came from; Home rather than Welcome. */
  function goBack(): void {
    const nav = ctx.navigation;
    let popped = nav.back();
    if (popped && nav.path.get() === deps.form) popped = nav.back();
    if (!popped || nav.path.get() === deps.welcome) nav.reset(HOME_ROUTE);
  }

  async function after(outcome: KeepOutcome): Promise<AppError | null> {
    const text = toastText(outcome, ctx.i18n.translator.get());
    if (text !== null) ctx.overlays.showToast({ text });
    // A row that couldn't be saved stays, with why; the rest are kept (03 §4.7).
    if (outcome.failed > 0) return null;
    if (outcome.openError !== null) {
      ctx.navigation.navigate(deps.accounts, { replace: true });
      return outcome.openError;
    }
    // The account in use changed: its server may need the language step, once (US-63 AC1).
    if (outcome.opened !== null) {
      const path = await pathAfterAccountSaved(ctx.services.languages);
      if (disposed) return null;
      if (path !== HOME_ROUTE) {
        ctx.navigation.reset(path);
        return null;
      }
    }
    goBack();
    return null;
  }

  load();
  return {
    state,
    secondsLeft,
    tailnet: deps.tailnet,
    newCode() {
      if (receiver === null) load();
      else receiver.newCode();
    },
    retry() {
      if (receiver === null) load();
      else receiver.retry();
    },
    typeDetails() {
      if (fromForm) ctx.navigation.back();
      else ctx.navigation.navigate(deps.form, { replace: true });
    },
    tick: (key, on) => receiver?.tick(key, on),
    tickAll: (on) => receiver?.tickAll(on),
    tickOffer: (key, on) => receiver?.tickOffer(key, on),
    checkAgain: () => receiver?.checkAgain(),
    async keep() {
      if (receiver === null) return null;
      let outcome: KeepOutcome | null;
      try {
        outcome = await receiver.keep();
      } catch (caught) {
        // keepAll answers per account; a rejection is the store's whole write: said in a dialog.
        return disposed ? null : toAppError(caught, 'save-account');
      }
      return outcome === null || disposed ? null : after(outcome);
    },
    asksBeforeLeaving() {
      const now = state.get();
      return now.phase === 'received' && now.accounts.some((row) => !row.kept);
    },
    leave() {
      ctx.navigation.back();
    },
    dispose() {
      disposed = true;
      for (const stop of stops) stop();
      stops = [];
      receiver?.dispose();
      receiver = null;
    },
  };
}
