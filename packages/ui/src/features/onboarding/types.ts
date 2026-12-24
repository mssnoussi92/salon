// What onboarding needs from the composition root: the welcome (US-01; 05 §4.1, S01) and the
// account form (US-02; 05 §4.2, S02). ui can't import core/sources or core/data (03 §3.1 rule 3,
// depcruise `ui-uses-services-only`), so the root implements the form's session over CORE-04a's
// clean-up and smart paste and CORE-11a's account services, and hands it in. The UI mode is the
// context's (US-15: `useUiMode()`).
// - The welcome takes the account form as a slot: its route, which Add an account opens on TV, and
//   its screen, which the phone and desktop welcome shows in place ("the welcome and the form are
//   one screen", 05 §4.1). `accountForm()` fills it (index.ts).
// - The check card (US-04; 05 §4.2, S03) is a step of the form: the session checks the account,
//   the card shows what the provider said, and only Save account saves it.
// - Replace in place (US-08; 05 §4.2 `#/accounts/:id/replace`) is a mode of the same form and card:
//   the session reads the saved account (`target`), checks the new details for it, and the card's
//   Replace writes them into it (`Replacement`). The add form's check also names a saved account
//   with the same server and user, which the card offers to replace instead of saving it twice.
//   US-10's masking changes what the account screens show; the form leaves it a seam (index.ts).
import type {
  AccountId,
  AccountStatus,
  AppError,
  FieldError,
  FieldErrorCode,
  LibraryKey,
} from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { ScreenModel, ScreenModule } from '../../shell/types.ts';
import type { ReceiveEntry } from '../handoff/receive-types.ts';
import type { LoginFields, PasteReader, ServerChange } from './fields.ts';

export type { LoginField, LoginFields, PasteReader, ServerChange } from './fields.ts';

/** The account form (S02) as the welcome uses it. */
export interface AccountForm {
  /** Its route (03 §3.6: `/accounts/new`): Add an account opens it on TV. */
  readonly path: string;
  /**
   * The form without its page (no page margins of its own): the phone and desktop welcome shows it
   * under the app's name and About, and above the disclaimer. Its model lives as long as the
   * welcome's; what was typed comes back after About as the form keeps it (`KeptFields`).
   */
  load(): Promise<ScreenModule<FormSlotModel>>;
}

/** The account form's model as the welcome holds it. */
export interface FormSlotModel extends ScreenModel {
  /**
   * The check card shows (US-04): it takes the welcome's whole column, without the app's name,
   * About and the disclaimer (05 §4.2 phone wireframe "Check card"). Absent: never.
   */
  readonly card?: ReadableStore<boolean>;
}

/**
 * Why the welcome opened at start although Salon had an account (WSK-02): the browser deleted what
 * Salon had stored (`storage-lost`, 03 §6.5), or the saved account didn't open (`not-opened`).
 */
export type WelcomeProblem = 'storage-lost' | 'not-opened';

/** What `onboardingFeature` takes. */
export interface OnboardingDeps {
  readonly form: AccountForm;
  /** Said on the TV welcome until an account is signed in or out; the form says it elsewhere. */
  readonly problem: ReadableStore<WelcomeProblem | null>;
  /**
   * **Receive from my phone** (US-05a; 05 §4.1): the TV welcome's first action while the companion
   * offers the handoff. Absent: never.
   */
  readonly receive?: ReceiveEntry;
}

/** The active account: what a PlayContext and an ItemKey need (CORE-11a's `ActiveSession` fits). */
export interface SignedInAccount {
  readonly id: AccountId;
  readonly libraryKey: LibraryKey;
}

/** The server field's clean-up (CORE-04a `normaliseServerUrl`), as the form shows it. */
export type CleanServer =
  | {
      readonly ok: true;
      /** `scheme://host[:port]`. */
      readonly server: string;
      /** What changed; empty when the address was already clean. */
      readonly changes: readonly ServerChange[];
      /** Kept as `https://` (US-02 AC3): the hint warns that most providers answer on http only. */
      readonly https: boolean;
      /** Credentials found in a pasted link: they fill the empty fields (US-02 AC2). */
      readonly username?: string;
      readonly password?: string;
    }
  | { readonly ok: false; readonly error: FieldErrorCode };

/**
 * An account the check let through, or one it couldn't reach (**Save anyway**, US-04 AC4), ready to
 * be saved. Holds no secret: the root's session keeps the credentials until `save`.
 */
export interface AccountToSave {
  /** The server partly hidden (05 P8): `http://pro•••:8080`. */
  readonly host: string;
  /** US-04 AC1's pre-fill: the host, partly hidden, and today's date. Never a user name. */
  readonly nickname: string;
  /**
   * Saves the account under `nickname` (where `keeping` says) and opens its session: the end of
   * the login. Save anyway saves it unchecked, so it is checked at its first use (AC4).
   */
  save(nickname: string): Promise<SaveResult>;
}

