// An account's Status (S08, `#/accounts/:id`; US-50 AC1–AC2; 05 §4.13, §4.14.1, §4.15.2, §5.4,
// §5.8): a lazy screen without the header (it isn't a section), opened from the account menu's
// **Status** in the Accounts manager (05 §4.4, §5.1) and from an error about the account in use
// (Check account, US-51a's table).
// - Top: ‹ Back (not on TV: the remote has its key), then the title, "‹nickname› · Status".
// - The rows (05 §4.13) in a card: label and value on one line (TV, desktop), the label above it
//   on the phone; the status, Trial and the countdown as the header's chips (05 §2.3). The server
//   and the user partly hidden (`http://pro•••:8080`, `US•••`, AC2); never a password.
// - **Check now**: beside the card on TV and in a wide desktop window, under it on the phone and in
//   a narrow window (the phone wireframe). While it waits its hint says when it works again, each
//   second ("Available again in 24 s"); while a check runs, "Checking the account…". Its answer in
//   place: the rows change, "Checked at 21:40." under the button, or the check's message (the error
//   table's words, US-51a) with Details, Replace details for a refused login or a wrong address,
//   and Switch account while another saved account is Active (US-51 AC2). Never retried by itself.
// - Keys (05 §5.4 "Diagnostics, Status, About"): the focus starts on Check now; ‹ Back is Up from
//   it (pointer modes); a check pressed here that fails moves the focus to its message's first
//   action (05 §4.14.1). Mouse and touch: a click or a tap does what OK does.
// - An account not saved (any more): why, and Back (05 §4.15.2).
import { describeError, type ErrorAction } from '@salon/core/app';
import type { AppError } from '@salon/core/domain';
import { useEffect } from 'preact/hooks';
import { StatusBadge } from '../../components/badges.tsx';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { EmptyState } from '../../components/feedback.tsx';
import { LoadingLine, Skeleton } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import { useMediaQuery } from '../../shell/touch-layout.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { statusFacts, type StatusFact } from './status-facts.ts';
import { createStatusModel, type StatusModel } from './status-model.ts';
import styles from './status.module.css';
import type { AccountsDeps, ManagedAccount } from './types.ts';

/** A desktop window narrower than this puts Check now under the rows: the columns need the width. */
const NARROW_QUERY = '(max-width: 759.98px)';

const CHECK_ID = 'check-now';
const ERROR_ID = 'check-error';

/** One row: its label, then its chips, words and the line under them. */
function FactLine({ fact }: { readonly fact: StatusFact }) {
  const ltr = fact.ltr === true;
  const { more } = fact;
  return (
    <div class={styles.fact}>
      <dt class={styles.label}>{fact.label}</dt>
      <dd class={styles.value}>
        {fact.chips !== undefined && (
          <span class={styles.chips}>
            {fact.chips.map((chip) => (
              <StatusBadge key={chip.text} {...chip} />
            ))}
          </span>
        )}
        {fact.value === null && (
          <span class={styles.skeleton}>
            <Skeleton shape="text" />
          </span>
        )}
        {typeof fact.value === 'string' && (
          <span class={ltr ? UTILITY_CLASSES.tabularNums : undefined} dir={ltr ? 'ltr' : undefined}>
            {fact.value}
          </span>
        )}
        {more !== undefined && (
          <span class={styles.more}>
            {typeof more === 'string' ? more : <StatusBadge {...more} />}
          </span>
        )}
      </dd>
    </div>
  );
}

/** The rows (05 §4.13), renewed as the account, the user name and the clock change. */
function Facts(props: { readonly model: StatusModel; readonly account: ManagedAccount }) {
  const translator = useTranslator();
  const user = useStore(props.model.user);
  const now = useStore(props.model.now);
  const facts = statusFacts({ account: props.account, user, now }, translator);
  return (
    <dl class={styles.facts} aria-label={translator.t('accounts.status.facts')}>
      {facts.map((fact) => (
        <FactLine key={fact.id} fact={fact} />
      ))}
    </dl>
  );
}

/**
 * What a failed check offers here (05 §4.14.2): new details for a refused login or a wrong address
 * (the account form's replace mode, US-08), another account while one is Active (US-51 AC2). Check
 * now, with its wait, is the way to try again.
 */
function useCheckActions(model: StatusModel, error: AppError | null) {
  const app = useApp();
  const { switcher } = app;
  const canSwitch = useStore(model.canSwitch) && switcher !== undefined;
  const on: Partial<Record<ErrorAction, () => void>> = {};
  if (error !== null && (error.code === 'AUTH_REFUSED' || error.code === 'NOT_XTREAM')) {
    on['edit-details'] = () => model.replace();
    on['edit-address'] = () => model.replace();
  }
  if (canSwitch) on['switch-account'] = () => switcher?.open(app, { from: 'screen' });
  return { on, canSwitch };
}

