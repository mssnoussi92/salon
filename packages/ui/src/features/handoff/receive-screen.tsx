// Receive from my phone (S04; US-05a; ADR-0012 §5, §8–§10; 05 §4.3.1, §4.16, §5.4): a lazy screen that the
// TV offers, and in the Android app a phone and a tablet (AND-03e, below). On the wall what to do, on the table what is awaited and the keys, by the receiver's
// phase:
// - the code: the wall has the code in two groups and the QR code in its window (no window without an
//   address); the table says what is awaited, the time left, and **Type it with the remote**, focused;
//   "Getting a code…" until there is one;
// - the code expired: "This code has expired" with **Get a new code** focused; the helper not
//   answering, or what came unreadable: why, on the wall, and what can be done, on the table;
// - the accounts received: the wall says how many, and names the focused row; on the table **All** from
//   two that can be kept, one row per account (a tick box, the nickname, the host partly hidden, the
//   result, the expiry, and under it what Keep does), each offer to replace an account that is out a
//   stop of its own, then the keys, **Keep ‹n› accounts** focused (it waits, focused, while a ticked row
//   is checked) and **Check again** once one didn't answer. The rows scroll, the keys stay. None can be
//   kept: **Get a new code** focused and **Type it with the remote**.
// A TV without any account keeps them without a press once every one has answered Active (J11; ADR-0012
// §8.1): the wall says so during the checks. A tick changed, Back, or one that needs a decision, and the
// list waits for Keep.
// Keys first (TV): Up from the keys reaches the last row, Down from the last row the keys; OK on a row
// ticks or unticks it. The same controls take a click or a tap; off the TV there is a ‹ Back.
// Touch has no wall: its words are on the page, the code large, and the main key is in the slot, but for
// Type the details instead, which isn't what one comes for. The QR code shows on a tablet and the Fold
// opened alone: a phone can't scan its own screen. The page scrolls, and the list waits for Keep, which
// can't be missed there; beside it, how many got no answer, with Check again. It says "this device" (./here.ts).
// Back asks "Leave without keeping them?" once accounts came and some aren't kept (05 §4.16),
// **Keep choosing** focused. A row never shows a user name or a password (US-10).
import { describeError, type ReceivedAccount, type ReceiveState } from '@salon/core/app';
import type { ReceivedCounts, ReplaceOffer } from '@salon/core/app';
import type { AppError } from '@salon/core/domain';
import type { FocusSource, FocusTarget } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { StatusBadge } from '../../components/badges.tsx';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { Dialog } from '../../components/overlays.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { TABLE_SCOPE } from '../../shell/header/header-model.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { SlotKey, WallSays } from '../../shell/stage/types.ts';
import { useStage, useTableSlot, useWall } from '../../shell/stage/use-stage.ts';
import type { Overlays, ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { errorWords } from '../errors/words.ts';
import { PageTop } from '../tracks/page-top.tsx';
import { placeWords, useIsPhone, type PlaceWords } from './here.ts';
import type { ReceiveDeps } from './receive-types.ts';
import { createReceiveModel, type ReceiveModel } from './receive-model.ts';
import { QrCode } from './receive-qr.tsx';
import {
  codeGroups,
  keepButton,
  noneCanBeKept,
  offerText,
  resultChip,
  rowExpiry,
  rowLine,
  rowSays,
  sendAddress,
  timeLeftOf,
} from './receive-words.ts';
import styles from './receive.module.css';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];
const { truncate, tabularNums, secondary } = UTILITY_CLASSES;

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

/** Where the focus goes when the stage changes under it (05 §4.3.1 "Focus (TV)"): the main key. */
const FOCUS: Readonly<Record<Stage, string>> = {
  code: 'type',
  expired: 'newcode',
  problem: 'bottom',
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
  const inSlot = useUiMode() === 'touch' && stage !== 'code';
  const shown = useRef(stage);
  useLayoutEffect(() => {
    if (shown.current === stage) return;
    shown.current = stage;
    engine.focus(inSlot ? `${TABLE_SCOPE}/slot` : scoped(FOCUS[stage]));
  }, [stage, inSlot, engine, scoped]);
}

/** What this device calls itself. */
const useSay = (): PlaceWords => placeWords(useUiMode(), useTranslator());

