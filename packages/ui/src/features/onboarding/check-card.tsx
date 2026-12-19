// The account check card (S03; US-04, 05 §4.2 wireframes "Account check card", §4.14.1, §5.4): the
// account form's second step, on the same screen, in place of the fields.
// - Success (AC1): ‹ Back, "Account check", the card (the status and Trial chips; when it expires,
//   with the countdown, or "No expiry"; the screens the account reports, a hint (OD-10); the
//   formats; the server and user partly hidden, 05 P8), the nickname pre-filled with the host and
//   today's date, then **Save account** (focused, 05 §5.4) and Edit details. Formats without m3u8
//   (AC6): the warning, and the main button reads **Save anyway** (05 §4.14.2).
// - Failure (AC2–AC5): "The check card shows the message and its actions instead of the account
//   details" (05 §4.14.1): the error table's words (US-51a) with Edit details, Try again (focused
//   when offered), Save anyway (unanswered, AC4) or Edit address; Details without credentials.
//   A refused or expired login, when a saved account is Active, also offers Switch account, which
//   opens the account switcher (US-07) over the card.
// - Try again runs on the card: "Checking the account…" in it, the focus on ‹ Back meanwhile.
// - Back (the key, ‹ Back) and Edit details return to the form, values kept (05 §5.4); while a
//   save runs, Back waits for it. A failed save shows its message under the buttons.
// TV, desktop and touch: one column; the actions in a row (TV, desktop) or stacked full width
// (touch, 05 §4.2 phone wireframe). The nickname is edited like the form's fields (the TV's two
// states, the lift above the keyboard on the form's page).
// Replace in place (US-08; 05 §4.2 replace mode, §4.16, §5.4): the main button is **Replace
// “‹nickname›”** (focused) and there is no nickname field, since the saved account keeps its own
// (AC1). A line under the card says what stays: the same server's favourites and progress (AC2),
// or the different-server warning (AC3), whose dialog asks again when Replace is pressed with
// **Save as a new account** focused and **Replace anyway**. In the add form, details already saved
// (same server and user) say so and offer that account's Replace instead of a second copy.
import { countdownOf, type ErrorAction } from '@salon/core/app';
import type { AccountStatus } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { useEffect, useState } from 'preact/hooks';
import { StatusBadge } from '../../components/badges.tsx';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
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
import { expiryChip, statusChip } from '../../shell/header/expiry.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { AppErrorPanel } from '../errors/index.ts';
import {
  saving,
  type AccountFormModel,
  type FormMode,
  type FormStatus,
} from './account-form-model.ts';
import styles from './check-card.module.css';
import type { Replacement } from './types.ts';

/** No account switcher (a test's shell): no Switch account. */
const NO_SWITCH = writable(false);

const MINUTE_MS = 60_000;

/** The masked characters (05 P8: `http://pro•••:8080`, `US•••`). */
const DOTS = '•••';

/**
 * A user name partly hidden (05 P8: "Hosts and usernames are partly hidden on every screen",
 * `US•••`): its first two characters, one for a short name, none for one of a single character.
 * By code point, so a character outside the BMP is never cut in half.
 */
export function maskUser(username: string): string {
  const chars = Array.from(username.trim());
  const kept = chars.length >= 4 ? 2 : chars.length >= 2 ? 1 : 0;
  return `${chars.slice(0, kept).join('')}${DOTS}`;
}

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

/** What the provider said, in the card (US-04 AC1). */
function Details({ status, host, user }: { status: AccountStatus; host: string; user: string }) {
  const translator = useTranslator();
  const { t } = translator;
  const now = useMinute();
  const countdown = countdownOf(status, now + (status.clockOffsetMs ?? 0));
  const facts = factsOf(status, host, user, now, translator);
  return (
    <div class={styles.card}>
      <p class={styles.chips}>
        <StatusBadge {...statusChip(status, countdown, translator)} />
        {status.isTrial === true && (
          <StatusBadge kind="neutral" icon="clock" text={t('onboarding.card.trial')} />
        )}
      </p>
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
    </div>
  );
}

