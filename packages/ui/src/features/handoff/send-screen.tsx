// Send to TV (S05, `#/send?code=`; US-05b; 05 §4.3.2, §4.14–§4.15, §5.4, §5.8; ADR-0012 §7, §11):
// a lazy screen on the plain stage, opened from Accounts (its top action, or
// an account's menu with that account ticked) and from the TV's QR code.
// - One column, top to bottom (05 §4.3.2): the title; "Code shown on the other device" and its field of six
//   digits; "Accounts to send" with **All** first (two or more) and a tick per saved account
//   in Accounts' order, an account that is out saying why; **Send a new account instead ›**; the
//   main button, which counts and says what is missing; the foot line. On touch the main button is in
//   the slot, under the thumb. The phone takes the whole width; the tablet, the desktop and TV a column
//   (480 px; wider on TV).
// - A new account (`mode: new`, and the QR page with nothing saved): the account form's paste box
//   (not on TV) and three fields, "Save it on this phone too", **Check and send**.
// - After the send: "Sent. Look at the other device." and **Done**. A send that didn't go says what is sure
//   (05 §4.3.2): the code's own message under the boxes, Try again after a refusal, the words for no
//   answer, the error table's words for a new account's check.
// - Keys (05 §4.3.2 "Focus and order"): ‹ Back · code · All · each account · Send a new account
//   instead · Send; one column zone, so Up and Down walk it and Tab follows the same order; Space
//   ticks, Enter in the code moves to the list. Mouse and touch: a click or a tap anywhere on a row
//   ticks it (56 px rows).
// - Without the companion (05 §4.3, ADR-0012 §11) the screen says that sending needs the home
//   server, with OK; while its answer isn't in, a quiet line.
// - Never a password or a whole server address: the rows show the nickname as every screen shows it
//   and the host partly hidden (US-10).
import type { ErrorAction } from '@salon/core/app';
import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { StatusBadge } from '../../components/badges.tsx';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';
import { EmptyState, Notice } from '../../components/feedback.tsx';
import { PasswordField, TextField } from '../../components/field.tsx';
import { useStill } from '../../components/pointer-press.ts';
import { LoadingLine } from '../../components/spinner.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import type { MessageKey, Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { TABLE_SCOPE } from '../../shell/header/header-model.ts';
import { pageReveal } from '../../shell/page-reveal.ts';
import { defineScreen } from '../../shell/screen.ts';
import { useTableSlot } from '../../shell/stage/use-stage.ts';
import { useTouchLayout } from '../../shell/touch-layout.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { rowWords } from '../accounts/row-words.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { PasteBox, PasteWaitNote, stillAtPaste } from '../onboarding/paste-box.tsx';
import type { LoginField } from '../onboarding/types.ts';
import { PageTop } from '../tracks/page-top.tsx';
import { CodeField } from './code-field.tsx';
import {
  CODE_LENGTH,
  createSendModel,
  type FocusAsk,
  type SendBlock,
  type SendModel,
  type SendRow,
  type ShownProblem,
} from './send-model.ts';
import styles from './send.module.css';
import type { SendToTvDeps } from './send-types.ts';

const CODE_ID = 'code';
const LIST_ID = 'list';
const ALL_ID = 'all';
const FORM_ID = 'form';
const PASTE_ID = 'paste';
const OTHER_ID = 'other';
const PROBLEM_ID = 'problem';
const RETRY_ID = 'retry';
const SEND_ID = 'send';
const SAVE_ID = 'save';
const DONE_ID = 'done';
const PASSWORD_ROW = 'password-row';

/** The server field's placeholder, the same in every language (US-01 AC3). */
const EXAMPLE_SERVER = 'http://provider.example:8080';

/** A refused field's words: the account form's (05 §4.14.1). */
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
} as const satisfies Record<LoginField, Record<string, MessageKey>>;

/** The focus ID of a field's box (Password's line holds Show). */
const fieldId = (field: LoginField): string => field;

const rowId = (row: SendRow): string => `account.${row.account.id}`;

/** Why the main button waits, in words (05 §4.3.2 "… disabled"). */
function blockWords(block: SendBlock, t: Translator['t']): string {
  switch (block.s) {
    case 'code':
      return t('handoff.send.block.code');
    case 'tick':
      return t('handoff.send.block.tick');
    case 'fields':
      return t('onboarding.form.missing', block.missing);
    case 'too-many':
      return t('handoff.send.block.many');
    case 'wait':
      return t('handoff.send.block.wait');
  }
}

