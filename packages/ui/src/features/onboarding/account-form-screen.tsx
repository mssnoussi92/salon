// The account form (S02; US-02, 05 §4.2): the paste box (not on TV; US-03), Server address,
// Username, Password with Show, and Check account, in one column (US-02 AC5), on its own page at
// `/accounts/new` (Welcome's Add an account, Accounts' too): the title, how to type, the form. On
// touch the title and ‹ Back are the frame's, Check account is in the slot, and a provider's error
// takes the place of the first line, over the fields as they were typed (UI-19a).
// The field rules (05 §4.2): the server's clean-up is visible (the cleaned address and what
// changed, under the field); Check account stays disabled, and focusable on TV, until all three
// fields are filled, and names the missing ones (AC4); a refused value shows under its field with
// the danger edge (05 §4.14.1). The check's outcome is the check card (US-04, check-card.tsx), the
// form's second step in the same place; Back from it brings the form back as it was typed, the
// focus where the card sends it. TV text fields have two states (the kit's TextField):
// Enter/Done ends editing and opens the next field, and after the password goes to Check account
// with the keyboard closed; while a field is edited on the page, the form shifts up so the field
// sits in the top third of the screen, above the TV's keyboard. WSK-02: a line says where the
// account is kept.
// Smart paste (US-03; 05 §4.2): the fields a paste filled are lit for a moment and named under the
// paste box (or under the server field, for a link pasted there), and the focus goes to the first
// field still empty (AC2), or to Check account: nothing is checked before it is pressed (AC1).
// Unrecognised text changes nothing, and the formats the box reads are listed (AC4). A text whose
// reader is still loading, or didn't load, says so in the same place (PasteWaitNote).
// Replace in place (US-08; 05 §4.2 replace mode) at `/accounts/:id/replace`: the same page, titled
// "Replace details for “‹nickname›”", with the saved account's server filled in, so the focus
// starts on Username (05 §5.4); a short line while the account is read, and a message with ‹ Back
// when it isn't saved any more.
// With the companion (US-05a; 05 §4.2), the TV add form shows **Receive from my phone** under the
// lead line, above the fields: one Up from the server field, which keeps the initial focus. Not in
// replace mode, and not without the companion.
import { parseAccountId, type FieldErrorCode } from '@salon/core/domain';
import { writable, type UiMode, type WritableStore } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { EmptyState, Notice } from '../../components/feedback.tsx';
import { PasswordField, TextField } from '../../components/field.tsx';
import { pointerPress, useStill } from '../../components/pointer-press.ts';
import { LoadingLine } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { MessageKey, Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { TABLE_SCOPE } from '../../shell/header/header-model.ts';
import { pageReveal } from '../../shell/page-reveal.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useTableSlot } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { placeWords, receives } from '../handoff/here.ts';
import type { ReceiveEntry } from '../handoff/receive-types.ts';
import { PageTop } from '../tracks/page-top.tsx';
import styles from './account-form.module.css';
import {
  createAccountFormModel,
  missingFields,
  noteFrom,
  saving,
  type AccountFormModel,
  type FormMode,
  type PasteNote,
  type ServerHint,
} from './account-form-model.ts';
import { CheckCard, CheckProblem } from './check-card.tsx';
import { PASTE_AGAIN, PasteBox, pasteHow, PasteWaitNote, stillAtPaste } from './paste-box.tsx';
import type { AccountFormDeps, AccountKeeping, KeptFields, LoginField } from './types.ts';

/** The server field's placeholder, the same in every language (US-01 AC3). */
const EXAMPLE_SERVER = 'http://provider.example:8080';

/** A refused field's words (05 §4.14.1 "Field message"), per field: catalogue keys are dot.case. */
const FIELD_WORDS = {
  server: {
    required: 'onboarding.form.required',
    invalid: 'onboarding.form.server.invalid',
    'too-long': 'onboarding.form.server.toolong',
  },
  username: {
    required: 'onboarding.form.required',
    invalid: 'onboarding.form.invalid',
    'too-long': 'onboarding.form.toolong',
  },
  password: {
    required: 'onboarding.form.required',
    invalid: 'onboarding.form.invalid',
    'too-long': 'onboarding.form.toolong',
  },
} as const satisfies Record<LoginField, Record<FieldErrorCode, MessageKey>>;

/** Where the account is kept, in words (WSK-02). */
const KEEPING_WORDS = {
  device: 'onboarding.form.saved',
  page: 'onboarding.form.page',
} as const satisfies Record<AccountKeeping, MessageKey>;

/** What the paste box reads, as the hint for unrecognised text lists it (US-03 AC4). */
const PASTE_FORMATS = [
  'onboarding.form.paste.format.link',
  'onboarding.form.paste.format.stream',
  'onboarding.form.paste.format.message',
] as const satisfies readonly MessageKey[];

/** The zone the form is entered by: the first empty field (05 §5.4), or Check account. */
function firstStop(missing: readonly LoginField[], mode: UiMode): string {
  // All three empty on the desktop: the paste box first, the easiest way in (05 §4.2). Not on touch:
  // a field's box takes the focus without its keyboard, which the paste box would open at once.
  if (mode === 'desktop' && missing.length === 3) return 'paste';
  const [first] = missing;
  if (first === undefined) return mode === 'touch' ? 'password-row' : 'submit';
  return first === 'password' ? 'password-row' : first;
}

interface BodyProps {
  readonly model: AccountFormModel;
  readonly keeping: AccountKeeping;
}

interface SlotProps {
  /** A paste just filled it: lit for a moment (05 §4.2 "briefly highlights them"). */
  readonly lit: boolean;
  readonly onInput?: (event: Event) => void;
  readonly children: ComponentChildren;
}

/** A field's place in the column, where a paste lights it. */
function Slot({ lit, onInput, children }: SlotProps) {
  return (
    <div class={cx(styles.slot, lit && styles.lit)} onInput={onInput}>
      {children}
    </div>
  );
}

/** The server field's place: after the paste box, with its own paste's Try again before Username. */
const SERVER_ORDER = -1;

interface PasteNoteProps {
  readonly note: PasteNote;
  readonly onAgain: () => void;
}

/** What the last paste did, in words: the fields filled and still empty, or the formats read. */
function PasteNoteText({ note, onAgain }: PasteNoteProps) {
  const { t } = useTranslator();
  if (note.s === 'reading' || note.s === 'unread') {
    const place = note.from === 'server' ? { order: SERVER_ORDER + 0.5 } : {};
    return <PasteWaitNote wait={note} onAgain={onAgain} {...place} />;
  }
  if (note.s === 'filled') {
    return <Notice live text={t('onboarding.form.paste.filled', note.filled, note.missing)} />;
  }
  return (
    <div class={UTILITY_CLASSES.secondary} role="status">
      <Notice text={t('onboarding.form.paste.unknown')} />
      <ul class={styles.formats}>
        {PASTE_FORMATS.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ul>
    </div>
  );
}

/** The fields, Check account, and where the account is kept. */
function FormBody({ model, keeping }: BodyProps) {
  const { t } = useTranslator();
  const ui = useUiMode();
  const tv = ui === 'tv';
  const touch = ui === 'touch';
  const { engine, scoped } = useFocusEngine();
  /** Check account: in the slot on touch (05 §4.2), else at the column's foot. */
  const submitId = touch ? `${TABLE_SCOPE}/submit` : scoped('submit');
  const { fields, errors, hint, paste, pasteNote, highlight, status } = useStore(model.state);
  const missing = missingFields(fields);
  const checking = status.s === 'checking';
  const root = useRef<HTMLDivElement>(null);
  // The first stop, as the form opened: the zone's entry rule (05 §5.4).
  const [entry] = useState(() => firstStop(missing, ui));
  // The server field's text before an input event, to tell a paste from typing.
  const serverBefore = useRef(fields.server);
  serverBefore.current = fields.server;
  // The paste last acted on: a note already there when the form is drawn again moves nothing.
  const placed = useRef(pasteNote);
  const atPaste = stillAtPaste(engine, scoped);
  const atAgain = engine.focused.get()?.id === scoped(PASTE_AGAIN);

  /** The field focused and edited: its keyboard opens (TV: UNVERIFIED, G0-1, G0-2; 05 UV-5). */
  const editField = (field: LoginField): void => {
    engine.focus(scoped(field));
    root.current?.ownerDocument
      .getElementById(`${scoped(field)}-input`)
      ?.focus({ preventScroll: true });
  };
  // After the password, Check account with the keyboard closed (05 §4.2); on the phone and
  // desktop, Enter there also checks, as a web form does, once the three are filled.
  const afterPassword = (): void => {
    engine.focus(submitId);
    if (!tv && missingFields(model.state.get().fields).length === 0) model.submit();
  };

  // A paste filled the form: the first field still empty takes the focus, with its keyboard
  // (US-03 AC2); with all three, Check account, so the fields are read before it is pressed (AC1).
  useEffect(() => {
    if (pasteNote === placed.current) return;
    placed.current = pasteNote;
    // Read after Try again, and not recognised: back to the text, to fix it (AC4).
    if (pasteNote?.s === 'unknown' && atAgain) engine.focus(scoped('paste'));
    if (pasteNote?.s !== 'filled' || (pasteNote.late && !atPaste)) return;
    const [first] = pasteNote.missing;
    if (first === undefined) engine.focus(submitId);
    else editField(first);
  }, [pasteNote, engine, scoped]);
  // Back from the check card (US-04; 05 §5.4): the form as it was typed, the focus on Check
  // account, or on the field Edit details names (the username after a refused login).
  const back = status.s === 'editing' ? status.at : undefined;
  useEffect(() => {
    if (back !== undefined) engine.focus(back === 'submit' ? submitId : scoped(back));
  }, [back, engine, scoped, submitId]);
  // Values refused while Check account had the focus (the account split, US-02 AC4): the focus
  // goes to the first one, whose message is under it (05 §4.14.1). A field left with a refused
  // value keeps the focus where the user took it.
  useEffect(() => {
    const first = (['server', 'username', 'password'] as const).find(
      (field) => errors[field] !== undefined,
    );
    if (first !== undefined && engine.focused.get()?.id === submitId) {
      engine.focus(scoped(first));
    }
  }, [errors, engine, scoped, submitId]);

  const errorOf = (field: LoginField): string | undefined => {
    const code = errors[field];
    return code === undefined ? undefined : t(FIELD_WORDS[field][code]);
  };
  const lit = (field: LoginField): boolean => highlight.includes(field);
  /** A link pasted into the server field fills the three (05 §4.2), in every mode. */
  const onServerInput = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const how = pasteHow(event, serverBefore.current, target.value);
    serverBefore.current = target.value;
    if (how !== null) model.pasteServer(target.value);
  };
  const why = missing.length === 0 ? undefined : t('onboarding.form.missing', missing);
  useTableSlot(
    touch
      ? {
          overKeyboard: true,
          main: {
            id: 'submit',
            icon: 'check',
            label: t(checking ? 'onboarding.form.checking' : 'onboarding.form.submit'),
            disabled: checking || why !== undefined,
            onPress: () => model.submit(),
          },
        }
      : null,
  );
  // Leaving the paste box for a button reads what was typed in it: its note waits for the click.
  const note = useStill(pasteNote);
  const from = noteFrom(note);
  const noteText = note !== null && (
    <PasteNoteText note={note} onAgain={() => model.pasteAgain()} />
  );
  return (
    <div ref={root}>
      <FocusZone
        id="form"
        layout="column"
        order={1}
        defaultChild={entry}
        reveal={pageReveal}
        class={styles.fields}
      >
        {!tv && (
          <div class={styles.pasteGroup}>
            <PasteBox
              id="paste"
              label={t('onboarding.form.paste')}
              placeholder={t('onboarding.form.paste.placeholder')}
              value={paste}
              onPaste={(text, how) => model.paste(text, how)}
              onType={(text) => model.typePaste(text)}
              onLeave={() => model.leavePaste()}
            />
            {from === 'box' && noteText}
            <p class={styles.or}>{t('onboarding.form.or')}</p>
          </div>
        )}
        <Slot lit={lit('server')} onInput={onServerInput}>
          <TextField
            id="server"
            focus={{ order: SERVER_ORDER }}
            type="url"
            label={t('onboarding.form.server')}
            placeholder={EXAMPLE_SERVER}
            value={fields.server}
            onInput={(value) => model.input('server', value)}
            onLeave={() => model.leaveServer()}
            onCommit={() => editField('username')}
            {...withText('hint', hintText(t, hint))}
            {...withText('error', errorOf('server'))}
          />
        </Slot>
        {from === 'server' && noteText}
        <Slot lit={lit('username')}>
          <TextField
            id="username"
            label={t('onboarding.form.username')}
            value={fields.username}
            verbatim
            autoComplete="username"
            onInput={(value) => model.input('username', value)}
            onCommit={() => editField('password')}
            {...withText('error', errorOf('username'))}
          />
        </Slot>
        {/* The field and its Show button side by side: Down from Username lands on the field,
            Right goes to Show (05 §5.4). Show registers first (Preact runs a child's layout
            effects before its parent's), so the field's order puts it first in the row. */}
        <Slot lit={lit('password')}>
          <FocusZone id="password-row" layout="row" defaultChild="password">
            <PasswordField
              id="password"
              focus={{ order: -1 }}
              label={t('onboarding.form.password')}
              value={fields.password}
              onInput={(value) => model.input('password', value)}
              onCommit={afterPassword}
              {...withText('error', errorOf('password'))}
            />
          </FocusZone>
        </Slot>
        {touch ? (
          why !== undefined && <p class={UTILITY_CLASSES.secondary}>{why}</p>
        ) : (
          <div>
            <Button
              id="submit"
              variant="primary"
              label={t('onboarding.form.submit')}
              class={styles.submit}
              disabled={why !== undefined}
              {...withText('reason', why)}
              loading={checking}
              onPress={() => model.submit()}
            />
          </div>
        )}
        {checking && <Notice live text={t('onboarding.form.checking')} />}
      </FocusZone>
      <p class={styles.keeping}>{t(KEEPING_WORDS[keeping])}</p>
    </div>
  );
}

/** The server's hint (05 §4.2): what the clean-up changed, what it filled in, and https. */
function hintText(t: Translator['t'], hint: ServerHint | null): string | undefined {
  if (hint === null) return undefined;
  const parts: string[] = [];
  // Credentials that filled the fields are said once, as filled in (US-02 AC2).
  const changes =
    hint.filled.length > 0
      ? hint.changes.filter((change) => change !== 'credentials-removed')
      : hint.changes;
  if (changes.length > 0) parts.push(t('onboarding.form.server.cleaned', changes));
  if (hint.filled.length > 0) parts.push(t('onboarding.form.server.filled', hint.filled));
  if (hint.https) parts.push(t('onboarding.form.server.https'));
  return parts.length === 0 ? undefined : parts.join(' ');
}

/** `{ [name]: text }`, or nothing when there is no text (exactOptionalPropertyTypes). */
function withText<K extends string>(
  name: K,
  text: string | undefined,
): Partial<Readonly<Record<K, string>>> {
  return text === undefined ? {} : ({ [name]: text } as Readonly<Record<K, string>>);
}

/** How far the form goes up for `at`: to the page's end when no control is under it, else not. */
function endLift(from: HTMLElement, moved: HTMLElement, at: HTMLElement): number {
  const { bottom } = at.getBoundingClientRect();
  const controls = moved.querySelectorAll('button, input');
  for (let i = 0; i < controls.length; i += 1) {
    const top = controls[i]?.getBoundingClientRect().top;
    if (top !== undefined && top >= bottom) return 0;
  }
  // The page's own room at its end is the TV's safe area; the outer box never moves.
  const page = from.parentElement;
  const margin = page === null ? 0 : Number.parseFloat(getComputedStyle(page).paddingBottom) || 0;
  const { innerHeight } = window;
  return Math.max(0, Math.ceil(from.getBoundingClientRect().bottom + margin - innerHeight));
}

/**
 * TV: while a field is edited, the form shifts up so the field sits in the top third of the screen,
 * above the system keyboard (05 §4.2). One layout read when editing starts, none on a key press;
 * the outer box never moves, so the field's place is read without the shift. UNVERIFIED (G0-1,
 * G0-2): how much of the screen each TV's keyboard covers.
 *
 * The form never moves under a press (CHORE-FORM-16; `pointerPress`): it takes its new place after
 * the click, read once the lines that waited for it too are on the page (CHORE-FORM-17).
 *
 * The last button (Check account; the card's) brings up the page's end with it: under the frame's
 * edge (UI-13b) a refused value's line is enough to push the last words out of the screen.
 */
function useTvLift(tv: boolean) {
  const [lift, setLift] = useState(0);
  /** The box of the field being edited. */
  const [edited, setEdited] = useState<HTMLElement | null>(null);
  /** The button that has the focus. */
  const [pressed, setPressed] = useState<HTMLElement | null>(null);
  const pressing = useStore(pointerPress);
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (pressing) return;
    const [from, moved] = [outer.current, inner.current];
    if (edited === null && pressed !== null && from !== null && moved !== null) {
      setLift(endLift(from, moved, pressed));
      return;
    }
    const view = edited?.ownerDocument.defaultView ?? null;
    if (edited === null || view === null || from === null || moved === null) {
      setLift(0);
      return;
    }
    // Where the field's bottom would be without the shift: the inner box's own offset.
    const bottom =
      from.getBoundingClientRect().top +
      edited.getBoundingClientRect().bottom -
      moved.getBoundingClientRect().top;
    // Under a table as low as the check card's, the top third is the wall: then the field's label
    // stands right under the edge, still in the upper half.
    const block = edited.parentElement?.parentElement;
    const tall = edited.getBoundingClientRect().bottom - (block?.getBoundingClientRect().top ?? 0);
    const edge = from.closest('main')?.getBoundingClientRect().top ?? 0;
    setLift(Math.max(0, Math.ceil(bottom - Math.max(view.innerHeight / 3, edge + tall + 16))));
  }, [edited, pressed, pressing]);
  return {
    outer,
    inner,
    lift: tv ? lift : 0,
    onFocusIn: (event: FocusEvent): void => {
      const target = event.target;
      setEdited(tv && target instanceof HTMLInputElement ? target.parentElement : null);
      setPressed(tv && target instanceof HTMLButtonElement ? target : null);
    },
    onFocusOut: (event: FocusEvent): void => {
      const next = event.relatedTarget;
      if (!(next instanceof Node) || outer.current?.contains(next) !== true) {
        setEdited(null);
        setPressed(null);
      }
    },
  };
}

