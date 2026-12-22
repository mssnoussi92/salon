// Receive from my phone (S04; US-05a; ADR-0012 §5, §8–§10; 05 §4.3.1, §4.16, §5.4): a lazy screen
// without the header. ‹ Back, the title, then what the receiver's phase shows:
// - the code: the steps, the code in two groups, the time left, the QR code beside them (TV and
//   wider screens; under them on a phone), "Waiting for your phone…" and **Type the details
//   instead**, focused; "Getting a code…" until there is one;
// - the code expired: "This code has expired" with **Get a new code** focused; the helper not
//   answering, or what came unreadable: the panel in place (05 §4.14.1) with what can be done;
// - the accounts received: **All** from two that can be kept, one row per account (a tick box, the
//   nickname, the host partly hidden, the result, the expiry, and under it what Keep does), each
//   offer to replace an account that is out a stop of its own, then the bottom actions, **Keep
//   ‹n› accounts** focused (it waits, focused, while a ticked row is checked) and **Check again**
//   once one didn't answer. The list scrolls between the title and the actions. None can be kept:
//   **Get a new code** focused and **Type the details instead**.
// Keys first (TV): Up from the actions reaches the last row, Down from the last row the actions,
// Up from All ‹ Back; OK on a row ticks or unticks it. The same controls take a click or a tap.
// Back asks "Leave without keeping them?" once accounts came and some aren't kept (05 §4.16),
// **Keep choosing** focused. A row never shows a user name or a password (US-10).
import { describeError, type ReceivedAccount, type ReceiveState } from '@salon/core/app';
import type { ReceivedCounts, ReplaceOffer } from '@salon/core/app';
import type { AppError } from '@salon/core/domain';
import type { FocusSource, FocusTarget } from '@salon/focus';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { StatusBadge } from '../../components/badges.tsx';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { ErrorPanel } from '../../components/feedback.tsx';
import { Dialog } from '../../components/overlays.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { Overlays, ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { errorWords } from '../errors/words.ts';
import type { ReceiveDeps } from './receive-types.ts';
import { createReceiveModel, type ReceiveModel } from './receive-model.ts';
import { QrCode } from './receive-qr.tsx';
import {
  clockText,
  codeGroups,
  keepButton,
  noneCanBeKept,
  offerText,
  resultChip,
  rowExpiry,
  rowLine,
  sendAddress,
} from './receive-words.ts';
import styles from './receive.module.css';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];
const { truncate, visuallyHidden, tabularNums } = UTILITY_CLASSES;

/** What the screen shows, by the receiver's phase. */
type Stage = 'code' | 'expired' | 'problem' | 'list' | 'none';

function stageOf(state: ReceiveState): Stage {
  switch (state.phase) {
    case 'opening':
    case 'waiting':
      return 'code';
    case 'expired':
      return 'expired';
    case 'unavailable':
    case 'unreadable':
      return 'problem';
    default:
      return noneCanBeKept(state.accounts, state.counts) ? 'none' : 'list';
  }
}

/** The page's child the focus enters first, per stage (05 §5.4 rows "Receive from my phone"). */
const ENTRY: Readonly<Record<Stage, string>> = {
  code: 'actions',
  expired: 'expired',
  problem: 'problem',
  list: 'bottom',
  none: 'bottom',
};

/** Where the focus goes when the stage changes under it (05 §4.3.1 "Focus (TV)"). */
const FOCUS: Readonly<Record<Stage, string>> = {
  code: 'type',
  expired: 'expired',
  problem: 'problem',
  list: 'keep',
  none: 'newcode',
};

const LEAVE_ID = 'receive-leave';
const OPEN_ERROR_ID = 'receive-error';

const rowId = (index: number): string => `row-${String(index)}`;
const offerId = (index: number): string => `offer-${String(index)}`;

/**
 * A new stage takes the focus (the accounts came: Keep; the code expired: Get a new code); the
 * first one is the page's entry. A results update in the same stage leaves the focus where it is.
 */
