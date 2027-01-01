// The home server's page (AND-03; 05 §4.12.5): one field and one key. The key checks what is typed, and
// Salon starts again once a server answered; with the field emptied, it is the way back to no server.
import { writable, type ReadableStore } from '@salon/core/ports';
import type { AppContext, ScreenModel } from '../../shell/types.ts';
import type { HomeServerAddress, ServerOutcome } from './types.ts';

/** Time to read that it worked, before the page goes. */
export const RESTART_AFTER_MS = 1_500;

export interface ServerState {
  readonly text: string;
  readonly step: 'typing' | 'asking' | 'kept' | 'removed';
  /** Why the last address wasn't kept; gone with the next letter. */
  readonly wrong: Exclude<ServerOutcome, 'kept'> | null;
}

export interface ServerModel extends ScreenModel {
  readonly state: ReadableStore<ServerState>;
  /** The key takes the server away, or just did: one is kept, and the field is empty. */
  isRemoving(): boolean;
  type(text: string): void;
  submit(): void;
  back(): void;
}

export function createServerModel(ctx: AppContext, server: HomeServerAddress): ServerModel {
  const state = writable<ServerState>({
    text: server.origin() ?? '',
    step: 'typing',
    wrong: null,
  });
  const givenUp = new AbortController();
  const isEmpty = (): boolean => state.get().text.trim() === '';
  const isRemoving = (): boolean =>
    state.get().step === 'removed' || (isEmpty() && server.origin() !== null);
  const set = (next: Partial<ServerState>): void => state.set({ ...state.get(), ...next });
  /** Not stopped by Back: every part of Salon still has the address of the start. */
  const restartSoon = (): void => void ctx.clock.after(RESTART_AFTER_MS, () => server.restart());

  return {
    state,
    isRemoving,
    type(text) {
      if (state.get().step === 'typing') set({ text, wrong: null });
    },
    submit() {
      const { text, step } = state.get();
      if (step !== 'typing') return;
      if (isRemoving()) {
        if (!server.forget()) {
          set({ wrong: 'not-kept' });
          return;
        }
        set({ step: 'removed', wrong: null });
        restartSoon();
        return;
      }
      if (isEmpty()) return;
      set({ step: 'asking', wrong: null });
      void server.use(text, givenUp.signal).then((outcome) => {
        if (outcome === 'kept') {
          set({ step: 'kept' });
          restartSoon();
        } else if (!givenUp.signal.aborted) set({ step: 'typing', wrong: outcome });
      });
    },
    back() {
      ctx.navigation.back();
    },
    dispose() {
      givenUp.abort();
    },
  };
}