interface PlaceProps {
  readonly model: AccountFormModel;
  readonly keeping: AccountKeeping;
}

/** The page's title (05 §4.2): adding, or replacing “‹nickname›” (US-08), the name isolated. */
function titleOf(mode: FormMode, t: Translator['t']): string {
  if (mode.s === 'add') return t('onboarding.form.title');
  if (mode.s === 'replace') return t('onboarding.replace.title', isolate(mode.target.nickname));
  return t('onboarding.replace.title.plain');
}

/** No companion: the add form has no Receive from my phone. */
const NO_RECEIVE = writable(false);

/**
 * **Receive from my phone** (US-05a; 05 §4.2): the add form's way to skip the typing, above the fields,
 * while the companion offers the handoff; on a TV, and in the Android app (AND-03e). Between ‹ Back and the
 * fields in the focus order.
 */
function ReceiveLine({ entry }: { readonly entry: ReceiveEntry | undefined }) {
  const say = placeWords(useUiMode(), useTranslator());
  const { navigation } = useApp();
  const shown = useStore(entry?.available ?? NO_RECEIVE);
  if (entry === undefined || !shown) return null;
  return (
    <FocusZone id="receive-line" layout="row" order={0.5} class={styles.receive}>
      <Button id="receive" label={say('open')} onPress={() => navigation.navigate(entry.path)} />
    </FocusZone>
  );
}