function useStageFocus(stage: Stage): void {
  const { engine, scoped } = useFocusEngine();
  const shown = useRef(stage);
  useLayoutEffect(() => {
    if (shown.current === stage) return;
    shown.current = stage;
    engine.focus(scoped(FOCUS[stage]));
  }, [stage, engine, scoped]);
}

function LeaveDialog(props: { readonly close: () => void; readonly leave: () => void }) {
  const { t } = useTranslator();
  return (
    <Dialog
      id={LEAVE_ID}
      titleId={`${LEAVE_ID}-title`}
      title={t('handoff.receive.leave.title')}
      safe={`${LEAVE_ID}.stay`}
      actions={[
        { id: `${LEAVE_ID}.stay`, label: t('handoff.receive.leave.stay'), onPress: props.close },
        {
          id: `${LEAVE_ID}.go`,
          label: t('handoff.receive.leave.go'),
          onPress: () => {
            props.close();
            props.leave();
          },
        },
      ]}
    >
      <p class={styles.dialogText}>{t('handoff.receive.leave.sentence')}</p>
    </Dialog>
  );
}

/** The account to use didn't open after Keep (the app is on Accounts): why, and OK. */
function OpenErrorDialog(props: { readonly error: AppError; readonly close: () => void }) {
  const translator = useTranslator();
  const tv = useUiMode() === 'tv';
  const description = describeError(props.error, { tv });
  const words = errorWords(description, translator);
  return (
    <Dialog
      id={OPEN_ERROR_ID}
      titleId={`${OPEN_ERROR_ID}-title`}
      title={words.title}
      actions={[
        {
          id: `${OPEN_ERROR_ID}.ok`,
          label: translator.t('handoff.receive.ok'),
          onPress: props.close,
        },
      ]}
    >
      <p class={styles.dialogText}>{words.sentence}</p>
      <p class={styles.details}>{description.details}</p>
    </Dialog>
  );
}

function showOpenError(overlays: Overlays, error: AppError): void {
  overlays.openDialog({
    labelledBy: `${OPEN_ERROR_ID}-title`,
    render: (close) => <OpenErrorDialog error={error} close={close} />,
  });
}

/** Three dots that light in turn, once a second (05 §4.3.1: opacity only); still if motion is reduced. */
function Dots() {
  return (
    <span class={styles.dots} aria-hidden="true">
      <span class={styles.dot} />
      <span class={styles.dot} />
      <span class={styles.dot} />
    </span>
  );
}

/** The code in two groups, read out digit by digit, and the time left (05 §4.3.1). */
function CodeDigits(props: { readonly code: string; readonly seconds: number }) {
  const { t } = useTranslator();
  const [first, second] = codeGroups(props.code);
  return (
    <>
      <p class={cx(styles.code, tabularNums)}>
        {/* Two groups of digits, in that order in a right-to-left interface too. */}
        <span aria-hidden="true" dir="ltr">
          {first}
          <span class={styles.codeGap}> </span>
          {second}
        </span>
        <span class={visuallyHidden}>{props.code.split('').join(' ')}</span>
      </p>
      <p class={cx(styles.valid, tabularNums)}>
        {t('handoff.receive.valid', clockText(props.seconds))}
      </p>
    </>
  );
}