/** Where the focus goes as the card's content changes (05 §5.4, §4.14.1). */
function focusTarget(status: FormStatus): string | null {
  switch (status.s) {
    case 'checking':
      return 'check-back';
    case 'checked':
      return status.save.s === 'failed' ? 'save-error' : 'save';
    case 'failed':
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
  return (
    <div class={styles.below}>
      <Notice
        text={t(mode.s === 'replace' ? 'onboarding.card.same' : 'onboarding.card.known', name)}
      />
    </div>
  );
}

interface CheckCardProps {
  readonly model: AccountFormModel;
  /** Where the account is kept (WSK-02), said under the buttons. */
  readonly keeping: string;
}

/** The check card: what the provider said and Save account, or the check's message. */
export function CheckCard({ model, keeping }: CheckCardProps) {
  const { t } = useTranslator();
  const uiMode = useUiMode();
  const tv = uiMode === 'tv';
  const { engine, scoped } = useFocusEngine();
  const { overlays } = useApp();
  const { status, nickname, fields } = useStore(model.state);
  const mode = useStore(model.mode);
  const titleId = scoped('check-title');
  const busy = saving(status);
  const target = focusTarget(status);
  const replace = status.s === 'checked' ? status.replace : undefined;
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
  // The step's focus (05 §5.4): Save account on arrival, the message's first action, ‹ Back while
  // Try again runs, a failed save's message.
  useEffect(() => {
    if (target !== null) engine.focus(scoped(target));
  }, [target, engine, scoped]);
  const back = (): boolean => {
    if (!busy) model.edit();
    return true;
  };
  return (
    <section class={styles.step} aria-labelledby={titleId}>
      <FocusZone id="check" layout="column" onBack={back}>
        <FocusZone id="check-top" layout="row" order={0} class={styles.top}>
          <Button
            id="check-back"
            label={t('onboarding.form.back')}
            icon="back"
            variant="ghost"
            class={styles.back}
            onPress={back}
          />
        </FocusZone>
        <h1 id={titleId} class={styles.title}>
          {t('onboarding.card.title')}
        </h1>
        {status.s === 'checking' && (
          <div class={cx(styles.card, styles.waiting)}>
            <LoadingLine text={t('onboarding.form.checking')} />
          </div>
        )}
        {status.s === 'failed' && <Message model={model} status={status} />}
        {status.s === 'checked' && (
          <>
            <Details
              status={status.status}
              host={status.account.host}
              user={maskUser(fields.username)}
            />
            {!allowsHls(status.status) && (
              <p class={styles.warning}>
                <Icon name="warning" />
                <span class={styles.warningText}>{t('onboarding.card.hls')}</span>
              </p>
            )}
            {replace === undefined ? (
              <div class={styles.below}>
                <TextField
                  id="nickname"
                  label={t('onboarding.card.nickname')}
                  value={nickname}
                  hint={t('onboarding.card.nickname.hint')}
                  autoComplete="off"
                  onInput={(value) => model.typeNickname(value)}
                  onCommit={() => {
                    engine.focus(scoped('save'));
                    // On the phone and desktop, Enter saves, as a web form does.
                    if (!tv) model.save();
                  }}
                />
              </div>
            ) : (
              <ReplaceLine replace={replace} mode={mode} />
            )}
            <FocusZone
              id="check-actions"
              layout={uiMode === 'touch' ? 'column' : 'row'}
              class={styles.actions}
            >
              <div class={styles.slot}>
                {replace === undefined ? (
                  <Button
                    id="save"
                    variant="primary"
                    label={t(
                      allowsHls(status.status)
                        ? 'onboarding.card.save'
                        : 'errors.action.save.anyway',
                    )}
                    class={styles.button}
                    loading={busy}
                    disabled={nickname.trim() === ''}
                    {...(nickname.trim() === ''
                      ? { reason: t('onboarding.card.nickname.missing') }
                      : {})}
                    onPress={() => model.save()}
                  />
                ) : (
                  <Button
                    id="save"
                    variant="primary"
                    label={t('onboarding.card.replace', isolate(replace.nickname))}
                    class={styles.button}
                    loading={busy}
                    onPress={onReplace}
                  />
                )}
              </div>
              <div class={styles.slot}>
                <Button
                  id="edit"
                  label={t('errors.action.edit.details')}
                  class={styles.button}
                  onPress={() => {
                    if (!busy) model.edit('server');
                  }}
                />
              </div>
            </FocusZone>
          </>
        )}
        {(status.s === 'checked' || status.s === 'failed') && status.save.s === 'saving' && (
          <Notice
            live
            text={t(
              status.save.kind === 'replace'
                ? 'onboarding.card.replacing'
                : 'onboarding.card.saving',
            )}
          />
        )}
        {(status.s === 'checked' || status.s === 'failed') && status.save.s === 'failed' && (
          <div class={styles.saveError}>
            <AppErrorPanel
              id="save-error"
              prefix="save-"
              error={status.save.error}
              on={{
                retry: status.save.kind === 'replace' ? () => model.replace() : () => model.save(),
                'edit-details': () => model.edit('server'),
              }}
            />
          </div>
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
    <div class={cx(styles.card, styles.message)}>
      <AppErrorPanel
        id="check-error"
        error={error}
        context={{ canSwitch, ...(expiresAt === undefined ? {} : { expiresAt }) }}
        on={on}
      />
    </div>
  );
}