/** Under the title: how to type (adding, replacing), or why there is no form (US-08). */
function PageBody({
  model,
  keeping,
  mode,
  receive,
}: PlaceProps & { readonly mode: FormMode; readonly receive: ReceiveEntry | undefined }) {
  const { t } = useTranslator();
  const ui = useUiMode();
  const tv = ui === 'tv';
  const { status } = useStore(model.state);
  if (mode.s === 'loading') return <LoadingLine text={t('onboarding.replace.loading')} />;
  if (mode.s === 'missing') {
    return (
      <EmptyState
        text={t('onboarding.replace.missing')}
        secondary={t('onboarding.replace.missing.secondary')}
        action={{ id: 'leave', label: t('onboarding.form.back'), onPress: () => model.back() }}
      />
    );
  }
  const lead =
    mode.s === 'replace'
      ? t(tv ? 'onboarding.replace.lead.tv' : 'onboarding.replace.lead')
      : t(tv ? 'onboarding.form.lead.tv' : 'onboarding.form.lead');
  return (
    <>
      {ui === 'touch' && status.s === 'failed' ? (
        <CheckProblem model={model} status={status} />
      ) : (
        <p class={styles.lead}>{lead}</p>
      )}
      {receives(ui) && mode.s === 'add' && <ReceiveLine entry={receive} />}
      <FormBody model={model} keeping={keeping} />
    </>
  );
}

