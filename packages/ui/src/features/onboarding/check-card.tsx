// The account check card (S03; US-04, 05 §4.2, §4.14.1, §5.4): the account form's second step, on the
// same screen, in place of the fields.
// - Success (AC1): the wall names the account and says its state and end (TV, laptop); on the table what
//   the provider said, as rows (the screens the account reports, a hint (OD-10); the server and user
//   partly hidden, 05 P8), the name pre-filled with the host and today's date, then **Save account**
//   (focused, 05 §5.4; in the slot on touch) and Edit details; **Save and send to TV** off the TV, with
//   the companion (US-05b). Formats without m3u8 (AC6): the warning, and the main key reads **Save
//   anyway** (05 §4.14.2).
// - Failure (AC2–AC5): the error table's words (US-51a) with Edit details, Try again (focused when
//   offered), Save anyway (unanswered, AC4) or Edit address; Details without credentials. A refused or
//   expired login, when a saved account is Active, also offers Switch account (US-07). On touch the
//   same message stands over the form, in place of its first line (`CheckProblem`).
// - Try again runs on the card: "Checking the account…", the focus on Edit details, which stops it.
// - Back (the key, ‹ Back) and Edit details return to the form, values kept (05 §5.4); while a
//   save runs, Back waits for it. A failed save shows its message under the keys.
// Replace in place (US-08; 05 §4.2 replace mode, §4.16, §5.4): the main key is **Replace
// “‹nickname›”** (focused) and there is no name field, since the saved account keeps its own (AC1). A
// line says what stays: the same server's favourites and progress (AC2), or the different-server
// warning (AC3), whose dialog asks again when Replace is pressed with **Save as a new account** focused
// and **Replace anyway**. In the add form, details already saved (same server and user) say so and
// offer that account's Replace instead of a second copy. When one saved for that server has lost its
// login (AND-03b), nobody can tell: a line says so, **Save as a new account** is the main key, with its
// name field, and that account's Replace stands beside it.
import { countdownOf, type ErrorAction } from '@salon/core/app';
import type { AccountStatus } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { useEffect, useRef, useState } from 'preact/hooks';
import { StatusBadge } from '../../components/badges.tsx';
import { Button } from '../../components/button.tsx';
import { Notice } from '../../components/feedback.tsx';
import { TextField } from '../../components/field.tsx';
import { Dialog } from '../../components/overlays.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { TABLE_SCOPE } from '../../shell/header/header-model.ts';
import { expiryChip, statusChip } from '../../shell/header/expiry.ts';
import { pageReveal } from '../../shell/page-reveal.ts';
import { useStage, useTableSlot, useWall } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { wallLine } from '../accounts/row-words.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { PageTop } from '../tracks/page-top.tsx';
import {
  saving,
  type AccountFormModel,
  type FormMode,
  type FormStatus,
} from './account-form-model.ts';
import styles from './check-card.module.css';
import { maskUser } from './mask.ts';
import type { Replacement } from './types.ts';

/** No account switcher (a test's shell): no Switch account. */
const NO_SWITCH = writable(false);

const MINUTE_MS = 60_000;

/** Live TV plays as HLS only in v0.1 (US-04 AC6): no warning when the provider lists no formats. */
export function allowsHls(status: AccountStatus): boolean {
  const formats = status.allowedFormats;
  return formats === undefined || formats.length === 0 || formats.includes('m3u8');
}

/** One line of the card's facts: a label and its value. */
interface Fact {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  /** A chip after the value: the expiry's countdown within 7 days (05 §2.3). */
  readonly chip?: ReturnType<typeof expiryChip>;
  /** An address or a code: left to right in every language (05 §7.7). */
  readonly ltr?: boolean;
}

/** The expiry date, with its year when it isn't this one: "Tue 8 Dec, 21:40" (05 §7.6). */
function expiryDate(at: number, now: number, { t, format }: Translator): string {
  const year = new Date(at).getFullYear() !== new Date(now).getFullYear();
  return t(
    'onboarding.card.expires.at',
    year ? format.dateWithYear(at) : format.date(at),
    format.time(at),
  );
}