interface TickProps {
  readonly id: string;
  readonly ticked: boolean;
  /** Can't be ticked: it says why on its second line (05 §4.3.2). */
  readonly disabled?: boolean;
  readonly onToggle: (on: boolean) => void;
  readonly children: ComponentChildren;
  /** At the row's end: the status chip and the countdown. */
  readonly end?: ComponentChildren;
  readonly class?: string | undefined;
}

/**
 * A row with a tick box, `role="checkbox"` (05 §7.3: its name and its state): the whole row is the
 * control, at least 56 px tall. One that can't be ticked stays focusable and readable, as a
 * disabled kit control does (05 §2.8).
 */
function TickRow(props: TickProps) {
  const { ticked, disabled = false } = props;
  const ref = useControl(props.id, undefined);
  return (
    <button
      ref={ref}
      type="button"
      role="checkbox"
      class={cx(
        styles.tick,
        FOCUS_RING_CLASSES.ring,
        FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
        props.class,
      )}
      aria-checked={ticked ? 'true' : 'false'}
      aria-disabled={disabled ? 'true' : undefined}
      onClick={() => {
        if (!disabled) props.onToggle(!ticked);
      }}
    >
      <span class={cx(styles.box, disabled && styles.boxOff)}>
        <Icon name={ticked ? 'tick-box-on' : 'tick-box-off'} size="feature" />
      </span>
      <span class={styles.words}>{props.children}</span>
      {props.end !== undefined && <span class={styles.end}>{props.end}</span>}
    </button>
  );
}