/**
 * The form on its own page (`/accounts/new`, `/accounts/:id/replace`): the title, how to type, the
 * form; or its check card (US-04), whose nickname the lift keeps above the TV keyboard too. On touch
 * the check's message stands over the form instead of taking its place.
 */
function FormPage({
  model,
  keeping,
  receive,
}: PlaceProps & { readonly receive?: ReceiveEntry | undefined }) {
  const { t } = useTranslator();
  const ui = useUiMode();
  const { outer, inner, lift, onFocusIn, onFocusOut } = useTvLift(ui === 'tv');
  const { status } = useStore(model.state);
  const onCard = useStore(model.card);
  const card = ui === 'touch' ? status.s === 'checked' : onCard;
  const mode = useStore(model.mode);
  const { engine, scoped } = useFocusEngine();
  // US-08: the replaced account read, its form shows; the focus enters it (05 §5.4: Username).
  const ready = mode.s === 'replace';
  useEffect(() => {
    if (ready) engine.focus(scoped('form'));
  }, [ready, engine, scoped]);
  return (
    <section class={cx(styles.page, ui !== 'tv' && styles.pageNarrow, card && styles.cardPage)}>
      <div ref={outer}>
        <div
          ref={inner}
          class={styles.lift}
          style={lift === 0 ? undefined : { transform: `translateY(${String(-lift)}px)` }}
          onFocusIn={onFocusIn}
          onFocusOut={onFocusOut}
        >
          {/* A save that runs from the check's message holds Back, as it does on the card. */}
          <FocusZone id="page" layout="column" defaultChild="form" onBack={() => saving(status)}>
            {card ? (
              <CheckCard model={model} keeping={t(KEEPING_WORDS[keeping])} />
            ) : (
              <>
                <PageTop
                  mode={ui}
                  title={titleOf(mode, t)}
                  onBack={() => {
                    if (!saving(status)) model.back();
                  }}
                  inside
                />
                <PageBody model={model} keeping={keeping} mode={mode} receive={receive} />
              </>
            )}
          </FocusZone>
        </div>
      </div>
    </section>
  );
}

