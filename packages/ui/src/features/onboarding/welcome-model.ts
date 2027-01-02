// The welcome's model (US-01; 05 §4.1): its actions, whether the home server offers the handoff or
// keeps quiet where one is expected, and the start-up problem. No I/O of its own.
import { writable, type ReadableStore } from '@salon/core/ports';
import type { AppContext, ScreenModel } from '../../shell/types.ts';
import { ABOUT_PATH } from '../settings/paths.ts';
import type { OnboardingDeps, WelcomeProblem } from './types.ts';

export interface WelcomeModel extends ScreenModel {
  readonly problem: ReadableStore<WelcomeProblem | null>;
  /** The companion offers the handoff: **Receive** shows where a device receives (US-05a, 05 §4.1). */
  readonly receiving: ReadableStore<boolean>;
  /** The home server is expected and doesn't answer: **Try again** shows. */
  readonly silent: ReadableStore<boolean>;
  /** Asks the home server again; resolves once it has answered, or not. */
  again(): Promise<void>;
  /** Add an account: the form on its own screen (05 §4.2); Back comes back here. */
  addAccount(): void;
  /** Receive from my phone (S04); Back comes back here. */
  receive(): void;
  /** About (US-01 AC1, AC2): the full disclaimer, the version (S19). */
  about(): void;
}

/** No companion: Receive from my phone never shows, nor Try again. */
const NEVER = writable(false);

export function createWelcomeModel(ctx: AppContext, deps: OnboardingDeps): WelcomeModel {
  const { receive, server } = deps;
  return {
    problem: deps.problem,
    receiving: receive?.available ?? NEVER,
    silent: server?.silent ?? NEVER,
    again: () => server?.ask() ?? Promise.resolve(),
    addAccount() {
      ctx.navigation.navigate(deps.form);
    },
    receive() {
      if (receive !== undefined) ctx.navigation.navigate(receive.path);
    },
    about() {
      ctx.navigation.navigate(ABOUT_PATH);
    },
    dispose() {},
  };
}