/** A saved account's row: nickname, host (or why it can't be sent), status and countdown. */
function AccountTick(props: {
  readonly row: SendRow;
  readonly phone: boolean;
  readonly onToggle: (on: boolean) => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { row, phone } = props;
  const { account, out } = row;
  const words = rowWords(account, null, translator);
  // The phone shows the chip only when the account isn't Active (05 §4.3.2); an account that is
  // out shows its chip and no countdown.
  const chip = out !== null || !phone || account.status.state !== 'active';
  const expiry = out === null ? words.expiry : undefined;
  // A date ("Expires Fri 8 Jan, 01:00") is too long beside the nickname on the phone: its own line
  // under the host there, as Accounts' phone rows (05 §4.4). A countdown chip stays at the end.
  const dateLine = phone && typeof expiry === 'string';
  const atEnd = dateLine ? undefined : expiry;
  return (
    <TickRow
      id={rowId(row)}
      ticked={row.ticked}
      disabled={out !== null}
      onToggle={props.onToggle}
      end={
        <>
          {chip && <StatusBadge {...words.status} />}
          {atEnd !== undefined &&
            (typeof atEnd === 'string' ? (
              <span
                class={cx(styles.expiry, UTILITY_CLASSES.secondary, UTILITY_CLASSES.tabularNums)}
              >
                {atEnd}
              </span>
            ) : (
              <StatusBadge {...atEnd} />
            ))}
        </>
      }
    >
      <ProviderText
        text={account.nickname}
        as="span"
        class={cx(styles.nickname, UTILITY_CLASSES.truncate)}
      />
      {out === null ? (
        <span
          class={cx(styles.second, UTILITY_CLASSES.secondary, UTILITY_CLASSES.truncate)}
          dir="ltr"
        >
          {account.maskedHost}
        </span>
      ) : (
        <span class={cx(styles.second, UTILITY_CLASSES.secondary)}>
          {t('handoff.send.out', out)}
        </span>
      )}
      {dateLine && (
        <span class={cx(styles.second, UTILITY_CLASSES.secondary, UTILITY_CLASSES.tabularNums)}>
          {expiry}
        </span>
      )}
    </TickRow>
  );
}

/** "Accounts to send": All, a line, then each saved account (05 §4.3.2). */
function SavedList({ model, phone }: { readonly model: SendModel; readonly phone: boolean }) {
  const { t } = useTranslator();
  const rows = useStore(model.rows);
  const all = useStore(model.all);
  const titleId = `${useFocusEngine().scoped(LIST_ID)}-title`;
  const first = all.shown ? ALL_ID : rows[0] === undefined ? undefined : rowId(rows[0]);
  return (
    <section class={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} class={styles.heading}>
        {t('handoff.send.list')}
      </h2>
      <FocusZone
        id={LIST_ID}
        layout="column"
        class={styles.card}
        {...(first === undefined ? {} : { defaultChild: first })}
      >
        {all.shown && (
          <TickRow
            id={ALL_ID}
            ticked={all.ticked}
            disabled={!all.enabled}
            onToggle={(on) => model.tickAll(on)}
          >
            <span class={styles.nickname}>{t('handoff.send.all')}</span>
          </TickRow>
        )}
        {rows.map((row) => (
          <AccountTick
            key={row.account.id}
            row={row}
            phone={phone}
            onToggle={(on) => model.tick(row.account.id, on)}
          />
        ))}
      </FocusZone>
    </section>
  );
}

/** The new account (05 §4.3.2 "the QR page" frame): the paste box, the fields, Save it here too. */
function NewAccountForm({ model, phone }: { readonly model: SendModel; readonly phone: boolean }) {
  const { t } = useTranslator();
  const tv = useUiMode() === 'tv';
  const { engine, scoped } = useFocusEngine();
  const typed = useStore(model.newAccount);
  const { fields, errors, hint } = typed;
  // What leaving the paste box for a button says waits for the click (05 §4.2).
  const note = useStill(typed.note);
  const titleId = `${scoped(FORM_ID)}-title`;
  const words = (field: LoginField): { error?: string } => {
    const code = errors[field];
    return code === undefined ? {} : { error: t(FIELD_WORDS[field][code]) };
  };
  const serverHint =
    hint === null
      ? undefined
      : [
          hint.changes.length > 0 ? t('onboarding.form.server.cleaned', hint.changes) : '',
          hint.https ? t('onboarding.form.server.https') : '',
        ]
          .filter((line) => line !== '')
          .join(' ');
  const next = (to: string) => () => engine.focus(scoped(to));
  return (
    <section class={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} class={styles.heading}>
        {t('handoff.send.new')}
      </h2>
      <FocusZone id={FORM_ID} layout="column">
        {!tv && (
          <div class={styles.field}>
            <PasteBox
              id={PASTE_ID}
              label={t('onboarding.form.paste')}
              placeholder={t('onboarding.form.paste.placeholder')}
              value={typed.paste}
              onPaste={(text) => model.paste(text)}
              onType={(text) => model.typePaste(text)}
              onLeave={() => model.leavePaste()}
            />
            {note !== null && (
              <div class={styles.note}>
                {note.s === 'reading' || note.s === 'unread' ? (
                  <PasteWaitNote wait={note} onAgain={() => model.pasteAgain()} />
                ) : (
                  <Notice
                    live
                    text={
                      note.s === 'filled'
                        ? t('onboarding.form.paste.filled', note.filled, note.missing)
                        : t('onboarding.form.paste.unknown')
                    }
                  />
                )}
              </div>
            )}
            <p class={styles.or}>{t('onboarding.form.or')}</p>
          </div>
        )}
        <div class={styles.field}>
          <TextField
            id={fieldId('server')}
            label={t('onboarding.form.server')}
            type="url"
            value={fields.server}
            placeholder={EXAMPLE_SERVER}
            autoComplete="off"
            onInput={(value) => model.input('server', value)}
            onLeave={() => model.leaveServer()}
            onCommit={next(fieldId('username'))}
            {...words('server')}
            {...(serverHint === undefined || errors.server !== undefined
              ? {}
              : { hint: serverHint })}
          />
        </div>
        <div class={styles.field}>
          <TextField
            id={fieldId('username')}
            label={t('onboarding.form.username')}
            value={fields.username}
            autoComplete="off"
            verbatim
            onInput={(value) => model.input('username', value)}
            onCommit={next(fieldId('password'))}
            {...words('username')}
          />
        </div>
        <FocusZone id={PASSWORD_ROW} layout="row" class={styles.field}>
          <PasswordField
            id={fieldId('password')}
            label={t('onboarding.form.password')}
            value={fields.password}
            autoComplete="off"
            onInput={(value) => model.input('password', value)}
            onCommit={next(SAVE_ID)}
            {...words('password')}
          />
        </FocusZone>
        <TickRow
          id={SAVE_ID}
          ticked={typed.save}
          onToggle={(on) => model.setSave(on)}
          class={styles.saveTick}
        >
          <span class={styles.saveWords}>
            {t(phone ? 'handoff.send.save.phone' : 'handoff.send.save.device')}
          </span>
        </TickRow>
      </FocusZone>
    </section>
  );
}

/** What the last press got (05 §4.3.2), above the main button; the code's own is under the boxes. */
function Problem({
  model,
  problem,
}: {
  readonly model: SendModel;
  readonly problem: ShownProblem;
}) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  switch (problem.s) {
    case 'code':
      return null;
    case 'check': {
      const expiresAt = problem.status?.expiresAt;
      // A refused login goes back to the username; anything else to the address (US-51a).
      const to: LoginField = problem.error.code === 'AUTH_REFUSED' ? 'username' : 'server';
      const on: Partial<Record<ErrorAction, () => void>> = {
        retry: () => void model.send(),
        'edit-details': () => engine.focus(scoped(fieldId(to))),
        'edit-address': () => engine.focus(scoped(fieldId('server'))),
      };
      return (
        <div class={styles.panel}>
          <AppErrorPanel
            id={PROBLEM_ID}
            prefix={`${PROBLEM_ID}.`}
            error={problem.error}
            context={typeof expiresAt === 'number' ? { expiresAt } : {}}
            on={on}
          />
        </div>
      );
    }
    case 'refused':
      return (
        <div class={styles.problem} role="alert">
          <p class={styles.problemLine}>
            <Icon name="alert" />
            <span class={styles.problemText}>{t('handoff.send.refused')}</span>
          </p>
          <FocusZone id={PROBLEM_ID} layout="row" class={styles.problemActions}>
            <Button
              id={RETRY_ID}
              label={t('handoff.send.retry')}
              onPress={() => void model.send()}
            />
          </FocusZone>
        </div>
      );
    default: {
      let text: string;
      if (problem.s === 'unsure') text = t('handoff.send.unsure');
      else if (problem.s === 'accounts') text = t('handoff.send.unreadable', problem.count);
      else text = t('handoff.send.many');
      return (
        <div class={cx(styles.problem, problem.s === 'unsure' && styles.unsure)} role="alert">
          <p class={styles.problemLine}>
            <Icon name={problem.s === 'unsure' ? 'warning' : 'alert'} />
            <span class={styles.problemText}>{text}</span>
          </p>
        </div>
      );
    }
  }
}