/** The model of one form: the session's, with what the feature keeps (index.ts). */
function formModel(
  deps: AccountFormDeps,
  kept: WritableStore<KeptFields>,
): ScreenModule<AccountFormModel>['createModel'] {
  return (ctx) => createAccountFormModel(ctx, deps.session, kept, undefined, deps.send);
}

/**
 * The form's own page (`/accounts/new`): Welcome's Add an account opens it; with the
 * companion, it offers Receive from my phone above the fields (`receives`).
 */
export function accountFormPage(
  deps: AccountFormDeps,
  kept: WritableStore<KeptFields>,
): ScreenModule {
  const { keeping } = deps.session;
  return defineScreen({
    createModel: formModel(deps, kept),
    View: ({ model }: ScreenProps<AccountFormModel>) => (
      <FormPage model={model} keeping={keeping} receive={deps.receive} />
    ),
  });
}

/**
 * Replace in place (US-08; `/accounts/:id/replace`): the form's page for one saved account, what
 * was typed for it kept apart (`keptFor`, by the route's ID). An ID that isn't one says the account
 * isn't saved.
 */
export function accountReplacePage(
  deps: AccountFormDeps,
  keptFor: (id: string) => WritableStore<KeptFields>,
): ScreenModule {
  const { keeping } = deps.session;
  return defineScreen({
    createModel: (ctx, params) => {
      const raw = params['id'] ?? '';
      return createAccountFormModel(ctx, deps.session, keptFor(raw), parseAccountId(raw));
    },
    View: ({ model }: ScreenProps<AccountFormModel>) => (
      <FormPage model={model} keeping={keeping} />
    ),
  });
}
