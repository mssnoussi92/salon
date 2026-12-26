// The account form's model (US-02; 05 §4.2, S02): the three fields and their rules, smart paste
// (US-03), the server's clean-up when its field is left, the check, and its card (US-04, S03).
// - The fields live in this model's memory while the screen is open: never in the route or a log,
//   and in storage only as the root's session saves them (WSK-02: the SecretStore). Leaving the
//   screen aborts a running check; the server and username stay in the feature's memory for the
//   page's life (`KeptFields`, 05 §5.4), the password never does.
// - The clean-up is visible (05 §4.2): the cleaned address replaces what was typed and the hint
//   says what changed; credentials in a pasted link fill the empty fields (US-02 AC2); https is
//   kept, with a warning (AC3).
// - Check account names every missing field and sends nothing (AC4); one check at a time, never
//   retried by itself (US-04 AC2).
// - The check card (US-04; 05 §4.2, §4.14.1, §5.4) is the form's second step, on the same screen:
//   what the provider said and a nickname pre-filled with the host and today's date (AC1), then
//   Save account; or the check's message and its actions instead of the details (AC2–AC5): Edit
//   details, Try again, Save anyway (unchecked, AC4). Back and Edit details return to the form,
//   values kept. Nothing is saved before Save. After the save on a provider host with no
//   content-language choice yet, the language step opens before Home (AC7, US-63 AC1, US-63a).
// - Smart paste (US-03; 05 §4.2): text pasted in the paste box, or a link pasted in the server
//   field, fills what it holds through CORE-04a's parser; the fields it filled are lit for a moment
//   and named, and nothing is checked until Check account is pressed (AC1). Text it doesn't
//   recognise changes nothing and the formats it reads are listed (AC4). The browser's own paste
//   only: the view reads the field after it (AC3), never the clipboard. The parser is a lazy chunk
//   (paste-reading.ts): text pasted before it is there waits for it, and what is typed meanwhile
//   stays; if it doesn't load, the form says so with Try again.
// - Replace in place (US-08; 05 §4.2 replace mode, §5.4): the same steps for one saved account,
//   read first (`target`), the server filled in from it. The check is made for it, and the card's
//   Replace writes the details into it (`replace`); on another server the view asks first, and its
//   Save as a new account is `save` (AC3). A check without an answer offers no Save anyway: the old
//   credentials stay as they are (AC4). After it, the account in use opens again at the language
//   step or Home, as after a save; another account's replace goes back to where it was opened (the
//   Accounts manager). In the add form, a check that names a saved account with the same server
//   and user offers its Replace instead of a second identical account.
import {
  toAppError,
  type AccountId,
  type AccountStatus,
  type AppError,
  type FieldErrorCode,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type ReadableStore,
  type Unsubscribe,
  type WritableStore,
} from '@salon/core/ports';
import { isolate } from '../../i18n/bidi.ts';
import type { AppContext, ScreenModel } from '../../shell/types.ts';
import type { SendToTvEntry } from '../handoff/send-entry.ts';
import { HOME_ROUTE, pathAfterAccountSaved } from '../languages/first-run.ts';
import { createPasteReading, type PasteWait } from './paste-reading.ts';
import type {
  AccountSession,
  AccountToSave,
  CheckResult,
  KeptFields,
  LoginField,
  LoginFields,
  ReplaceTarget,
  Replacement,
  SaveResult,
  ServerChange,
} from './types.ts';

/** The form's order: the missing fields are named in it (US-02 AC4). */
const LOGIN_FIELDS: readonly LoginField[] = ['server', 'username', 'password'];

/** What the server's clean-up did, for the hint under the field (05 §4.2). */
export interface ServerHint {
  /** What changed, in CORE-04a's order; empty when only `https` is to be said. */
  readonly changes: readonly ServerChange[];
  /** Kept as `https://` (US-02 AC3). */
  readonly https: boolean;
  /** The fields the address filled in (US-02 AC2): they were empty. */
  readonly filled: readonly ('username' | 'password')[];
}