/** Follows the model's focus requests: the code after it was cleared, Try again, a field… */
function useFocusAsks(model: SendModel): void {
  const ask = useStore(model.focus);
  const { engine, scoped } = useFocusEngine();
  const atPaste = stillAtPaste(engine, scoped);
  const touch = useUiMode() === 'touch';
  useEffect(() => {
    if (ask === null || (ask.late && !atPaste)) return;
    const where = (to: FocusAsk): string => {
      switch (to.at) {
        case 'code':
          return CODE_ID;
        case 'problem':
          return PROBLEM_ID;
        case 'list':
          return model.mode.get() === 'saved' ? LIST_ID : FORM_ID;
        case 'mode':
          return model.mode.get() === 'saved' ? LIST_ID : FORM_ID;
        case 'send':
          return SEND_ID;
        case 'done':
          return DONE_ID;
        case 'paste':
          return PASTE_ID;
        case 'field':
          return fieldId(to.field);
      }
    };
    const id = where(ask.ask);
    engine.focus(touch && (id === SEND_ID || id === DONE_ID) ? `${TABLE_SCOPE}/${id}` : scoped(id));
    // Once per request: `n` changes with each.
  }, [ask?.n]);
}

/** The form: the code, the accounts or the new one, the other way, the button, the foot. */
function SendForm({ model }: { readonly model: SendModel }) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const phone = useTouchLayout(mode) === 'phone';
  const { engine, scoped } = useFocusEngine();
  const code = useStore(model.code);
  const sendMode = useStore(model.mode);
  const count = useStore(model.count);
  const hasSaved = useStore(model.hasSaved);
  const phase = useStore(model.phase);
  // Text read as the paste box is left takes the last problem away: after the click too (05 §4.2).
  const problem = useStill(useStore(model.problem));
  const block = useStore(model.block);
  const sending = phase.s === 'sending';
  let label: string;
  if (sending) label = t('handoff.send.sending');
  else if (sendMode === 'new') label = t('handoff.send.submit.new');
  else label = count === 0 ? t('handoff.send.submit.none') : t('handoff.send.submit', count);
  const why = block === null || sending ? undefined : blockWords(block, t);
  const touch = mode === 'touch';
  useTableSlot(
    touch
      ? {
          overKeyboard: true,
          main: {
            id: SEND_ID,
            icon: 'live-tv',
            label,
            disabled: sending || block !== null,
            onPress: () => void model.send(),
          },
        }
      : null,
  );
  const other = sendMode === 'saved' ? 'new' : 'saved';
  return (
    <>
      <div class={styles.section}>
        <CodeField
          id={CODE_ID}
          label={t('handoff.send.code')}
          hint={t('handoff.send.code.hint')}
          value={code}
          onInput={(digits) => model.setCode(digits)}
          onComplete={() => {
            // TV: the list is next; a touch screen only closes its keyboard (05 §4.3.2).
            if (mode === 'tv') engine.focus(scoped(sendMode === 'saved' ? LIST_ID : FORM_ID));
          }}
          onCommit={() => engine.focus(scoped(sendMode === 'saved' ? LIST_ID : FORM_ID))}
          {...(problem?.s === 'code' ? { error: t('handoff.send.code.wrong') } : {})}
        />
      </div>
      {sendMode === 'saved' ? (
        <SavedList model={model} phone={phone} />
      ) : (
        <NewAccountForm model={model} phone={phone} />
      )}
      {(sendMode === 'saved' || hasSaved) && (
        <div class={styles.otherSlot}>
          <Button
            id={OTHER_ID}
            label={t(other === 'new' ? 'handoff.send.other.new' : 'handoff.send.other.saved')}
            icon="chevron-end"
            variant="ghost"
            onPress={() => model.setMode(other)}
          />
        </div>
      )}
      {problem !== null && <Problem model={model} problem={problem} />}
      {touch ? (
        why !== undefined && <p class={styles.why}>{why}</p>
      ) : (
        <div class={styles.submit}>
          <Button
            id={SEND_ID}
            icon="live-tv"
            label={label}
            variant="primary"
            loading={sending}
            disabled={block !== null}
            {...(why === undefined ? {} : { reason: why })}
            class={styles.submitButton}
            onPress={() => void model.send()}
          />
        </div>
      )}
      {model.qrPage && (
        <div class={styles.qr}>
          <Notice text={t('handoff.send.qr')} />
        </div>
      )}
      <p class={styles.foot}>{t('handoff.send.foot')}</p>
    </>
  );
}

