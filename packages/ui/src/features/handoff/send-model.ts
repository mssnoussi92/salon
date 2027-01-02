// Send to TV's model (US-05b; S05, 05 §4.3.2; ADR-0012 §7, §11; US-05 AC2, AC7), framework-free so
// its rules are tested without a view.
// - The code first: six digits, from the route's `?code=` (the TV's QR code) or typed; anything
//   else is dropped, so a paste of "482 913" fills all six.
// - The saved accounts in Accounts' order, a tick each; **All** ticks every one that can be sent.
//   An account that is out (expired, disabled, login refused: `outReason`) can't be ticked: the TV
//   couldn't keep it. From Accounts nothing is ticked, unless one account is saved; from an
//   account's menu (`?id=`) that account is.
// - **Send a new account instead**: the three fields with smart paste, checked here first
//   (`sendNew`: ONB-06), "Save it on this phone too" ticked in the app and unticked on the QR page
//   with nothing saved (05 §4.3.2: Safari's storage is not the Home Screen app's).
// - One press, one `PUT`, never sent again by itself (a code works once). What a failure means is
//   CORE-17's `SendProblem`: a code that doesn't work clears the code and keeps the ticks; too many
//   wrong codes waits a minute; a refusal says nothing was sent and offers Try again; no answer
//   never says that (US-05 AC7): the code is cleared, look at the other device first.
// - Nothing here holds a credential beyond the new account's fields while the screen is open; the
//   route holds the TV's code and an AccountId only (03 §3.6).
import {
  HANDOFF_MAX_ACCOUNTS,
  outReason,
  type AccountDraft,
  type AccountView,
  type NewAccountSent,
  type OutReason,
  type SendOutcome,
} from '@salon/core/app';
import {
  parseAccountId,
  toAppError,
  type AccountId,
  type AccountStatus,
  type AppError,
  type FieldErrorCode,
} from '@salon/core/domain';
import { derived, writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import { pathAfterAccountSaved } from '../languages/first-run.ts';
import { createPasteReading, type PasteWait } from '../onboarding/paste-reading.ts';
import type { LoginField, LoginFields, ServerChange } from '../onboarding/types.ts';
import type { HandoffAvailability, HandoffSender, SendToTvDeps } from './send-types.ts';

/** The TV's code: 6 digits (ADR-0012 §1). */
export const CODE_LENGTH = 6;

/** Five wrong codes in a minute block this device for one minute (US-05 AC5). */
const LIMITED_MS = 60_000;

const LOGIN_FIELDS: readonly LoginField[] = ['server', 'username', 'password'];

/** The FieldError names of the Xtream form as the fields' own. */
const FIELD_OF: Readonly<Record<string, LoginField>> = {
  baseUrl: 'server',
  username: 'username',
  password: 'password',
};

/** One saved account's row. */
export interface SendRow {
  /** CORE-11a's view: the nickname as every screen shows it, the host partly hidden. */
  readonly account: AccountView;
  /** Why it can't be sent; null: it can. */
  readonly out: OutReason | null;
  readonly ticked: boolean;
}

/** The list's first row (two or more saved accounts): ticked once every account that can be is. */
interface AllRow {
  readonly shown: boolean;
  readonly ticked: boolean;
  /** At least one account can be ticked. */
  readonly enabled: boolean;
}

/** The saved accounts, or a new account typed here. */
type SendMode = 'saved' | 'new';

/** What the last press got instead of "Sent" (05 §4.3.2). */
export type ShownProblem =
  /** Mistyped, expired or used: the code is cleared and the cursor goes back in it. */
  | { readonly s: 'code' }
  /** The helper refused it (503, no companion): nothing was sent; Try again. */
  | { readonly s: 'refused' }
  /** No answer, or a connection lost: the TV may have them; the code is cleared. */
  | { readonly s: 'unsure' }
  /** Ticked accounts whose saved details can't be read: unticked; nothing was sent. */
  | { readonly s: 'accounts'; readonly count: number }
  /** More than 40 (the button stops it first). */
  | { readonly s: 'too-many' }
  /** The new account's check (ONB-06): the error table's words. */
  | { readonly s: 'check'; readonly error: AppError; readonly status?: AccountStatus };

type SendPhase =
  | { readonly s: 'editing' }
  | { readonly s: 'sending' }
  /** "Sent. Look at the other device.": how many, and a new account that wasn't saved here too. */
  | { readonly s: 'sent'; readonly count: number; readonly saveError: AppError | null };

/** Why the main button does nothing yet, said under it (05 §4.3.2); null: it sends. */
export type SendBlock =
  | { readonly s: 'code' }
  | { readonly s: 'tick' }
  | { readonly s: 'fields'; readonly missing: readonly LoginField[] }
  | { readonly s: 'too-many' }
  /** Too many wrong codes: a minute from the refusal. */
  | { readonly s: 'wait' };

/** What the server field's clean-up said (05 §4.2), as the account form's. */
interface ServerHint {
  readonly changes: readonly ServerChange[];
  readonly https: boolean;
}

/** What the last paste did: the fields it filled and those still empty, or nothing recognised. */
type PasteNote =
  | {
      readonly s: 'filled';
      readonly filled: readonly LoginField[];
      readonly missing: readonly LoginField[];
    }
  | { readonly s: 'unknown' }
  /** The text waits for its reader, or the reader didn't load (the account form's words). */
  | PasteWait;

/** The new account's fields, as typed. */
interface NewAccount {
  readonly fields: LoginFields;
  readonly errors: Readonly<Partial<Record<LoginField, FieldErrorCode>>>;
  readonly hint: ServerHint | null;
  /** The paste box's text, kept while it isn't recognised. */
  readonly paste: string;
  readonly note: PasteNote | null;
  /** "Save it on this phone too". */
  readonly save: boolean;
}

/** Where the view moves the focus next: the code (cleared), the problem's action, a field, Done. */
export type FocusAsk =
  | { readonly at: 'code' | 'problem' | 'list' | 'mode' | 'send' | 'done' | 'paste' }
  | { readonly at: 'field'; readonly field: LoginField };

interface FocusRequest {
  readonly n: number;
  readonly ask: FocusAsk;
  /** A paste that waited for its reader: only if the focus is still where it was made. */
  readonly late: boolean;
}

export interface SendModel extends ScreenModel {
  readonly available: ReadableStore<HandoffAvailability>;
  readonly code: ReadableStore<string>;
  readonly mode: ReadableStore<SendMode>;
  readonly rows: ReadableStore<readonly SendRow[]>;
  readonly all: ReadableStore<AllRow>;
  /** Ticked rows that can be sent: "Send ‹3› accounts". */
  readonly count: ReadableStore<number>;
  /** At least one account is saved on this device: the way back to them from a new account. */
  readonly hasSaved: ReadableStore<boolean>;
  /** Opened from the TV's QR code with nothing saved here (05 §4.3.2: the iPhone's Safari). */
  readonly qrPage: boolean;
  readonly newAccount: ReadableStore<NewAccount>;
  readonly phase: ReadableStore<SendPhase>;
  readonly problem: ReadableStore<ShownProblem | null>;
  readonly block: ReadableStore<SendBlock | null>;
  /** A request for the focus, renewed each time (the view follows it once). */
  readonly focus: ReadableStore<FocusRequest | null>;
  /** The code field's text: its digits are kept, six at most. */
  setCode(text: string): void;
  tick(id: AccountId, on: boolean): void;
  tickAll(on: boolean): void;
  /** Send a new account instead · Send saved accounts instead. */
  setMode(mode: SendMode): void;
  input(field: LoginField, value: string): void;
  /** The server field was left: the cleaned address and what changed (05 §4.2). */
  leaveServer(): void;
  /** Text pasted in the paste box, or in the server field (`server`). */
  paste(text: string, into?: 'box' | 'server'): void;
  typePaste(text: string): void;
  leavePaste(): void;
  /** Try again, after a paste whose reader didn't load. */
  pasteAgain(): void;
  setSave(on: boolean): void;
  /** The main button, and Try again. Nothing while blocked or sending. */
  send(): Promise<void>;
  /** Done after "Sent": back where the person came from. */
  done(): void;
  /** OK without the companion: Accounts, or Welcome with no saved account (05 §4.3). */
  leave(): void;
  /** ‹ Back (05 P4). */
  back(): void;
}

/** The digits of `text`, six at most. */
export function codeOf(text: string): string {
  return text.replace(/[^0-9]/g, '').slice(0, CODE_LENGTH);
}

const NOTHING_TYPED: LoginFields = { server: '', username: '', password: '' };

/** The pasted text hasn't been read: its reader is loading, or didn't load. */
const isWait = (note: PasteNote | null): boolean => note?.s === 'reading' || note?.s === 'unread';

/** The empty fields, in form order. */
function missingFields(fields: LoginFields): readonly LoginField[] {
  return LOGIN_FIELDS.filter((field) => fields[field].trim() === '');
}

/** The rows the route and the saved accounts give at the opening: whom to tick first. */
function firstTicks(views: readonly AccountView[], asked: AccountId | null): Set<AccountId> {
  const can = views.filter((view) => outReason(view) === null);
  if (asked !== null) {
    return new Set(can.some((view) => view.id === asked) ? [asked] : []);
  }
  const [one] = can;
  return new Set(views.length === 1 && one !== undefined ? [one.id] : []);
}

export function createSendModel(
  ctx: AppContext,
  deps: SendToTvDeps,
  params: RouteParams,
): SendModel {
  const { clock, navigation } = ctx;
  const opened = deps.accounts.get();
  const fromCode = codeOf(params['code'] ?? '');
  const qrPage = params['code'] !== undefined && opened.length === 0;
  const code = writable(fromCode);
  const mode = writable<SendMode>(opened.length === 0 ? 'new' : 'saved');
  const ticks = writable<ReadonlySet<AccountId>>(
    firstTicks(opened, parseAccountId(params['id'] ?? '')),
  );
  const newAccount = writable<NewAccount>({
    fields: NOTHING_TYPED,
    errors: {},
    hint: null,
    paste: '',
    note: null,
    save: !qrPage,
  });
  const phase = writable<SendPhase>({ s: 'editing' });
  const problem = writable<ShownProblem | null>(null);
  const waiting = writable(false);
  const focus = writable<FocusRequest | null>(null);
  let asks = 0;
  const ask = (next: FocusAsk, late = false): void => {
    asks += 1;
    focus.set({ n: asks, ask: next, late });
  };
  let disposed = false;
  let stopWaiting: Unsubscribe = () => undefined;
  const sending = new AbortController();
  /** What reads a pasted login, asked for as the screen opens (CHORE-SIZE-17). */
  const reading = createPasteReading(
    () => deps.form.pasteReader(),
    () => newAccount.get().fields,
  );
  /** The new account's draft, kept while its fields don't change: a second send isn't checked again. */
  let drafted: { readonly fields: LoginFields; readonly draft: AccountDraft } | null = null;

  const rows = derived([deps.accounts, ticks], ([views, ticked]) =>
    views.map((account): SendRow => {
      const out = outReason(account);
      return { account, out, ticked: out === null && ticked.has(account.id) };
    }),
  );
  const count = derived([rows], ([list]) => list.filter((row) => row.ticked).length);
  const all = derived([rows], ([list]): AllRow => {
    const can = list.filter((row) => row.out === null);
    return {
      shown: list.length >= 2,
      enabled: can.length > 0,
      ticked: can.length > 0 && can.every((row) => row.ticked),
    };
  });
  const hasSaved = derived([deps.accounts], ([views]) => views.length > 0);
  const block = derived(
    [code, mode, count, newAccount, waiting],
    ([digits, now, ticked, typed, wait]): SendBlock | null => {
      if (wait) return { s: 'wait' };
      // Before the code: nobody should type six digits to learn that the list is too long.
      if (now !== 'new' && ticked > HANDOFF_MAX_ACCOUNTS) return { s: 'too-many' };
      if (digits.length < CODE_LENGTH) return { s: 'code' };
      if (now === 'new') {
        const missing = missingFields(typed.fields);
        return missing.length === 0 ? null : { s: 'fields', missing };
      }
      return ticked === 0 ? { s: 'tick' } : null;
    },
  );

  const update = (change: (now: NewAccount) => Partial<NewAccount>): void => {
    const now = newAccount.get();
    newAccount.set({ ...now, ...change(now) });
  };
  /** An edit: the last problem's words go (a refusal's and a check's too: the next press says). */
  const edited = (): void => {
    if (problem.get() !== null) problem.set(null);
  };

  function setCode(text: string): void {
    const digits = codeOf(text);
    if (digits === code.get()) return;
    code.set(digits);
    edited();
  }

  function tick(id: AccountId, on: boolean): void {
    const row = rows.get().find((each) => each.account.id === id);
    if (row === undefined || row.out !== null) return;
    const next = new Set(ticks.get());
    if (on) next.add(id);
    else next.delete(id);
    ticks.set(next);
    edited();
  }

  function tickAll(on: boolean): void {
    const can = rows.get().filter((row) => row.out === null);
    ticks.set(new Set(on ? can.map((row) => row.account.id) : []));
    edited();
  }

  /** Too many wrong codes: the button waits a minute (US-05 AC5), the code kept. */
  function waitAMinute(error: AppError): void {
    stopWaiting();
    waiting.set(true);
    stopWaiting = clock.after(error.retryAfterMs ?? LIMITED_MS, () => {
      if (!disposed) waiting.set(false);
    });
  }

  /** What a failed send means on this screen (05 §4.3.2; CORE-17's `SendProblem`). */
  function failed(outcome: Extract<SendOutcome, { readonly kind: 'failed' }>): void {
    switch (outcome.why) {
      case 'code':
        code.set('');
        problem.set({ s: 'code' });
        ask({ at: 'code' });
        return;
      case 'limited':
        waitAMinute(outcome.error);
        problem.set(null);
        return;
      case 'refused':
        problem.set({ s: 'refused' });
        ask({ at: 'problem' });
        return;
      case 'unsure':
        code.set('');
        problem.set({ s: 'unsure' });
        ask({ at: 'code' });
        return;
      case 'accounts': {
        const gone = new Set(outcome.ids ?? []);
        ticks.set(new Set([...ticks.get()].filter((id) => !gone.has(id))));
        problem.set({ s: 'accounts', count: Math.max(1, gone.size) });
        ask({ at: 'list' });
        return;
      }
      case 'too-many':
        problem.set({ s: 'too-many' });
        ask({ at: 'list' });
        return;
      case 'check':
        problem.set({
          s: 'check',
          error: outcome.error,
          ...(outcome.status === undefined ? {} : { status: outcome.status }),
        });
        ask({ at: 'problem' });
        return;
    }
  }

  /** The new account's draft, or its refused fields named (nothing sent). */
  function draftNow(): AccountDraft | null {
    const { fields } = newAccount.get();
    if (drafted !== null && drafted.fields === fields) return drafted.draft;
    const draft = deps.form.draft(fields);
    if (draft.ok) {
      drafted = { fields, draft: draft.value };
      return draft.value;
    }
    const errors: Partial<Record<LoginField, FieldErrorCode>> = {};
    for (const { field, code: why } of draft.error) {
      const name = FIELD_OF[field];
      if (name !== undefined) errors[name] = why;
    }
    update(() => ({ errors }));
    const first = LOGIN_FIELDS.find((field) => errors[field] !== undefined);
    if (first !== undefined) ask({ at: 'field', field: first });
    return null;
  }

  /** One `PUT` through the sender: the ticked saved accounts, or the new account's draft. */
  function sendWith(
    sender: HandoffSender,
    digits: string,
    draft: AccountDraft | null,
  ): Promise<SendOutcome | NewAccountSent> {
    if (draft === null) {
      const ids = rows
        .get()
        .filter((row) => row.ticked)
        .map((row) => row.account.id);
      return sender.send(digits, ids);
    }
    const typed = newAccount.get();
    return sender.sendNew(
      digits,
      { draft, nickname: deps.form.nickname(typed.fields.server), save: typed.save },
      sending.signal,
    );
  }

  async function send(): Promise<void> {
    if (phase.get().s !== 'editing' || block.get() !== null) return;
    // A paste that still waits is late: the fields stay as they are sent.
    reading.drop();
    update((now) => (now.note?.s === 'reading' ? { note: null } : {}));
    const digits = code.get();
    const draft = mode.get() === 'new' ? draftNow() : null;
    if (mode.get() === 'new' && draft === null) return;
    problem.set(null);
    phase.set({ s: 'sending' });
    let result: SendOutcome | NewAccountSent;
    try {
      result = await sendWith(await deps.sender(), digits, draft);
    } catch (caught) {
      // The sender's chunk didn't load (the sender itself never rejects): nothing was sent, and
      // Try again loads it again.
      if (disposed) return;
      phase.set({ s: 'editing' });
      failed({ kind: 'failed', why: 'refused', error: toAppError(caught, 'send-handoff') });
      return;
    }
    if (disposed) return;
    const outcome = 'send' in result ? result.send : result;
    const saveError = 'send' in result ? result.saveError : null;
    if (outcome.kind === 'sent') {
      phase.set({ s: 'sent', count: outcome.count, saveError });
      ask({ at: 'done' });
      return;
    }
    phase.set({ s: 'editing' });
    failed(outcome);
  }

  /**
   * Done (05 §4.3.2): back where the person came from. Welcome is left behind once an account was
   * saved here (a new one, "Save it on this phone too"), for the language step or Home, as after
   * any first save (US-63 AC1).
   */
  async function done(): Promise<void> {
    const saved = deps.accounts.get().length > 0;
    if (navigation.back() && !(saved && navigation.path.get() === deps.welcome)) return;
    navigation.reset(saved ? await pathAfterAccountSaved(ctx.services.languages) : deps.welcome);
  }

  /** OK without the companion (05 §4.3): Accounts, or Welcome with no saved account. */
  function leave(): void {
    if (deps.accounts.get().length > 0) navigation.navigate(deps.manage, { replace: true });
    else if (!navigation.back()) navigation.reset(deps.welcome);
  }

  /** `again`: Try again, whose button stays, busy, while the reader is asked for. */
  function paste(text: string, into: 'box' | 'server' = 'box', again = false): void {
    const done = reading.read(text, {
      read(found, late) {
        if (found === null) {
          // A plain address in the server field is the clean-up's, when the field is left.
          if (into === 'box') update(() => ({ paste: text, note: { s: 'unknown' } }));
          if (again) ask({ at: 'paste' }, late);
          return;
        }
        filledIn(found, late);
      },
      unread() {
        if (into === 'box') update(() => ({ note: { s: 'unread' } }));
      },
    });
    if (!done && into === 'box') update(() => ({ paste: text, note: { s: 'reading', again } }));
  }

  function filledIn(found: Partial<LoginFields>, late: boolean): void {
    update((now) => {
      const fields = { ...now.fields, ...found };
      const filled = LOGIN_FIELDS.filter((field) => found[field] !== undefined);
      const errors = { ...now.errors };
      for (const field of filled) delete errors[field];
      return {
        fields,
        errors,
        hint: null,
        paste: '',
        // None: it waited, and every field it holds was typed by hand meanwhile.
        note: filled.length === 0 ? null : { s: 'filled', filled, missing: missingFields(fields) },
      };
    });
    edited();
    const [first] = missingFields(newAccount.get().fields);
    ask(first === undefined ? { at: 'send' } : { at: 'field', field: first }, late);
  }

  return {
    available: deps.available,
    code,
    mode,
    rows,
    all,
    count,
    hasSaved,
    qrPage,
    newAccount,
    phase,
    problem,
    block,
    focus,
    setCode,
    tick,
    tickAll,
    setMode(next) {
      if (next === mode.get()) return;
      if (next === 'saved' && deps.accounts.get().length === 0) return;
      mode.set(next);
      problem.set(null);
      ask({ at: 'mode' });
    },
    input(field, value) {
      update((now) => {
        const errors = { ...now.errors };
        delete errors[field];
        return {
          fields: { ...now.fields, [field]: value },
          errors,
          ...(field === 'server' ? { hint: null } : {}),
        };
      });
      edited();
    },
    leaveServer() {
      const { fields } = newAccount.get();
      if (fields.server.trim() === '') return;
      const clean = deps.form.cleanServer(fields.server);
      if (!clean.ok) {
        update((now) => ({ errors: { ...now.errors, server: clean.error }, hint: null }));
        return;
      }
      update((now) => ({
        fields: {
          server: clean.server,
          username: now.fields.username === '' ? (clean.username ?? '') : now.fields.username,
          password: now.fields.password === '' ? (clean.password ?? '') : now.fields.password,
        },
        hint:
          clean.changes.length > 0 || clean.https
            ? { changes: clean.changes, https: clean.https }
            : null,
      }));
    },
    paste,
    typePaste(text) {
      reading.drop();
      update((now) => ({ paste: text, ...(isWait(now.note) ? { note: null } : {}) }));
    },
    leavePaste() {
      const { paste: text, note } = newAccount.get();
      if (text.trim() !== '' && note?.s !== 'unknown' && !isWait(note)) paste(text);
    },
    pasteAgain() {
      const { paste: text, note } = newAccount.get();
      if (note?.s === 'unread') paste(text, 'box', true);
    },
    setSave(on) {
      update(() => ({ save: on }));
    },
    send,
    done: () => void done(),
    leave,
    back: () => {
      navigation.back();
    },
    dispose() {
      disposed = true;
      reading.drop();
      stopWaiting();
      sending.abort();
    },
  };
}