/** The code and what to do with it; the code expired; the helper not answering; unreadable. */
function TheCode(props: { readonly model: ReceiveModel; readonly state: ReceiveState }) {
  const translator = useTranslator();
  const { t } = translator;
  const tv = useUiMode() === 'tv';
  const { model, state } = props;
  const seconds = useStore(model.secondsLeft);
  const tailnet = useStore(model.tailnet);
  const scanId = useFocusEngine().scoped('scan');
  const type = {
    id: 'type',
    label: t('handoff.receive.type'),
    onPress: () => model.typeDetails(),
  };
  const title = <h1 class={styles.title}>{t('handoff.receive.title')}</h1>;
  if (state.phase === 'expired') {
    return (
      <>
        {title}
        <div class={styles.panel}>
          <ErrorPanel
            id="expired"
            icon="clock"
            title={t('handoff.receive.expired')}
            sentence={t('handoff.receive.expired.sentence')}
            actions={[
              {
                id: 'newcode',
                label: t('handoff.receive.newcode'),
                onPress: () => model.newCode(),
              },
              type,
            ]}
          />
        </div>
      </>
    );
  }
  if (state.phase === 'unavailable' || state.phase === 'unreadable') {
    const unavailable = state.phase === 'unavailable';
    return (
      <>
        {title}
        <div class={styles.panel}>
          <ErrorPanel
            id="problem"
            icon={unavailable ? 'server' : 'alert'}
            title={t(unavailable ? 'handoff.receive.unavailable' : 'handoff.receive.unreadable')}
            sentence={t(
              unavailable
                ? 'handoff.receive.unavailable.sentence'
                : 'handoff.receive.unreadable.sentence',
            )}
            actions={[
              unavailable
                ? { id: 'retry', label: t('handoff.receive.retry'), onPress: () => model.retry() }
                : {
                    id: 'newcode',
                    label: t('handoff.receive.newcode'),
                    onPress: () => model.newCode(),
                  },
              type,
            ]}
            {...(unavailable ? { details: describeError(state.error, { tv }).details } : {})}
          />
        </div>
      </>
    );
  }
  const code = state.phase === 'waiting' ? state.code : null;
  const address = code === null ? null : sendAddress(tailnet, code);
  return (
    <>
      {title}
      <div class={cx(styles.codeArea, address === null && styles.noQr)}>
        <div class={styles.steps}>
          <ol class={styles.stepList}>
            <li>{t('handoff.receive.step1')}</li>
            <li>{t('handoff.receive.step2')}</li>
            <li>{t('handoff.receive.step3')}</li>
          </ol>
          {code === null ? (
            <div class={styles.opening}>
              <LoadingLine text={t('handoff.receive.opening')} />
            </div>
          ) : (
            <CodeDigits code={code} seconds={seconds} />
          )}
        </div>
        {address !== null && (
          <div class={styles.qrColumn}>
            <QrCode text={address} labelledBy={scanId} />
            <p id={scanId} class={styles.scan}>
              {t('handoff.receive.scan')}
            </p>
          </div>
        )}
      </div>
      {code !== null && (
        <p class={styles.waiting}>
          {t('handoff.receive.waiting')}
          <Dots />
        </p>
      )}
      <FocusZone id="actions" layout="row" class={styles.actions}>
        <Button id={type.id} label={type.label} onPress={type.onPress} class={styles.action} />
      </FocusZone>
    </>
  );
}

/** The tick box's shape: ticked, not ticked, or saved by an earlier Keep (05 §2.3: never colour alone). */
function TickBox(props: { readonly ticked: boolean; readonly kept?: boolean }) {
  const kept = props.kept === true;
  let name: 'check' | 'tick-box-on' | 'tick-box-off' = props.ticked
    ? 'tick-box-on'
    : 'tick-box-off';
  if (kept) name = 'check';
  return (
    <span class={cx(styles.box, kept && styles.kept)}>
      <Icon name={name} size="feature" />
    </span>
  );
}

/** All (05 §4.3.1): ticks every row that can be kept, or none; ticked only when all of them are. */
function AllRow(props: { readonly model: ReceiveModel; readonly counts: ReceivedCounts }) {
  const { t } = useTranslator();
  const ref = useFocusItem('all', { order: 0 });
  const on = props.counts.ticked === props.counts.canKeep;
  return (
    <button
      ref={ref}
      type="button"
      role="checkbox"
      aria-checked={on ? 'true' : 'false'}
      class={cx(styles.all, ...CONTROL)}
      onClick={() => props.model.tickAll(!on)}
    >
      <TickBox ticked={on} />
      <span class={styles.allText}>{t('handoff.receive.all')}</span>
    </button>
  );
}