/** What the card says about the account (US-04 AC1), in its order. */
function factsOf(
  status: AccountStatus,
  host: string,
  user: string,
  now: number,
  translator: Translator,
): readonly Fact[] {
  const { t, format } = translator;
  const facts: Fact[] = [];
  const countdown = countdownOf(status, now + (status.clockOffsetMs ?? 0));
  const at = status.expiresAt;
  if (countdown.band === 'never') {
    facts.push({
      id: 'expires',
      label: t('onboarding.card.expires'),
      value: t('onboarding.card.expires.never'),
    });
  } else if (typeof at === 'number') {
    // Once past, the status chip already says Expired.
    const chip = countdown.band === 'expired' ? null : expiryChip(countdown, translator);
    const date = expiryDate(at, now, translator);
    const left = format.duration((countdown.minutesLeft ?? 0) * MINUTE_MS);
    // Within 7 days the countdown is the header's chip (05 §2.3); later, words after the date.
    const value =
      chip !== null || countdown.band === 'expired'
        ? date
        : `${date} · ${t('onboarding.card.expires.in', left)}`;
    facts.push({
      id: 'expires',
      label: t('onboarding.card.expires'),
      value,
      ...(chip === null ? {} : { chip }),
    });
  }
  const screens = status.maxConnections;
  if (screens !== undefined && screens > 0) {
    facts.push({
      id: 'screens',
      label: t('onboarding.card.screens'),
      value: t('onboarding.card.screens.value', format.number(screens)),
    });
  }
  const formats = status.allowedFormats;
  if (formats !== undefined && formats.length > 0) {
    facts.push({
      id: 'formats',
      label: t('onboarding.card.formats'),
      value: formats.join(', '),
      ltr: true,
    });
  }
  facts.push({ id: 'server', label: t('onboarding.card.server'), value: host, ltr: true });
  facts.push({ id: 'user', label: t('onboarding.card.user'), value: user, ltr: true });
  return facts;
}

/** Renders again each minute, so the countdown stays true while the card is read. */
function useMinute(): number {
  const { clock } = useApp();
  const [now, setNow] = useState(() => clock.now());
  useEffect(() => {
    let stop = clock.after(MINUTE_MS, function tick() {
      setNow(clock.now());
      stop = clock.after(MINUTE_MS, tick);
    });
    return () => stop();
  }, [clock]);
  return now;
}