/** Check now, its hint and its answer in place: a focus zone of its own (05 §5.4). */
function CheckNow(props: { readonly model: StatusModel; readonly account: ManagedAccount }) {
  const { model, account } = props;
  const translator = useTranslator();
  const { t, format } = translator;
  const tv = useUiMode() === 'tv';
  const { engine, scoped } = useFocusEngine();
  const pressed = useStore(model.pressed);
  const wait = useStore(model.wait);
  const checking = pressed === 'checking' || account.checking;
  const error = checking ? null : account.checkError;
  const { on, canSwitch } = useCheckActions(model, error);
  const offered =
    error !== null &&
    describeError(error, { tv, canSwitch }).actions.some((action) => on[action] !== undefined);
  // 05 §4.14.1: a message in place takes the focus on its first action, when it has one; only when
  // a press here answers, so a message already there leaves the focus where the user put it.
  const target = offered ? scoped(ERROR_ID) : null;
  useEffect(() => {
    if (pressed === 'failed' && target !== null) engine.focus(target);
  }, [pressed]);
  const replace = t('errors.action.replace');
  return (
    <FocusZone id="check" layout="column" defaultChild={CHECK_ID} class={styles.side}>
      <p class={styles.intro}>{t('accounts.status.check.intro')}</p>
      <Button
        id={CHECK_ID}
        label={t('accounts.status.check')}
        icon="refresh"
        variant="primary"
        loading={checking}
        disabled={!checking && wait > 0}
        reason={t('accounts.status.wait', format.duration(wait * 1000))}
        class={styles.checkNow}
        onPress={() => void model.checkNow()}
      />
      {checking && (
        <div class={styles.line}>
          <LoadingLine text={t('accounts.status.checking')} />
        </div>
      )}
      {!checking && pressed === 'checked' && error === null && (
        <p class={styles.done} role="status">
          <span class={styles.doneIcon}>
            <Icon name="check" />
          </span>
          <span>{t('accounts.status.done', format.time(account.status.checkedAt))}</span>
        </p>
      )}
      {error !== null && (
        <div class={styles.result}>
          <AppErrorPanel
            id={ERROR_ID}
            error={error}
            context={{ tv, canSwitch }}
            on={on}
            labels={{ 'edit-details': replace, 'edit-address': replace }}
          />
        </div>
      )}
    </FocusZone>
  );
}

function StatusView({ model }: ScreenProps<StatusModel>) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const narrow = useMediaQuery(mode === 'desktop' ? NARROW_QUERY : null, false);
  const account = useStore(model.account);
  const titleId = useFocusEngine().scoped('title');
  return (
    <div
      class={cx(
        styles.page,
        (narrow || mode === 'touch') && styles.stacked,
        mode === 'touch' && styles.touch,
      )}
    >
      <FocusZone id="page" layout="column" defaultChild={account === null ? 'missing' : 'check'}>
        <div class={styles.top}>
          {/* ‹ Back where there's a pointer or a finger (05 P4); TV has its Back key. */}
          {mode !== 'tv' && (
            <FocusZone id="top" layout="row" class={styles.backSlot}>
              <Button
                id="back"
                label={t('accounts.status.back')}
                icon="back"
                variant="ghost"
                onPress={() => model.back()}
              />
            </FocusZone>
          )}
          <h1 id={titleId} class={styles.title}>
            {account === null
              ? t('accounts.status.title.plain')
              : t('accounts.status.title', isolate(account.nickname))}
          </h1>
        </div>
        {account === null ? (
          <FocusZone id="missing" layout="row">
            <EmptyState
              text={t('accounts.status.missing')}
              action={{
                id: 'missing.back',
                label: t('accounts.status.back'),
                onPress: () => model.back(),
              }}
            />
          </FocusZone>
        ) : (
          <div class={styles.body}>
            <div class={styles.card}>
              <Facts model={model} account={account} />
            </div>
            <CheckNow model={model} account={account} />
          </div>
        )}
      </FocusZone>
    </div>
  );
}

/** The screen (a lazy chunk): `accountsFeature` registers it at `/accounts/:id`. */
export function statusScreen(deps: AccountsDeps): ScreenModule {
  return defineScreen({
    createModel: (ctx, params) => createStatusModel(ctx, deps, params),
    View: StatusView,
  });
}