/** How long the fields a paste filled stay lit (05 §4.2 "briefly highlights them"). */
export const PASTE_HIGHLIGHT_MS = 2000;

/** Where a paste was: the paste box, or the server field (05 §4.2). */
type PasteFrom = 'box' | 'server';

/**
 * How text reached a field: the system's paste (or a drop), or several characters at once, as a
 * phone keyboard's own clipboard may send them (UNVERIFIED which `inputType` it gives). The second
 * fills when it is recognised and is otherwise kept as typed: it may be a word the keyboard offered.
 */
export type PasteHow = 'paste' | 'insert';

/** What the last paste did: the fields it filled and those still empty, or it recognised nothing. */
export type PasteNote =
  | {
      readonly s: 'filled';
      readonly from: PasteFrom;
      /** In form order; never empty. */
      readonly filled: readonly LoginField[];
      /** Still empty, in form order: the first takes the focus (US-03 AC2). */
      readonly missing: readonly LoginField[];
      /** It waited for the parser: the focus moves only if it is still where the paste was. */
      readonly late: boolean;
    }
  | { readonly s: 'unknown' }
  /** The text waits for the parser, or the parser didn't load. */
  | (PasteWait & { readonly from: PasteFrom });

const UNKNOWN: PasteNote = { s: 'unknown' };

/** Where the paste a note is about was; unrecognised text is always the box's. */
export const noteFrom = (note: PasteNote | null): PasteFrom | null =>
  note === null ? null : note.s === 'unknown' ? 'box' : note.from;

/** Where the focus goes as the form shows again after the card (05 §5.4 "Back to the form"). */
type FormStop = LoginField | 'submit';

/** What the card's buttons save: a new account (Save account, Save anyway) or a Replace (US-08). */
type SaveKind = 'save' | 'replace';

/** Save account, Save anyway or Replace, on the card; `kind`: which one (Try again repeats it). */
type SaveState =
  | { readonly s: 'idle' }
  | { readonly s: 'saving'; readonly kind: SaveKind }
  | { readonly s: 'failed'; readonly error: AppError; readonly kind: SaveKind };

const IDLE: SaveState = { s: 'idle' };

export type FormStatus =
  /** The form; `at`: where the focus goes as it shows again after the card. */
  | { readonly s: 'editing'; readonly at?: FormStop }
  /** The check runs: from the form (Check account) or from the card (Try again). */
  | { readonly s: 'checking'; readonly from: 'form' | 'card' }
  /** The card: what the provider said (US-04 AC1); Save account saves it, or Replace (US-08). */
  | {
      readonly s: 'checked';
      readonly status: AccountStatus;
      readonly account: AccountToSave;
      readonly replace?: Replacement;
      readonly save: SaveState;
    }
  /** The card: the check's message instead of the details (05 §4.14.1; AC2–AC5). */
  | {
      readonly s: 'failed';
      readonly error: AppError;
      /** The provider's answer when it refused the account itself: its expiry date (AC3). */
      readonly status?: AccountStatus;
      /** Unanswered: what Save anyway saves, unchecked (AC4). */
      readonly account?: AccountToSave;
      /** A field changed under the message (touch): it stands, `account` went, the focus stays put. */
      readonly edited?: true;
      readonly save: SaveState;
    };

/**
 * The status once a field's value changed under it: what was asked about is not what the fields hold
 * any more. A check that runs is dropped, and Save anyway goes: it would save the details as they were.
 */
function afterEdit(status: FormStatus): FormStatus {
  if (status.s === 'checking') return { s: 'editing' };
  if (status.s !== 'failed') return status;
  return {
    s: 'failed',
    error: status.error,
    ...(status.status === undefined ? {} : { status: status.status }),
    edited: true,
    save: status.save.s === 'saving' ? status.save : IDLE,
  };
}

/** The card shows: what the check found or its message, or Try again running from it. */
function onCard(status: FormStatus): boolean {
  return (
    status.s === 'checked' ||
    status.s === 'failed' ||
    (status.s === 'checking' && status.from === 'card')
  );
}