/**
 * A saved account a replace is for (US-08; 05 §4.2 `#/accounts/:id/replace`), as the form shows
 * it. Holds no secret: the server is the record's credential-free address.
 */
export interface ReplaceTarget {
  readonly id: AccountId;
  /** As every screen shows it (05 P8): "Replace details for “‹nickname›”". */
  readonly nickname: string;
  /** The server field's pre-fill (05 §5.4 "with the server pre-filled"); '' when unknown. */
  readonly server: string;
}

/**
 * Replace in place (US-08; ACC-03): the saved account the checked details go into: the one the
 * replace form is for, or, in the add form, the one already saved with the same server and user,
 * which a second save would only repeat. Holds no secret.
 */
export interface Replacement {
  readonly id: AccountId;
  /** The saved account's nickname, as screens show it: "Replace “‹nickname›”". */
  readonly nickname: string;
  /**
   * The saved account's server, partly hidden (`http://pro•••:8080`), when the new details are on
   * another one (US-08 AC3: "favourites and progress from ‹old host› won't match"); null on the
   * same server, whose favourites, progress and choices stay (AC2).
   */
  readonly from: string | null;
  /**
   * Writes the checked details into the saved account in place: its nickname, its place in the
   * list and whether it is in use stay, its old credentials go (AC1). From the add form, the
   * account then becomes the one in use, as a save makes it.
   */
  replace(): Promise<SaveResult>;
}

export type CheckResult =
  /** The provider answered and the account can be used: the card shows it (US-04 AC1). */
  | {
      readonly kind: 'checked';
      readonly status: AccountStatus;
      /** Saves it as a new account (Save account; the warning's Save as a new account). */
      readonly account: AccountToSave;
      /** The saved account it replaces (US-08): the card's main button is Replace. */
      readonly replace?: Replacement;
    }
  /** A field is missing or refused (US-02 AC4); nothing was sent. */
  | { readonly kind: 'invalid'; readonly fields: readonly FieldError[] }
  /** The check failed, or the account isn't usable: the card shows the message (AC2–AC5). */
  | {
      readonly kind: 'failed';
      readonly error: AppError;
      /** The provider's answer when it refused the account itself (expired, disabled): its date. */
      readonly status?: AccountStatus;
      /** The check got no answer: what Save anyway saves, unchecked (AC4). */
      readonly unchecked?: AccountToSave;
    };

export type SaveResult =
  { readonly kind: 'saved' } | { readonly kind: 'failed'; readonly error: AppError };

/**
 * Where a signed-in account is kept (WSK-02): in this browser's storage, so a reload opens Home
 * (`device`); or for this page only, when the browser keeps no data for Salon (`page`, 03 §6.4).
 */
export type AccountKeeping = 'device' | 'page';

/**
 * The account form's session and the active account, as the root hands them in: a save adds the
 * account to the ones saved on the device and makes it the one in use (the Accounts manager,
 * US-06, lists them), or keeps it for the page's life when the browser keeps nothing.
 */
export interface AccountSession {
  readonly active: ReadableStore<SignedInAccount | null>;
  readonly keeping: AccountKeeping;
  /** Said above the form in the welcome until an account is signed in or out. */
  readonly problem: ReadableStore<WelcomeProblem | null>;
  /**
   * Smart paste's reader (CORE-04a `parseXtreamPaste`), a lazy chunk (CHORE-SIZE-17): the form asks
   * for it as it opens and doesn't wait for it. Rejects when it didn't load; the next call asks
   * again.
   */
  pasteReader(): Promise<PasteReader>;
  cleanServer(text: string): CleanServer;
  /**
   * The account check (10 s, never retried; US-04): nothing is saved until the card's Save account
   * calls `AccountToSave.save`, or its Replace `Replacement.replace`. The credentials go to the
   * logger's redactor before anything is sent. `replacing`: the saved account the details are for
   * (US-08); without it, a saved account with the same server and user is the `replace` offered.
   */
  check(fields: LoginFields, signal: AbortSignal, replacing?: AccountId): Promise<CheckResult>;
  /** The saved account a replace is for, read again (US-08); null once it isn't saved any more. */
  target(id: AccountId): Promise<ReplaceTarget | null>;
}

/** What `accountForm` takes. */
export interface AccountFormDeps {
  readonly session: AccountSession;
  /**
   * **Receive from my phone** (US-05a; 05 §4.2): the TV add form's button above the fields while
   * the companion offers the handoff; never in replace mode. Absent: never.
   */
  readonly receive?: ReceiveEntry;
}

/**
 * What the form keeps when it is left, for the page's life: "typed values are kept if the user
 * comes back within the session, except the password" (05 §5.4). In memory only.
 */
export type KeptFields = Pick<LoginFields, 'server' | 'username'>;