/**
 * One account received: the tick box, the nickname, the host partly hidden, the result and the
 * expiry, then what Keep does with it (05 §4.3.1's frames). A row that can't be ticked stays a
 * stop, so its reason is read out; OK on it does nothing.
 */
function ReceivedRow(props: {
  readonly model: ReceiveModel;
  readonly row: ReceivedAccount;
  readonly index: number;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { row, index } = props;
  const ref = useFocusItem(rowId(index), { order: 2 * index + 1 });
  const chip = resultChip(row, translator);
  const expiry = rowExpiry(row, translator);
  return (
    <button
      ref={ref}
      type="button"
      role="checkbox"
      aria-checked={row.ticked ? 'true' : 'false'}
      aria-disabled={row.canKeep ? undefined : 'true'}
      class={cx(styles.row, !row.canKeep && styles.fixed, ...CONTROL)}
      onClick={() => {
        if (row.canKeep) props.model.tick(row.key, !row.ticked);
      }}
    >
      <TickBox ticked={row.ticked} kept={row.kept} />
      <span class={styles.grid}>
        <ProviderText text={row.nickname} as="span" class={cx(styles.nickname, truncate)} />
        <span class={cx(styles.host, truncate)} dir="ltr">
          {row.maskedHost}
        </span>
        <span class={styles.result}>
          {chip === null ? (
            <span class={styles.checking}>{t('handoff.receive.result.checking')}</span>
          ) : (
            <StatusBadge {...chip} />
          )}
        </span>
        <span class={cx(styles.expiry, tabularNums)}>
          {typeof expiry === 'string' && expiry}
          {expiry !== null && typeof expiry !== 'string' && <StatusBadge {...expiry} />}
        </span>
        <span class={styles.line}>{rowLine(row, translator)}</span>
      </span>
    </button>
  );
}

/** "Replace “Trial Monday” (expired) with this account" (ADR-0012 §10): a stop of its own, unticked. */
function OfferBox(props: {
  readonly model: ReceiveModel;
  readonly row: ReceivedAccount;
  readonly offer: ReplaceOffer;
  readonly index: number;
}) {
  const translator = useTranslator();
  const { row, offer, index } = props;
  const ref = useFocusItem(offerId(index), { order: 2 * index + 2 });
  return (
    <button
      ref={ref}
      type="button"
      role="checkbox"
      aria-checked={offer.ticked ? 'true' : 'false'}
      class={cx(styles.offer, ...CONTROL)}
      onClick={() => props.model.tickOffer(row.key, !offer.ticked)}
    >
      <TickBox ticked={offer.ticked} />
      <span class={styles.offerText}>{offerText(offer, translator)}</span>
    </button>
  );
}

/** The accounts received: the title, the rows between it and the bottom actions, which stay. */
function Received(props: {
  readonly model: ReceiveModel;
  readonly state: Extract<ReceiveState, { phase: 'received' }>;
  readonly none: boolean;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const mode = useUiMode();
  const { overlays } = useApp();
  const { model, state, none } = props;
  const { accounts, counts } = state;
  const titleId = useFocusEngine().scoped('title');
  const box = useRef<HTMLDivElement>(null);
  const button = keepButton(counts, translator);
  const lastIndex = accounts.length - 1;
  const last = accounts[lastIndex];
  let lastStop = 'all';
  if (last !== undefined) {
    lastStop = last.offer !== null && !last.kept ? offerId(lastIndex) : rowId(lastIndex);
  }
  // A key move brings the row into view in the list's box, clear of the ring (its scroll margin);
  // a pointer or a finger already shows what it touches (05 §5.3 rule 4, §5.8).
  const reveal = (at: FocusTarget, source: FocusSource): void => {
    if (source === 'pointer' || mode === 'touch') return;
    const node = box.current?.querySelector(`[data-focus-id="${at.id}"]`);
    if (node instanceof HTMLElement && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest' });
    }
  };
  const keep = async (): Promise<void> => {
    const failed = await model.keep();
    if (failed !== null) showOpenError(overlays, failed);
  };
  return (
    <>
      <h1 id={titleId} class={styles.title}>
        {t('handoff.receive.received', counts.total)}
      </h1>
      {!none && (
        <p class={styles.lead}>
          {t(counts.total === 1 ? 'handoff.receive.choose.one' : 'handoff.receive.choose.many')}
        </p>
      )}
      <div class={styles.listBox} ref={box} role="group" aria-label={t('handoff.receive.list')}>
        <FocusZone id="rows" layout="column" reveal={reveal} class={styles.rows}>
          {!none && counts.canKeep >= 2 && <AllRow model={model} counts={counts} />}
          {accounts.map((row, index) => (
            <div key={row.key} class={styles.rowSlot}>
              <ReceivedRow model={model} row={row} index={index} />
              {row.offer !== null && !row.kept && (
                <OfferBox model={model} row={row} offer={row.offer} index={index} />
              )}
            </div>
          ))}
        </FocusZone>
      </div>
      <FocusZone
        id="bottom"
        layout="row"
        rememberLast={false}
        defaultChild={none ? 'newcode' : 'keep'}
        next={{ up: lastStop }}
        class={styles.bottom}
      >
        {none ? (
          <>
            <div class={styles.slot}>
              <Button
                id="newcode"
                variant="primary"
                label={t('handoff.receive.newcode')}
                class={styles.action}
                onPress={() => model.newCode()}
              />
            </div>
            <div class={styles.slot}>
              <Button
                id="type"
                label={t('handoff.receive.type')}
                class={styles.action}
                onPress={() => model.typeDetails()}
              />
            </div>
          </>
        ) : (
          <>
            <div class={styles.slot}>
              <Button
                id="keep"
                variant="primary"
                label={button.label}
                loading={state.saving || button.waiting}
                disabled={button.reason !== undefined}
                class={styles.action}
                onPress={() => void keep()}
                {...(button.reason === undefined ? {} : { reason: button.reason })}
              />
            </div>
            {counts.noAnswer > 0 && (
              <div class={styles.slot}>
                <Button
                  id="checkagain"
                  label={t('handoff.receive.checkagain')}
                  class={styles.action}
                  onPress={() => model.checkAgain()}
                />
              </div>
            )}
          </>
        )}
      </FocusZone>
    </>
  );
}

function ReceiveView({ model }: ScreenProps<ReceiveModel>) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const { overlays } = useApp();
  const state = useStore(model.state);
  const stage = stageOf(state);
  useStageFocus(stage);
  /** Back: asks first once accounts came and some aren't kept; true when it asked. */
  const ask = (): boolean => {
    if (!model.asksBeforeLeaving()) return false;
    overlays.openDialog({
      labelledBy: `${LEAVE_ID}-title`,
      render: (close) => <LeaveDialog close={close} leave={() => model.leave()} />,
    });
    return true;
  };
  const list = state.phase === 'received';
  return (
    <div class={cx(styles.page, list && styles.listPage, mode === 'touch' && styles.touch)}>
      <FocusZone
        id="page"
        layout="column"
        defaultChild={ENTRY[stage]}
        onBack={ask}
        class={styles.zone}
      >
        {/* ‹ Back on every device (05 §4.3.1 frames); on TV Up from the first stop reaches it. */}
        <FocusZone id="top" layout="row" class={styles.top}>
          <Button
            id="back"
            label={t('handoff.receive.back')}
            icon="back"
            variant="ghost"
            onPress={() => {
              if (!ask()) model.leave();
            }}
          />
        </FocusZone>
        {state.phase === 'received' ? (
          <Received model={model} state={state} none={stage === 'none'} />
        ) : (
          <TheCode model={model} state={state} />
        )}
      </FocusZone>
    </div>
  );
}

/** The screen (a lazy chunk): `receiveFeature` registers it at `/receive`. */
export function receiveScreen(deps: ReceiveDeps): ScreenModule {
  return defineScreen({
    createModel: (ctx, params) => createReceiveModel(ctx, params, deps),
    View: ReceiveView,
  });
}
