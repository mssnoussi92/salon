// Onboarding (US-01, US-02, US-03, US-04; 05 §4.1, §4.2): the welcome at `/welcome` (03 §3.6), the
// root's first screen while no account is saved and the bottom of the stack (Back there opens
// "Leave Salon?", 05 §5.2 row 10), and the account form (S02) at `/accounts/new`, which the TV
// welcome's Add an account opens and the phone and desktop welcome shows in place, with its check
// card (S03) as its second step. Each screen is a lazy chunk (04 B7); this entry stays in the
// first download and holds the routes and the few fields the form keeps between its visits
// (05 §5.4).
// Replace in place (US-08) is the same form at `/accounts/:id/replace` (03 §3.6): the server
// filled in, its title, and the card's Replace; the Accounts manager's row and an error about the
// account in use open it (`replaceAccountPath`). Seam for US-10: it masks what the account screens
// show. The card's messages offer Switch account when a saved account is Active: it opens US-07's
// account switcher, which the card reads from `AppContext.switcher`. The card's `maskUser` is the
// root's too: an account's Status (US-50) shows its stored user name only as `US•••`.
import type { AccountId } from '@salon/core/domain';
import { writable, type WritableStore } from '@salon/core/ports';
import type { FeatureModule } from '../../shell/types.ts';
import type { AccountForm, AccountFormDeps, KeptFields, OnboardingDeps } from './types.ts';

/** `US•••` (05 P8): the root masks a stored user name with it for an account's Status (US-50). */
export { maskUser } from './mask.ts';

export type {
  AccountForm,
  AccountFormDeps,
  AccountKeeping,
  AccountSession,
  AccountToSave,
  CheckResult,
  CleanServer,
  LoginFields,
  OnboardingDeps,
  PasteReader,
  ReplaceTarget,
  Replacement,
  SaveResult,
  ServerChange,
  SignedInAccount,
  WelcomeProblem,
} from './types.ts';

/** Welcome: where the app opens with no account, and where removing the last one returns. */
export const WELCOME_PATH = '/welcome';

/** The account form on its own page (03 §3.6): the TV welcome's Add an account opens it. */
const ADD_ACCOUNT_PATH = '/accounts/new';

/** Replace in place (US-08; 03 §3.6): the form for a saved account's new details. */
const REPLACE_PATTERN = '/accounts/:id/replace';

/** The replace form's route for one saved account (its random ID only, never a credential). */
export function replaceAccountPath(id: AccountId): string {
  return `/accounts/${id}/replace`;
}

export function onboardingFeature(deps: OnboardingDeps): FeatureModule {
  return {
    id: 'onboarding',
    routes: [
      {
        pattern: WELCOME_PATH,
        topLevel: true,
        load: () =>
          Promise.all([import('./welcome-screen.tsx'), deps.form.load()]).then(([m, form]) =>
            m.welcomeScreen(deps, form),
          ),
      },
    ],
  };
}

/**
 * The account form (US-02): its own page as a feature (TV), and the same form as the welcome's
 * slot (phone and desktop); and its replace mode (US-08) for one saved account. Each keeps the
 * server and username for the page's life when it is left, never the password (05 §5.4): the add
 * form's, and each replaced account's apart.
 */
export function accountForm(deps: AccountFormDeps): {
  readonly feature: FeatureModule;
  readonly slot: AccountForm;
} {
  const kept = writable<KeptFields>({ server: '', username: '' });
  const replacing = new Map<string, WritableStore<KeptFields>>();
  const keptFor = (id: string): WritableStore<KeptFields> => {
    const found = replacing.get(id) ?? writable<KeptFields>({ server: '', username: '' });
    replacing.set(id, found);
    return found;
  };
  const screen = () => import('./account-form-screen.tsx');
  return {
    feature: {
      id: 'account-form',
      routes: [
        {
          pattern: ADD_ACCOUNT_PATH,
          load: () => screen().then((m) => m.accountFormPage(deps, kept)),
        },
        {
          pattern: REPLACE_PATTERN,
          load: () => screen().then((m) => m.accountReplacePage(deps, keptFor)),
        },
      ],
    },
    slot: {
      path: ADD_ACCOUNT_PATH,
      load: () => screen().then((m) => m.accountFormInWelcome(deps, kept)),
    },
  };
}