/** "Sent. Look at the other device." with Done (05 §4.3.2 "Phone · Sent"). */
function Sent({
  model,
  count,
  unsaved,
}: {
  readonly model: SendModel;
  readonly count: number;
  readonly unsaved: boolean;
}) {
  const { t } = useTranslator();
  const touch = useUiMode() === 'touch';
  const done = { id: DONE_ID, label: t('handoff.send.done'), onPress: () => model.done() };
  useTableSlot(touch ? { main: { ...done, icon: 'check' } } : null);
  return (
    <FocusZone id="sent" layout="column" defaultChild={DONE_ID} class={styles.sent}>
      <span class={styles.sentIcon}>
        <Icon name="check" size="feature" />
      </span>
      <p class={styles.sentTitle} role="status">
        {t('handoff.send.sent')}
      </p>
      <p class={styles.sentText}>{t('handoff.send.sent.count', count)}</p>
      {unsaved && (
        <div class={styles.qr}>
          <Notice text={t('handoff.send.sent.unsaved')} />
        </div>
      )}
      {!touch && (
        <div class={styles.submit}>
          <Button {...done} variant="primary" class={styles.submitButton} />
        </div>
      )}
    </FocusZone>
  );
}

function SendView({ model }: ScreenProps<SendModel>) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const available = useStore(model.available);
  const phase = useStore(model.phase);
  const code = useStore(model.code);
  const sendMode = useStore(model.mode);
  useFocusAsks(model);
  const sent = phase.s === 'sent';
  let entry = 'back';
  if (available === 'no') entry = 'none';
  else if (available === 'yes') {
    if (sent) entry = 'sent';
    else if (code.length < CODE_LENGTH) entry = CODE_ID;
    else entry = sendMode === 'saved' ? LIST_ID : FORM_ID;
  }
  return (
    <div class={styles.page}>
      <FocusZone
        id="page"
        layout="column"
        defaultChild={entry}
        reveal={pageReveal}
        class={styles.column}
      >
        {/* Once sent, Back is Done: the accounts are on their way. */}
        <PageTop
          mode={mode}
          title={t('handoff.send.title')}
          onBack={() => (sent ? model.done() : model.back())}
          inside
        />
        {available === 'unknown' && (
          <div class={styles.section}>
            <LoadingLine text={t('handoff.send.asking')} />
          </div>
        )}
        {available === 'no' && (
          <FocusZone id="none" layout="row" class={styles.none}>
            <EmptyState
              text={t('handoff.send.none')}
              secondary={t('handoff.send.none.secondary')}
              action={{
                id: 'none.ok',
                label: t('handoff.send.none.ok'),
                onPress: () => model.leave(),
              }}
            />
          </FocusZone>
        )}
        {available === 'yes' &&
          (phase.s === 'sent' ? (
            <Sent model={model} count={phase.count} unsaved={phase.saveError !== null} />
          ) : (
            <SendForm model={model} />
          ))}
      </FocusZone>
    </div>
  );
}

/** The screen (a lazy chunk): `sendToTvFeature` registers it at `/send`. */
export function sendScreen(deps: SendToTvDeps): ScreenModule {
  return defineScreen({
    createModel: (ctx, params) => createSendModel(ctx, deps, params),
    View: SendView,
  });
}