/** A save is running: the card waits, and Back with it. */
export function saving(status: FormStatus): boolean {
  return (status.s === 'checked' || status.s === 'failed') && status.save.s === 'saving';
}

type FieldErrors = Readonly<Partial<Record<LoginField, FieldErrorCode>>>;

/** The form's mode (US-08): adding, or replacing a saved account once it has been read. */
export type FormMode =
  | { readonly s: 'add' }
  | { readonly s: 'loading' }
  /** The account isn't saved any more (deleted on another screen, a stale link). */
  | { readonly s: 'missing' }
  | { readonly s: 'replace'; readonly target: ReplaceTarget };

interface AccountFormState {
  readonly fields: LoginFields;
  readonly errors: FieldErrors;
  readonly hint: ServerHint | null;
  readonly paste: string;
  readonly pasteNote: PasteNote | null;
  /** The fields a paste just filled, lit for `PASTE_HIGHLIGHT_MS` or until typed in. */
  readonly highlight: readonly LoginField[];
  readonly status: FormStatus;
  /** The card's nickname (US-04 AC1): the session's pre-fill until it is edited. */
  readonly nickname: string;
}

export interface AccountFormModel extends ScreenModel {
  readonly state: ReadableStore<AccountFormState>;
  /** Adding, or replacing a saved account (US-08): its title, its pre-filled server. */
  readonly mode: ReadableStore<FormMode>;
  /** The check card's step: what the check found, or its message. */
  readonly card: ReadableStore<boolean>;
  /** Typing in a field clears its error, and the server's hint with it. */
  input(field: LoginField, value: string): void;
  /**
   * The server field lost the focus: show the cleaned address and say what changed (05 §4.2).
   * Credentials found in a pasted link fill the fields that are still empty (US-02 AC2).
   */
  leaveServer(): void;
  /**
   * Text pasted in the paste box (US-03 smart paste): the fields it holds fill the form, are lit and
   * named, and the box empties, so the credentials aren't kept twice; text it doesn't recognise
   * stays to be fixed, and what the box reads is listed (AC4). `insert`: see `PasteHow`.
   */
  paste(text: string, how?: PasteHow): void;
  /**
   * The server field's whole text after a paste (05 §4.2 "or a URL into the server field"): a link
   * with a username or password fills the three fields as the paste box does. A plain address is
   * left as typed, for the clean-up when the field is left (US-02).
   */
  pasteServer(text: string): void;
  /** Text typed in the paste box: kept, and read when the box is left (`leavePaste`). */
  typePaste(text: string): void;
  /** The paste box lost the focus: what was typed in it is read as a paste. */
  leavePaste(): void;
  /** Try again, after a paste whose parser didn't load: it is asked for again, and the text read. */
  pasteAgain(): void;
  /**
   * Checks the account (Check account; Try again on the card): the card shows what the provider
   * said, or the check's message (US-04). A missing or refused field is named and nothing is sent
   * (US-02 AC4). One check at a time, never retried by itself (AC2).
   */
  submit(): void;
  /** The card's nickname typed. */
  typeNickname(value: string): void;
  /**
   * Save account, or Save anyway (AC4, AC6): the session saves the account and opens it, then the
   * app starts again at the language step when the host has no choice yet, else Home (AC7). Once:
   * a press while it runs does nothing; a failure shows on the card with Try again. In a replace,
   * the different-server warning's Save as a new account (US-08 AC3), under the pre-filled name.
   */
  save(): void;
  /** **Save and send to TV** shows: not on TV, with the companion (US-05b; 05 §4.2). */
  readonly canSend: ReadableStore<boolean>;
  /** As `save`, then Send to TV opens over the next screen, this account ticked. */
  saveAndSend(): void;
  /**
   * The card's Replace (US-08 AC1, AC2), or the warning's Replace anyway (AC3): the details go into
   * the saved account, then a toast says so and the account in use opens again at the language
   * step or Home; another account's replace goes back to the screen it was opened from. Once, as
   * `save`; a failure shows on the card with Try again.
   */
  replace(): void;
  /**
   * Back, ‹ Back and Edit details on the card: the form again, as it was typed (US-04 AC2; 05 §5.4),
   * the focus at `at` (default Check account). A check running from the card stops; a save doesn't.
   */
  edit(at?: FormStop): void;
  /** ‹ Back on the form's own page: the screen before, as the Back key does (05 §5.2 row 8). */
  back(): void;
}

