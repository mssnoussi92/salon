// The welcome's model (US-01; 05 §4.1): its two actions, Add an account and About (with the
// companion, Receive from my phone first on TV, US-05a), the start-up problem the TV says, and the
// account form's model, which the phone and desktop show in place.
// The form's model is made with the welcome's in every mode, so a mode switch (US-15 AC4) keeps
// what was typed; it does nothing until it is used. No I/O of its own.
import { writable, type ReadableStore } from '@salon/core/ports';
import type { AppContext, RouteParams, ScreenModel, ScreenModule } from '../../shell/types.ts';
import { ABOUT_PATH } from '../settings/sections.ts';
import type { FormSlotModel, OnboardingDeps, WelcomeProblem } from './types.ts';

export interface WelcomeModel extends ScreenModel {
  readonly problem: ReadableStore<WelcomeProblem | null>;
  /** The account form's model, for the form's view (phone and desktop), and whether its card shows. */
  readonly form: FormSlotModel;
  /** **Receive from my phone** shows (TV, with the companion; US-05a, 05 §4.1). */
  readonly receiving: ReadableStore<boolean>;
  /** Add an account (TV): the form on its own screen (05 §4.1); Back comes back here. */
  addAccount(): void;
  /** Receive from my phone (S04); Back comes back here. */
  receive(): void;
  /** About (US-01 AC1, AC2): the full disclaimer, the version (S19). */
  about(): void;
}

/** No companion: Receive from my phone never shows. */
const NEVER = writable(false);

export function createWelcomeModel(
  ctx: AppContext,
  params: RouteParams,
  deps: OnboardingDeps,
  form: ScreenModule<FormSlotModel>,
): WelcomeModel {
  const formModel = form.createModel(ctx, params);
  const model: WelcomeModel = {
    problem: deps.problem,
    form: formModel,
    receiving: deps.receive?.available ?? NEVER,
    addAccount() {
      ctx.navigation.navigate(deps.form.path);
    },
    receive() {
      if (deps.receive !== undefined) ctx.navigation.navigate(deps.receive.path);
    },
    about() {
      ctx.navigation.navigate(ABOUT_PATH);
    },
    dispose() {
      formModel.dispose();
    },
  };
  // Back to the welcome brings the form back as its own snapshot says (US-02 decides what it keeps).
  if (formModel.snapshot === undefined || formModel.restore === undefined) return model;
  return {
    ...model,
    snapshot: () => formModel.snapshot?.(),
    restore: (saved: unknown) => formModel.restore?.(saved),
  };
}