function LeaveDialog(props: { readonly close: () => void; readonly leave: () => void }) {
  const { t } = useTranslator();
  const say = useSay();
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
      <p class={styles.dialogText}>{say('leave.sentence')}</p>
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

/** What the wall says; on touch, which has none, the page says it. */
function Says({ says, children }: { readonly says: WallSays; children?: ComponentChildren }) {
  useWall(says);
  if (useUiMode() !== 'touch') return null;
  return (
    <div class={styles.said}>
      <h2 class={cx(styles.saidTitle, says.size === 'code' && styles.saidHow)}>{says.title}</h2>
      {says.size === 'code' && <p class={cx(styles.saidCode, tabularNums)}>{says.code}</p>}
      {says.sentence !== undefined && <p class={styles.saidLine}>{says.sentence}</p>}
      {typeof says.facts === 'string' && <p class={styles.saidLine}>{says.facts}</p>}
      {children}
    </div>
  );
}

/** "9 min left": it alone is drawn each second. */
function TimeLeft({ model }: { readonly model: ReceiveModel }) {
  const translator = useTranslator();
  const text = timeLeftOf(useStore(model.secondsLeft), translator);
  return <span class={cx(styles.left, tabularNums)}>{text}</span>;
}

/** A key of the table, or of the slot on touch. */
type Key = Pick<SlotKey, 'id' | 'label' | 'onPress' | 'disabled'> & { readonly icon: IconName };

/**
 * The keys at the table's foot: `main`, in the slot on touch, then the others. `why`: what the others are
 * for, in a line before them; they then stay in sight beside the slot, over the page that scrolls.
 */
function Keys(props: {
  readonly main?: Key;
  readonly others: readonly Key[];
  readonly up?: string;
  readonly why?: string;
}) {
  const { main, others, up, why } = props;
  const inSlot = useUiMode() === 'touch' && main !== undefined;
  useTableSlot(inSlot ? { main } : null);
  const onPage = inSlot ? undefined : main;
  const keys = onPage === undefined ? others : [onPage, ...others];
  return (
    <FocusZone
      id="bottom"
      layout="row"
      rememberLast={false}
      {...(keys[0] === undefined ? {} : { defaultChild: keys[0].id })}
      {...(up === undefined ? {} : { next: { up } })}
      class={cx(styles.keys, why !== undefined && styles.inSight)}
    >
      {why !== undefined && <p class={styles.inSightWhy}>{why}</p>}
      {keys.map((key) => (
        <Button key={key.id} {...key} variant={key === onPage ? 'primary' : 'secondary'} />
      ))}
    </FocusZone>
  );
}

/** The keys that ask for another code, or type the details here. */
function useKeys(model: ReceiveModel): Readonly<Record<'type' | 'newcode' | 'retry', Key>> {
  const { t } = useTranslator();
  const tv = useUiMode() === 'tv';
  return {
    type: {
      id: 'type',
      icon: 'edit',
      label: t(tv ? 'handoff.receive.type.tv' : 'handoff.receive.type'),
      onPress: () => model.typeDetails(),
    },
    newcode: {
      id: 'newcode',
      icon: 'refresh',
      label: t('handoff.receive.newcode'),
      onPress: () => model.newCode(),
    },
    retry: {
      id: 'retry',
      icon: 'refresh',
      label: t('handoff.receive.retry'),
      onPress: () => model.retry(),
    },
  };
}

/** The code, on the wall and in its window, and what is awaited, on the table. */
function CodeStage(props: {
  readonly model: ReceiveModel;
  readonly code: string | null;
  /** It took the place of one that nothing came on, by itself. */
  readonly renewed: boolean;
}) {
  const { t } = useTranslator();
  const say = useSay();
  const mode = useUiMode();
  const touch = mode === 'touch';
  const phone = useIsPhone(mode);
  const { model, code, renewed } = props;
  const tailnet = useStore(model.tailnet);
  const { type } = useKeys(model);
  const address = code === null || (touch && phone) ? null : sendAddress(tailnet, code);
  let how = t(address === null ? 'handoff.receive.enter' : 'handoff.receive.scan');
  if (import.meta.env.SALON_ANDROID && touch) how = t('handoff.here.enter', phone);
  const [opening, qr] = [say('title'), say('qr')];
  const anew =
    import.meta.env.SALON_ANDROID && touch && renewed ? t('handoff.here.renewed') : undefined;
  // One object per code: the wall is said again, and its window drawn, only when it changes.
  const says = useMemo<WallSays>(() => {
    if (code === null) return { size: 1, title: opening };
    return {
      size: 'code',
      title: how,
      code: codeGroups(code).join(' '),
      ...(anew === undefined ? {} : { sentence: anew }),
      ...(address === null
        ? {}
        : {
            window: {
              kind: 'qr',
              code: <QrCode text={address} />,
              label: qr,
            },
          }),
    };
  }, [opening, how, qr, code, address, anew]);
  return (
    <>
      <Says says={says} />
      {code === null ? (
        <div class={styles.await}>
          <LoadingLine text={t('handoff.receive.opening')} />
        </div>
      ) : (
        <p class={styles.await}>
          <Icon name="phone" />
          <span class={styles.awaited}>{say('waiting')}</span>
          <TimeLeft model={model} />
        </p>
      )}
      {touch ? <Keys others={[type]} /> : <Keys main={type} others={[]} />}
      {touch && address !== null && (
        <div class={styles.saidQr}>
          <div class={styles.qrBox} role="img" aria-label={qr}>
            <QrCode text={address} />
          </div>
          {import.meta.env.SALON_ANDROID && <p class={styles.saidLine}>{t('handoff.here.scan')}</p>}
        </div>
      )}
    </>
  );
}

/** The code expired; the helper not answering; what came can't be read: why, and what can be done. */
function NoCode(props: { readonly model: ReceiveModel; readonly state: ReceiveState }) {
  const { t } = useTranslator();
  const say = useSay();
  const tv = useUiMode() === 'tv';
  const { model, state } = props;
  const { type, newcode, retry } = useKeys(model);
  let says: WallSays;
  if (state.phase === 'unavailable') {
    says = {
      size: 1,
      title: t('handoff.receive.unavailable'),
      sentence: t('handoff.receive.unavailable.sentence'),
      facts: describeError(state.error, { tv }).details,
      window: { kind: 'icon', icon: 'server' },
    };
  } else if (state.phase === 'expired') {
    says = {
      size: 1,
      title: t('handoff.receive.expired'),
      sentence: t('handoff.receive.expired.sentence'),
      window: { kind: 'icon', icon: 'clock' },
    };
  } else {
    says = {
      size: 1,
      title: say('unreadable'),
      sentence: t('handoff.receive.unreadable.sentence'),
      window: { kind: 'icon', icon: 'alert' },
    };
  }
  return (
    <>
      <Says says={says} />
      <Keys main={state.phase === 'unavailable' ? retry : newcode} others={[type]} />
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
  const say = useSay();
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
        <span class={cx(styles.host, secondary, truncate)} dir="ltr">
          {row.maskedHost}
        </span>
        <span class={styles.result}>
          {chip === null ? (
            <span class={cx(styles.checking, secondary)}>
              {t('handoff.receive.result.checking')}
            </span>
          ) : (
            <StatusBadge {...chip} />
          )}
        </span>
        <span class={cx(styles.expiry, secondary, tabularNums)}>
          {typeof expiry === 'string' && expiry}
          {expiry !== null && typeof expiry !== 'string' && <StatusBadge {...expiry} />}
        </span>
        <span class={cx(styles.line, secondary)}>{rowLine(row, translator, say)}</span>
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

/** What the wall says under the count: the focused account, or what to do while the keys have the focus. */
function useSaid(
  accounts: readonly ReceivedAccount[],
  none: boolean,
  byItself: boolean,
): string | undefined {
  const translator = useTranslator();
  const say = useSay();
  // A finger shows no focus, and its words stand over the rows: they don't change under it.
  const keys = useUiMode() !== 'touch';
  const { engine, scoped } = useFocusEngine();
  const at = useStore(engine.focused)?.id;
  const on = accounts.find((_, i) => at === scoped(rowId(i)) || at === scoped(offerId(i)));
  if (keys && on !== undefined) return rowSays(on, translator);
  if (none) return undefined;
  const one = accounts.length === 1;
  if (byItself) {
    return translator.t(one ? 'handoff.receive.itself.one' : 'handoff.receive.itself.many');
  }
  return say(one ? 'choose.one' : 'choose.many');
}

/** The accounts received: the rows on the table, the keys at its foot, which stay. */
function Received(props: {
  readonly model: ReceiveModel;
  readonly state: Extract<ReceiveState, { phase: 'received' }>;
  readonly none: boolean;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const mode = useUiMode();
  const touch = mode === 'touch';
  const { overlays } = useApp();
  const { model, state, none } = props;
  const { accounts, counts } = state;
  const keys = useKeys(model);
  // The TV's own (J11): after a change of the interface mode, the list waits for Keep.
  const byItself = state.byItself && mode === 'tv';
  const said = useSaid(accounts, none, byItself);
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
    if (source === 'pointer' || touch) return;
    const node = box.current?.querySelector(`[data-focus-id="${at.id}"]`);
    if (node instanceof HTMLElement && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest' });
    }
  };
  const say = (failed: AppError | null): void => {
    if (failed !== null) showOpenError(overlays, failed);
  };
  const keep = (): void => void model.keep().then(say);
  const wait = state.saving || button.waiting;
  const again: Key = {
    id: 'checkagain',
    icon: 'refresh',
    label: t('handoff.receive.checkagain'),
    onPress: () => model.checkAgain(),
  };
  const ready = byItself && !state.saving && counts.answered === counts.total;
  useEffect(() => {
    if (ready) void model.keepByItself().then(say);
  }, [ready, model]);
  return (
    <>
      <Says
        says={{
          size: 1,
          title: t('handoff.receive.received', counts.total),
          ...(said === undefined ? {} : { facts: said }),
        }}
      />
      <div class={styles.listBox} ref={box} role="group" aria-label={t('handoff.receive.list')}>
        <FocusZone id="rows" layout="column" reveal={reveal} class={styles.rows}>
          {!none && counts.canKeep >= 2 && <AllRow model={model} counts={counts} />}
          {accounts.map((row, index) => (
            <div key={row.key}>
              <ReceivedRow model={model} row={row} index={index} />
              {row.offer !== null && !row.kept && (
                <OfferBox model={model} row={row} offer={row.offer} index={index} />
              )}
            </div>
          ))}
        </FocusZone>
      </div>
      {none && <Keys main={keys.newcode} others={[keys.type]} up={lastStop} />}
      {!none && touch && (
        <>
          {button.reason !== undefined && <p class={styles.why}>{button.reason}</p>}
          <Keys
            main={{
              id: 'keep',
              icon: 'check',
              label: button.label,
              disabled: wait || button.reason !== undefined,
              onPress: keep,
            }}
            others={counts.noAnswer > 0 ? [again] : []}
            up={lastStop}
            {...(import.meta.env.SALON_ANDROID && counts.noAnswer > 0
              ? { why: t('handoff.here.unanswered', counts.noAnswer) }
              : {})}
          />
        </>
      )}
      {!none && !touch && (
        <FocusZone
          id="bottom"
          layout="row"
          rememberLast={false}
          defaultChild="keep"
          next={{ up: lastStop }}
          class={styles.keys}
        >
          <div>
            <Button
              id="keep"
              variant="primary"
              label={button.label}
              loading={wait}
              disabled={button.reason !== undefined}
              onPress={keep}
              {...(button.reason === undefined ? {} : { reason: button.reason })}
            />
          </div>
          {counts.noAnswer > 0 && <Button {...again} />}
        </FocusZone>
      )}
    </>
  );
}

function ReceiveView({ model }: ScreenProps<ReceiveModel>) {
  const { t } = useTranslator();
  const say = useSay();
  const mode = useUiMode();
  const { overlays } = useApp();
  const state = useStore(model.state);
  const stage = stageOf(state);
  useStageFocus(stage);
  /** Back: asks first once accounts came and some aren't kept; true when it asked. */
  const ask = (): boolean => {
    if (!model.asksBeforeLeaving()) return false;
    // Being saved: too late to say that they won't be. The app leaves by itself in a moment.
    if (state.phase === 'received' && state.saving) return true;
    model.waitForKeep();
    overlays.openDialog({
      labelledBy: `${LEAVE_ID}-title`,
      render: (close) => <LeaveDialog close={close} leave={() => model.leave()} />,
    });
    return true;
  };
  const received = state.phase === 'received';
  useStage({ tableTop: received ? 376 : 768 });
  const goBack = (): void => {
    if (!ask()) model.leave();
  };
  return (
    <section
      class={cx(styles.page, received && mode !== 'touch' && styles.listPage)}
      aria-label={say('title')}
    >
      <FocusZone id="page" layout="column" defaultChild="bottom" onBack={ask} class={styles.zone}>
        {mode === 'touch' && <PageTop mode={mode} title={say('title')} onBack={goBack} inside />}
        {mode === 'desktop' && (
          <div class={styles.back}>
            <Button
              id="back"
              label={t('handoff.receive.back')}
              icon="back"
              variant="ghost"
              onPress={goBack}
            />
          </div>
        )}
        {received && <Received model={model} state={state} none={stage === 'none'} />}
        {stage === 'code' && (
          <CodeStage
            model={model}
            code={state.phase === 'waiting' ? state.code : null}
            renewed={state.phase === 'waiting' && state.renewed === true}
          />
        )}
        {(stage === 'expired' || stage === 'problem') && <NoCode model={model} state={state} />}
      </FocusZone>
    </section>
  );
}

/** The screen (a lazy chunk): `receiveFeature` registers it at `/receive`. */
export function receiveScreen(deps: ReceiveDeps): ScreenModule {
  return defineScreen({
    createModel: (ctx, params) => createReceiveModel(ctx, params, deps),
    View: ReceiveView,
  });
}