/** No companion: nothing to send to. */
const NEVER = writable(false);

const NOTHING_TYPED: LoginFields = { server: '', username: '', password: '' };

/** The empty fields, in form order (US-02 AC4); none when all three are filled. */
export function missingFields(fields: LoginFields): readonly LoginField[] {
  return LOGIN_FIELDS.filter((field) => fields[field].trim() === '');
}

/** The errors without `field`'s. */
function clear(errors: FieldErrors, field: LoginField): FieldErrors {
  const rest: Partial<Record<LoginField, FieldErrorCode>> = { ...errors };
  delete rest[field];
  return rest;
}

/** The FieldError names of `splitXtreamAccount` as the form's own. */
const FIELD_OF: Readonly<Record<string, LoginField>> = {
  baseUrl: 'server',
  username: 'username',
  password: 'password',
};

/**
 * The form's model. `replacing`: the saved account a replace is for (US-08); null when the route's
 * ID isn't one. `kept` is that account's own, or the add form's.
 */
export function createAccountFormModel(
  ctx: AppContext,
  session: AccountSession,
  kept: WritableStore<KeptFields>,
  replacing?: AccountId | null,
  send?: SendToTvEntry,
): AccountFormModel {
  const mode = writable<FormMode>(
    replacing === undefined ? { s: 'add' } : { s: replacing === null ? 'missing' : 'loading' },
  );
  const state = writable<AccountFormState>({
    fields: replacing === undefined ? { ...NOTHING_TYPED, ...kept.get() } : NOTHING_TYPED,
    errors: {},
    hint: null,
    paste: '',
    pasteNote: null,
    highlight: [],
    status: { s: 'editing' },
    nickname: '',
  });
  let check: AbortController | undefined;
  let unlight: Unsubscribe | undefined;
  let disposed = false;
  let signedIn = false;
  /** The save that runs is Save and send to TV's. */
  let sending = false;
  const update = (change: (now: AccountFormState) => Partial<AccountFormState>): void => {
    const now = state.get();
    const next = { ...now, ...change(now) };
    const edited = LOGIN_FIELDS.some((field) => next.fields[field] !== now.fields[field]);
    if (edited && next.status.s === 'checking') {
      check?.abort();
      check = undefined;
    }
    state.set(edited ? { ...next, status: afterEdit(next.status) } : next);
  };

  const reading = createPasteReading(
    () => session.pasteReader(),
    () => state.get().fields,
  );

  // Replace mode (US-08): the saved account read, then the form shows with its server filled in
  // (05 §5.4), or with what was typed when it was left before.
  if (replacing !== undefined && replacing !== null) {
    void session.target(replacing).then(
      (target) => {
        if (disposed) return;
        if (target === null) {
          mode.set({ s: 'missing' });
          return;
        }
        const before = kept.get();
        update(() => ({
          fields: {
            server: before.server === '' ? target.server : before.server,
            username: before.username,
            password: '',
          },
        }));
        mode.set({ s: 'replace', target });
      },
      () => {
        if (!disposed) mode.set({ s: 'missing' });
      },
    );
  }

  function leaveServer(): void {
    const { fields } = state.get();
    if (fields.server.trim() === '') return;
    const clean = session.cleanServer(fields.server);
    if (!clean.ok) {
      update((now) => ({ errors: { ...now.errors, server: clean.error }, hint: null }));
      return;
    }
    const filled: ('username' | 'password')[] = [];
    if (fields.username === '' && clean.username !== undefined) filled.push('username');
    if (fields.password === '' && clean.password !== undefined) filled.push('password');
    // Already clean, and nothing found: the hint said what it had to when it was cleaned.
    if (clean.changes.length === 0 && filled.length === 0 && clean.server === fields.server) {
      update((now) => ({
        errors: clear(now.errors, 'server'),
        hint: now.hint ?? (clean.https ? { changes: [], https: true, filled: [] } : null),
      }));
      return;
    }
    update((now) => ({
      fields: {
        server: clean.server,
        username: filled.includes('username') ? (clean.username ?? '') : now.fields.username,
        password: filled.includes('password') ? (clean.password ?? '') : now.fields.password,
      },
      errors: filled.reduce(clear, clear(now.errors, 'server')),
      hint:
        clean.changes.length === 0 && !clean.https && filled.length === 0
          ? null
          : { changes: clean.changes, https: clean.https, filled },
    }));
  }

  /**
   * What a paste found fills the form: those fields are lit and named, and the server is cleaned
   * as when its field is left. An empty value fills nothing (the server field's text when the paste
   * held only credentials). `late`: it waited for the parser.
   */
  function fill(found: Partial<LoginFields>, from: PasteFrom, late: boolean): void {
    const filled = LOGIN_FIELDS.filter((field) => (found[field] ?? '') !== '');
    update((now) => {
      const fields = { ...now.fields, ...found };
      return {
        fields,
        errors: filled.reduce(clear, now.errors),
        hint: null,
        paste: from === 'box' ? '' : now.paste,
        // None: it waited, and every field it holds was typed by hand meanwhile.
        pasteNote:
          filled.length === 0
            ? null
            : { s: 'filled', from, filled, missing: missingFields(fields), late },
        highlight: filled,
      };
    });
    if (filled.includes('server')) leaveServer();
    unlight?.();
    unlight = ctx.clock.after(PASTE_HIGHLIGHT_MS, () => {
      unlight = undefined;
      update(() => ({ highlight: [] }));
    });
  }

  /** `again`: Try again, whose button stays, busy, while the parser is asked for. */
  function paste(text: string, how: PasteHow = 'paste', again = false): void {
    if (text.trim() === '') {
      reading.drop();
      update(() => ({ paste: text, pasteNote: null }));
      return;
    }
    const done = reading.read(text, {
      read(found, late) {
        if (found !== null) {
          fill(found, 'box', late);
          return;
        }
        // Nothing typed is overwritten (AC4), and an earlier paste's light goes out with its words.
        // Characters that came at once and aren't recognised are typing: read when the box is left.
        if (how === 'paste') {
          unlight?.();
          unlight = undefined;
          update(() => ({ paste: text, pasteNote: UNKNOWN, highlight: [] }));
        } else {
          update(() => ({ paste: text, pasteNote: null }));
        }
      },
      unread() {
        if (how === 'paste') update(() => ({ pasteNote: { s: 'unread', from: 'box' } }));
      },
    });
    if (done) return;
    const waits: PasteNote = { s: 'reading', from: 'box', again };
    update(() => ({ paste: text, pasteNote: how === 'paste' ? waits : null }));
  }

  /** A link pasted in the server field; the clean-up reads one too, as the field is left (US-02). */
  function pasteServer(text: string, again = false): void {
    if (text.trim() === '') return;
    // The box's text is waiting already: an address the keyboard put here is the clean-up's.
    const { pasteNote } = state.get();
    if (pasteNote?.s === 'reading' && pasteNote.from === 'box') return;
    /** Nothing to say of it: after Try again, its line goes. */
    const silent = (): void =>
      update((now) => (now.pasteNote?.s === 'reading' ? { pasteNote: null } : {}));
    const done = reading.read(text, {
      read(found, late) {
        if (found === null || (found.username === undefined && found.password === undefined)) {
          silent();
          return;
        }
        // Credentials without a server: what the field holds isn't an address, so it empties.
        const empties = found.server === undefined && state.get().fields.server === text;
        fill(empties ? { ...found, server: '' } : found, 'server', late);
      },
      unread() {
        // The clean-up reads every kind of link: only a message on one line needs the parser.
        if (state.get().fields.server !== text || session.cleanServer(text).ok) silent();
        else update(() => ({ pasteNote: { s: 'unread', from: 'server' } }));
      },
    });
    if (!done && again) update(() => ({ pasteNote: { s: 'reading', from: 'server', again } }));
  }

  /** The check's outcome: the form's refused fields, or the card (the screen is still open). */
  function settle(result: CheckResult): void {
    check = undefined;
    if (result.kind === 'invalid') {
      const errors: Partial<Record<LoginField, FieldErrorCode>> = {};
      for (const { field, code } of result.fields) {
        const name = FIELD_OF[field];
        if (name !== undefined) errors[name] = code;
      }
      const at = LOGIN_FIELDS.find((field) => errors[field] !== undefined);
      update(() => ({
        errors,
        status: at === undefined ? { s: 'editing' } : { s: 'editing', at },
      }));
    } else if (result.kind === 'failed') {
      const { error, status } = result;
      // US-08 AC4: a replace whose check got no answer changes nothing, so no Save anyway.
      const unchecked = replacing === undefined ? result.unchecked : undefined;
      update(() => ({
        status: {
          s: 'failed',
          error,
          ...(status === undefined ? {} : { status }),
          ...(unchecked === undefined ? {} : { account: unchecked }),
          save: IDLE,
        },
      }));
    } else {
      const { status, account, replace } = result;
      update(() => ({
        status: {
          s: 'checked',
          status,
          account,
          ...(replace === undefined ? {} : { replace }),
          save: IDLE,
        },
        nickname: account.nickname,
      }));
    }
  }

  /** Saved: nothing typed is kept any longer; a new stack at the language step or Home (AC7). */
  async function saved(): Promise<void> {
    signedIn = true;
    kept.set({ server: '', username: '' });
    const path = await pathAfterAccountSaved(ctx.services.languages);
    if (disposed) return;
    state.set({ ...state.get(), fields: NOTHING_TYPED, nickname: '' });
    ctx.navigation.reset(path);
    // The account just saved is the one in use.
    const added = session.active.get();
    if (sending && send !== undefined && added !== null)
      ctx.navigation.navigate(send.path(added.id));
  }

  /**
   * Replaced (US-08): a toast names the account. The account in use opens again as after a save
   * (another server may need the language step, US-63 AC9); another one's row is where it was.
   */
  async function replaced(replacement: Replacement): Promise<void> {
    const { t } = ctx.i18n.translator.get();
    void ctx.overlays.showToast({
      text: t('onboarding.replace.done', isolate(replacement.nickname)),
    });
    if (session.active.get()?.id === replacement.id) {
      await saved();
      return;
    }
    signedIn = true;
    kept.set({ server: '', username: '' });
    if (disposed) return;
    state.set({ ...state.get(), fields: NOTHING_TYPED, nickname: '' });
    if (!ctx.navigation.back()) ctx.navigation.reset(HOME_ROUTE);
  }

  /** The save's or the replace's outcome on the card it was pressed on. */
  function settleSave(result: SaveResult, kind: SaveKind, replacement?: Replacement): void {
    if (result.kind === 'saved') {
      void (replacement === undefined ? saved() : replaced(replacement));
      return;
    }
    const now = state.get().status;
    if (now.s !== 'checked' && now.s !== 'failed') return;
    // Edited while it ran: nothing to try again, the check's message says what is next.
    const save: SaveState =
      now.s === 'failed' && now.edited === true ? IDLE : { s: 'failed', error: result.error, kind };
    update(() => ({ status: { ...now, save } }));
  }

  /** A save or a replace that rejected all the same is a failed one, with its op. */
  const failedAs =
    (op: 'save-account' | 'replace-account') =>
    (caught: unknown): SaveResult => ({ kind: 'failed', error: toAppError(caught, op) });

  function save(thenSend: boolean): void {
    const { status, nickname } = state.get();
    if (status.s !== 'checked' && status.s !== 'failed') return;
    const { account } = status;
    if (account === undefined || status.save.s === 'saving') return;
    // Save anyway from a message has no nickname field: the pre-fill (US-04 AC1).
    const name = status.s === 'checked' ? nickname.trim() : account.nickname;
    if (name === '') return;
    sending = thenSend;
    update(() => ({ status: { ...status, save: { s: 'saving', kind: 'save' } } }));
    void account
      .save(name)
      .then(undefined, failedAs('save-account'))
      .then((result) => settleSave(result, 'save'));
  }

  return {
    state,
    mode,
    card: derived([state], ([now]) => onCard(now.status)),

    input(field, value) {
      update((now) => ({
        fields: { ...now.fields, [field]: value },
        errors: clear(now.errors, field),
        highlight: now.highlight.filter((lit) => lit !== field),
        ...(field === 'server' ? { hint: null } : {}),
        // The note under the server field was about what it held.
        ...(field === 'server' && noteFrom(now.pasteNote) === 'server' ? { pasteNote: null } : {}),
      }));
    },

    leaveServer,

    paste,

    pasteServer: (text) => pasteServer(text),

    typePaste(text) {
      reading.drop();
      update(() => ({ paste: text, pasteNote: null }));
    },

    leavePaste() {
      const { paste: text, pasteNote } = state.get();
      if (text.trim() !== '' && pasteNote === null) paste(text);
    },

    pasteAgain() {
      const { paste: text, pasteNote, fields } = state.get();
      if (pasteNote?.s !== 'unread') return;
      if (pasteNote.from === 'box') paste(text, 'paste', true);
      else pasteServer(fields.server, true);
    },

    submit() {
      const { status } = state.get();
      if (status.s === 'checking' || saving(status)) return;
      const from = status.s === 'editing' ? 'form' : 'card';
      // Enter from the keyboard may come before the server field is left: clean it now. Under a
      // check's message too: on touch the fields are still there (05 §4.2).
      leaveServer();
      const { fields, errors } = state.get();
      const missing = missingFields(fields);
      if (missing.length > 0 || errors.server !== undefined) {
        update((now) => ({
          errors: missing.reduce<FieldErrors>((all, field) => ({ ...all, [field]: 'required' }), {
            ...now.errors,
          }),
        }));
        return;
      }
      const running = new AbortController();
      check = running;
      // A paste that still waits is late: the fields under the check stay as they were sent.
      reading.drop();
      update((now) => ({
        status: { s: 'checking', from },
        ...(now.pasteNote?.s === 'reading' ? { pasteNote: null } : {}),
      }));
      // `check` settles with a result; a rejection all the same is a failed check.
      const failed = (caught: unknown): CheckResult => ({
        kind: 'failed',
        error: toAppError(caught, 'check-account'),
      });
      const now = mode.get();
      const asked =
        now.s === 'replace'
          ? session.check(state.get().fields, running.signal, now.target.id)
          : session.check(state.get().fields, running.signal);
      void asked.then(undefined, failed).then((result) => {
        if (!running.signal.aborted) settle(result);
      });
    },

    typeNickname(value) {
      update(() => ({ nickname: value }));
    },

    canSend: send?.shown ?? NEVER,

    save: () => save(false),

    saveAndSend: () => save(true),

    replace() {
      const { status } = state.get();
      if (status.s !== 'checked' || status.replace === undefined) return;
      if (status.save.s === 'saving') return;
      const { replace: replacement } = status;
      update(() => ({ status: { ...status, save: { s: 'saving', kind: 'replace' } } }));
      void replacement
        .replace()
        .then(undefined, failedAs('replace-account'))
        .then((result) => settleSave(result, 'replace', replacement));
    },

    edit(at = 'submit') {
      const { status } = state.get();
      if (!onCard(status) || saving(status)) return;
      check?.abort();
      check = undefined;
      update(() => ({ status: { s: 'editing', at } }));
    },

    back() {
      ctx.navigation.back();
    },

    dispose() {
      disposed = true;
      reading.drop();
      check?.abort();
      check = undefined;
      unlight?.();
      unlight = undefined;
      const { server, username } = state.get().fields;
      if (!signedIn) kept.set({ server, username });
      // The card's account goes too: the session's closure holds the credentials until Save.
      state.set({
        ...state.get(),
        fields: NOTHING_TYPED,
        paste: '',
        nickname: '',
        status: { s: 'editing' },
      });
    },
  };
}