/** What the provider said, as rows (US-04 AC1). Off the wall, the chips say the state first. */
function Details(props: {
  readonly status: AccountStatus;
  readonly host: string;
  readonly user: string;
  readonly now: number;
  readonly walled: boolean;
}) {
  const { status, host, user, now, walled } = props;
  const translator = useTranslator();
  const { t } = translator;
  const countdown = countdownOf(status, now + (status.clockOffsetMs ?? 0));
  const facts = factsOf(status, host, user, now, translator);
  return (
    <>
      {!walled && (
        <p class={styles.chips}>
          <StatusBadge {...statusChip(status, countdown, translator)} />
          {status.isTrial === true && <Trial />}
        </p>
      )}
      <dl class={styles.facts} aria-label={t('onboarding.card.facts')}>
        {facts.map((fact) => (
          <div key={fact.id} class={styles.fact}>
            <dt class={styles.label}>{fact.label}</dt>
            <dd class={styles.value}>
              <span
                class={fact.ltr === true ? UTILITY_CLASSES.tabularNums : undefined}
                dir={fact.ltr === true ? 'ltr' : undefined}
              >
                {fact.value}
              </span>
              {fact.chip !== undefined && fact.chip !== null && (
                <span class={styles.chip}>
                  <StatusBadge {...fact.chip} />
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Trial() {
  const { t } = useTranslator();
  return <StatusBadge kind="neutral" icon="clock" text={t('onboarding.card.trial')} />;
}

/** Where the focus goes as the card's content changes (05 §5.4, §4.14.1). */
function focusTarget(status: FormStatus): string | null {
  switch (status.s) {
    case 'checking':
      return 'edit';
    case 'checked':
      return status.save.s === 'failed' ? 'save-error' : 'save';
    case 'failed':
      // The person is typing in a field under the message.
      if (status.edited === true) return null;
      // Save anyway runs from the message: the focus stays on it, or comes back from a failed save.
      if (status.save.s === 'failed') return 'save-error';
      return status.save.s === 'saving' ? 'save-anyway' : 'check-error';
    default:
      return null;
  }
}

const HOST_WARNING = 'host-warning';
const HOST_WARNING_NEW = `${HOST_WARNING}.new`;

/**
 * 05 §4.16 "Different server on replace" (US-08 AC3): **Save as a new account** focused, the
 * default; **Replace anyway**. Back closes it, the card unchanged.
 */
function HostWarning(props: {
  readonly from: string;
  readonly close: () => void;
  readonly model: AccountFormModel;
}) {
  const { t } = useTranslator();
  const { close, model } = props;
  return (
    <Dialog
      id={HOST_WARNING}
      titleId={`${HOST_WARNING}-title`}
      title={t('onboarding.host.title')}
      safe={HOST_WARNING_NEW}
      actions={[
        {
          id: HOST_WARNING_NEW,
          label: t('onboarding.host.new'),
          variant: 'primary',
          onPress: () => {
            close();
            model.save();
          },
        },
        {
          id: `${HOST_WARNING}.anyway`,
          label: t('onboarding.host.anyway'),
          onPress: () => {
            close();
            model.replace();
          },
        },
      ]}
    >
      <p>{t('onboarding.host.sentence', props.from)}</p>
    </Dialog>
  );
}

/**
 * What a Replace keeps (US-08), under the card where the nickname field would be: in the add form,
 * that the details are already saved; in a replace, that the same server keeps favourites and
 * progress (AC2), or the different-server warning (AC3).
 */
function ReplaceLine({ replace, mode }: { readonly replace: Replacement; mode: FormMode }) {
  const { t } = useTranslator();
  if (replace.from !== null) {
    return (
      <p class={styles.warning}>
        <Icon name="warning" />
        <span class={styles.warningText}>{t('onboarding.card.other', replace.from)}</span>
      </p>
    );
  }
  const name = isolate(replace.nickname);
  const known = replace.lost === true ? 'onboarding.card.lost' : 'onboarding.card.known';
  return (
    <div class={styles.below}>
      <Notice text={t(mode.s === 'replace' ? 'onboarding.card.same' : known, name)} />
    </div>
  );
}

interface CheckCardProps {
  readonly model: AccountFormModel;
  /** Where the account is kept (WSK-02), said under the buttons. */
  readonly keeping: string;
}

/** What runs, or what went wrong, under the keys that started it. */
function SaveSays({
  model,
  status,
  again,
}: {
  readonly model: AccountFormModel;
  readonly status: Extract<FormStatus, { s: 'checked' | 'failed' }>;
  readonly again: () => void;
}) {
  const { t } = useTranslator();
  const { save } = status;
  if (save.s === 'idle') return null;
  if (save.s === 'saving') {
    const words = save.kind === 'replace' ? 'onboarding.card.replacing' : 'onboarding.card.saving';
    return <Notice live text={t(words)} />;
  }
  return (
    <div class={styles.saveError}>
      <AppErrorPanel
        id="save-error"
        prefix="save-"
        error={save.error}
        on={{
          retry: save.kind === 'replace' ? () => model.replace() : again,
          'edit-details': () => model.edit('server'),
        }}
      />
    </div>
  );
}

/** The focus follows the step (05 §5.4): the main key, the message's first action, a failed save's. */
function useStepFocus(status: FormStatus, touch: boolean): void {
  const { engine, scoped } = useFocusEngine();
  const target = focusTarget(status);
  useEffect(() => {
    if (target === null) return;
    engine.focus(touch && target === 'save' ? `${TABLE_SCOPE}/save` : scoped(target));
  }, [target, touch, engine, scoped]);
}

/**
 * Touch: the check's message over the form, in place of the page's first line (05 §4.2), the fields
 * as they were typed under it.
 */
export function CheckProblem({
  model,
  status,
}: {
  readonly model: AccountFormModel;
  readonly status: Extract<FormStatus, { s: 'failed' }>;
}) {
  useStepFocus(status, true);
  // The key pressed is at the foot, under the thumb; the message is at the page's top.
  useEffect(() => window.scrollTo(0, 0), [status.error]);
  return (
    <div class={styles.problem}>
      <Message model={model} status={status} />
      <SaveSays model={model} status={status} again={() => model.save()} />
    </div>
  );
}

/** The check card: what the provider said and Save account, or the check's message. */
export function CheckCard({ model, keeping }: CheckCardProps) {
  const translator = useTranslator();
  const { t } = translator;
  const ui = useUiMode();
  const touch = ui === 'touch';
  const { engine, scoped } = useFocusEngine();
  const { overlays } = useApp();
  const now = useMinute();
  const { status, nickname, fields } = useStore(model.state);
  const mode = useStore(model.mode);
  const sendable = useStore(model.canSend) && ui !== 'tv';
  const busy = saving(status);
  const checked = status.s === 'checked' ? status : null;
  /** A saved account of the same server whose login is lost: it may be this one, or not. */
  const lost = checked?.replace?.lost === true ? checked.replace : undefined;
  const replace = lost === undefined ? checked?.replace : undefined;
  /** That one's Replace runs, not the main key. */
  const replacing =
    lost !== undefined && checked?.save.s === 'saving' && checked.save.kind === 'replace';
  const unnamed = nickname.trim() === '';
  /** Which key saves: Try again after a failure does the same. */
  const save = useRef(() => model.save());
  const press = (how: () => void) => (): void => {
    save.current = how;
    how();
  };
  // Replace (US-08): another server asks first (AC3); the same one replaces at once (AC2).
  const onReplace = (): void => {
    if (busy || replace === undefined) return;
    const { from } = replace;
    if (from === null) {
      model.replace();
      return;
    }
    overlays.openDialog({
      labelledBy: `${HOST_WARNING}-title`,
      render: (close) => <HostWarning from={from} close={close} model={model} />,
    });
  };
  useStepFocus(status, touch);
  const back = (): boolean => {
    if (!busy) model.edit();
    return true;
  };

  const main =
    replace === undefined
      ? {
          id: 'save',
          label: t(
            lost !== undefined
              ? 'onboarding.host.new'
              : checked === null || allowsHls(checked.status)
                ? 'onboarding.card.save'
                : 'errors.action.save.anyway',
          ),
          onPress: press(() => model.save()),
        }
      : {
          id: 'save',
          label: t('onboarding.card.replace', isolate(replace.nickname)),
          onPress: onReplace,
        };
  const missing = replace === undefined && unnamed;
  useTableSlot(
    touch && checked !== null
      ? { overKeyboard: true, main: { ...main, icon: 'check', disabled: busy || missing } }
      : null,
  );
  const walled = !touch && checked !== null;
  useStage(walled ? { tableTop: 376 } : null);
  const countdown =
    checked === null
      ? null
      : countdownOf(checked.status, now + (checked.status.clockOffsetMs ?? 0));
  useWall(
    walled && countdown !== null
      ? {
          size: 2,
          title: isolate(replace?.nickname ?? (unnamed ? checked.account.nickname : nickname)),
          facts: wallLine(
            { status: checked.status, countdown },
            statusChip(checked.status, countdown, translator).text,
            translator,
          ),
          ...(checked.status.isTrial === true ? { chips: <Trial /> } : {}),
        }
      : null,
  );
  return (
    <section class={walled ? styles.walled : undefined} aria-label={t('onboarding.card.title')}>
      <FocusZone id="check" layout="column" onBack={back} reveal={pageReveal}>
        {walled ? (
          ui === 'desktop' && (
            <div class={styles.back}>
              <Button
                id="back"
                label={t('onboarding.form.back')}
                icon="back"
                variant="ghost"
                onPress={back}
              />
            </div>
          )
        ) : (
          <PageTop mode={ui} title={t('onboarding.card.title')} onBack={back} inside />
        )}
        {status.s === 'checking' && (
          <>
            <div class={styles.waiting}>
              <LoadingLine text={t('onboarding.form.checking')} />
            </div>
            <Button
              id="edit"
              label={t('errors.action.edit.details')}
              onPress={() => model.edit('server')}
            />
          </>
        )}
        {status.s === 'failed' && <Message model={model} status={status} />}
        {checked !== null && (
          <>
            <Details
              status={checked.status}
              host={checked.account.host}
              user={maskUser(fields.username)}
              now={now}
              walled={walled}
            />
            {!allowsHls(checked.status) && (
              <p class={styles.warning}>
                <Icon name="warning" />
                <span class={styles.warningText}>{t('onboarding.card.hls')}</span>
              </p>
            )}
            {lost !== undefined && <ReplaceLine replace={lost} mode={mode} />}
            {replace === undefined ? (
              <div class={styles.below}>
                <TextField
                  id="nickname"
                  label={t('onboarding.card.nickname')}
                  value={nickname}
                  hint={t(
                    touch && unnamed
                      ? 'onboarding.card.nickname.missing'
                      : 'onboarding.card.nickname.hint',
                  )}
                  autoComplete="off"
                  onInput={(value) => model.typeNickname(value)}
                  onCommit={() => {
                    engine.focus(touch ? `${TABLE_SCOPE}/save` : scoped('save'));
                    // On the phone and desktop, Enter saves, as a web form does.
                    if (ui !== 'tv') main.onPress();
                  }}
                />
              </div>
            ) : (
              <ReplaceLine replace={replace} mode={mode} />
            )}
            <FocusZone id="check-actions" layout={touch ? 'column' : 'row'} class={styles.actions}>
              {!touch && (
                <div class={styles.slot}>
                  <Button
                    {...main}
                    variant="primary"
                    loading={busy && !replacing}
                    disabled={missing}
                    {...(missing ? { reason: t('onboarding.card.nickname.missing') } : {})}
                  />
                </div>
              )}
              {lost !== undefined && (
                <div class={styles.slot}>
                  <Button
                    id="replace"
                    label={t('onboarding.card.replace', isolate(lost.nickname))}
                    loading={replacing}
                    onPress={() => {
                      if (!busy) model.replace();
                    }}
                  />
                </div>
              )}
              {sendable && replace === undefined && (
                <div class={styles.slot}>
                  <Button
                    id="save-send"
                    icon="live-tv"
                    label={t('onboarding.card.save.send')}
                    disabled={missing}
                    onPress={() => {
                      if (!busy) press(() => model.saveAndSend())();
                    }}
                  />
                </div>
              )}
              <div class={styles.slot}>
                <Button
                  id="edit"
                  label={t('errors.action.edit.details')}
                  onPress={() => {
                    if (!busy) model.edit('server');
                  }}
                />
              </div>
            </FocusZone>
          </>
        )}
        {(status.s === 'checked' || status.s === 'failed') && (
          <SaveSays model={model} status={status} again={() => save.current()} />
        )}
        <p class={styles.keeping}>{keeping}</p>
      </FocusZone>
    </section>
  );
}

/** The check's message instead of the details (05 §4.14.1; US-04 AC2–AC5). */
function Message({
  model,
  status,
}: {
  readonly model: AccountFormModel;
  readonly status: Extract<FormStatus, { s: 'failed' }>;
}) {
  const { error, account, save } = status;
  const expiresAt = status.status?.expiresAt;
  const app = useApp();
  const { switcher } = app;
  // A saved account is Active: a refused or expired check offers Switch account (US-51 AC2).
  const canSwitch = useStore(switcher?.canSwitch ?? NO_SWITCH);
  // A refused login goes back to the username; anything else to the address (US-51a).
  const on: Partial<Record<ErrorAction, () => void>> = {
    retry: () => model.submit(),
    'edit-details': () => model.edit(error.code === 'AUTH_REFUSED' ? 'username' : 'server'),
    'edit-address': () => model.edit('server'),
  };
  if (account !== undefined) on['save-anyway'] = () => model.save();
  // The account switcher (US-07) over the screen: choosing an account opens its Home.
  if (switcher !== undefined && canSwitch) {
    on['switch-account'] = () => switcher.open(app, { from: 'screen' });
  }
  // A failed Save anyway shows its own message under the buttons instead.
  if (save.s === 'failed') return null;
  return (
    <div class={styles.message}>
      <AppErrorPanel
        id="check-error"
        error={error}
        context={{ canSwitch, ...(expiresAt === undefined ? {} : { expiresAt }) }}
        on={on}
      />
    </div>
  );
}
