// "Copy stream link" (US-45a; PRD US-45 AC3–AC5, SEC-04; 05 §4.8, §4.14.2, §4.16; ADR-0013): the
// item's link in a read-only field the user selects and copies with Ctrl+C. There is no Clipboard
// API on plain HTTP (AGENTS.md rule 6), so nothing copies for the user: **Select all** puts the
// focus in the field with the whole link selected.
// - The warning first (05 §4.16 "Stream-link warning"): the link holds the account's password, and
//   another app playing it uses the account's connection. **Continue** · Cancel, and "Don't show
//   this again", kept for the device (link-warning.ts). Back is Cancel.
// - Then the link dialog: the link is asked for now, at each open and each Try again, never kept
//   (`resolve`: the controller's `openExternally('copy-link')`, which lets the stream go first,
//   PLY-13). It lives in this dialog's state while it is open and goes with it: never logged,
//   stored, put in a route, a toast or Details (03 §6.6; lint `salon/no-raw-stream-url-log`).
//   A skeleton holds the field's place meanwhile, so nothing jumps. **Select all** · Close.
// - Keys: the actions first; Up reaches the field (OK on it selects it all) and the check box. The
//   mouse and a finger: a click or a tap in the field selects it all too.
// "Open in another app" (US-45d, ./open-in-app.tsx) shows the same warning first (`afterWarning`).
import type { ExternalOutcome, PlaybackSource } from '@salon/core/ports';
import { useEffect, useRef, useState } from 'preact/hooks';
import { cx, useControl } from '../../components/control.ts';
import { Dialog } from '../../components/overlays.tsx';
import { Skeleton } from '../../components/spinner.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import type { Overlays } from '../../shell/types.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import type { LinkWarning } from './link-warning.ts';
import styles from './stream-link.module.css';

/** The kit's look of a control: the ring, the TV fill, hover and press (UI-02a). */
const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

/** The two dialogs' focus IDs; their actions' are `<id>.<name>`, their titles' `<id>-title`. */
const WARNING_ID = 'link-warning';
const LINK_ID = 'stream-link';
const WARNING_TITLE = `${WARNING_ID}-title`;
const LINK_TITLE = `${LINK_ID}-title`;

/** What the warning step needs, before the link and before another app (US-45d). */
export interface WarnedSpec {
  /** The item's name (provider text), under the second dialog's title. */
  readonly title: string;
  /** "Don't show this again" (US-45 AC4): one per app. */
  readonly warning: LinkWarning;
  /** Epoch ms, for the dismissal's record. */
  readonly now: () => number;
}

export interface StreamLinkSpec extends WarnedSpec {
  /**
   * Asks for the link now, never from a copy: `openExternally('copy-link', ctx)`, which lets the
   * account's stream go first (PLY-13). Called once per open, and again on Try again.
   */
  readonly resolve: () => Promise<ExternalOutcome>;
}

/** The warning's check box (05 §4.16 "check box "Don't show this again""). */
function CheckBox(props: {
  readonly id: string;
  readonly label: string;
  readonly ticked: boolean;
  readonly onToggle: (ticked: boolean) => void;
}) {
  const { ticked } = props;
  const ref = useControl(props.id, undefined);
  return (
    <button
      ref={ref}
      type="button"
      role="checkbox"
      aria-checked={ticked ? 'true' : 'false'}
      class={cx(styles.check, ...CONTROL)}
      onClick={() => props.onToggle(!ticked)}
    >
      <Icon name={ticked ? 'tick-box-on' : 'tick-box-off'} />
      <span class={styles.checkLabel}>{props.label}</span>
    </button>
  );
}

function WarningDialog(props: {
  readonly go: (again: boolean) => void;
  readonly cancel: () => void;
}) {
  const { t } = useTranslator();
  const [off, setOff] = useState(false);
  const go = `${WARNING_ID}.continue`;
  return (
    <Dialog
      id={WARNING_ID}
      titleId={WARNING_TITLE}
      title={t('link.warning.title')}
      safe={go}
      actions={[
        {
          id: go,
          label: t('link.warning.continue'),
          variant: 'primary',
          onPress: () => props.go(off),
        },
        { id: `${WARNING_ID}.cancel`, label: t('link.warning.cancel'), onPress: props.cancel },
      ]}
    >
      <div class={styles.content}>
        <p class={styles.warningIcon} aria-hidden="true">
          <Icon name="lock" size="feature" />
        </p>
        <p class={styles.sentence}>{t('link.warning.sentence')}</p>
        <div class={styles.checkLine}>
          <CheckBox
            id={`${WARNING_ID}.again`}
            label={t('link.warning.again')}
            ticked={off}
            onToggle={setOff}
          />
        </div>
      </div>
    </Dialog>
  );
}

/**
 * The link, read-only, left to right in every language. The box is the focus item and carries the
 * ring (a `<textarea>` draws no pseudo-element); the text is in the `<textarea>` inside it, where
 * the selection and the DOM focus go, so Ctrl+C copies it (the kit's TextField has the same two
 * parts). OK on the box, a click or a tap selects it all.
 */
function LinkField(props: {
  readonly id: string;
  readonly source: PlaybackSource;
  readonly label: string;
  readonly field: { current: HTMLTextAreaElement | null };
  readonly select: () => void;
}) {
  const { select, field } = props;
  const ref = useFocusItem(props.id, {
    // Above the actions, though it comes once the link does (after them).
    order: -1,
    onAction: (event) => {
      if (event.action !== 'ok') return undefined;
      if (event.phase === 'down') select();
      return true;
    },
  });
  return (
    <div ref={ref} class={cx(styles.box, FOCUS_RING_CLASSES.ring)} tabIndex={-1} onClick={select}>
      <textarea
        ref={(element) => {
          field.current = element;
        }}
        class={styles.field}
        value={props.source.url}
        readOnly
        rows={3}
        dir="ltr"
        spellcheck={false}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        aria-label={props.label}
      />
    </div>
  );
}

/** What the link dialog shows: the field's skeleton, the link, or why there is none. */
type LinkState =
  | { readonly s: 'loading' }
  | { readonly s: 'ready'; readonly source: PlaybackSource }
  | { readonly s: 'failed' };

function LinkDialog(props: { readonly spec: StreamLinkSpec; readonly close: () => void }) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const { spec } = props;
  const [state, setState] = useState<LinkState>({ s: 'loading' });
  const [selected, setSelected] = useState(false);
  const [tries, setTries] = useState(0);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const fieldId = `${LINK_ID}.field`;

  // The link, asked for now (never cached); a newer try or a close drops an older answer.
  useEffect(() => {
    let open = true;
    setState({ s: 'loading' });
    setSelected(false);
    spec.resolve().then(
      (outcome) => {
        if (!open) return;
        setState(
          outcome.result === 'show-link' ? { s: 'ready', source: outcome.source } : { s: 'failed' },
        );
      },
      () => {
        if (open) setState({ s: 'failed' });
      },
    );
    return () => {
      open = false;
    };
  }, [spec, tries]);

  const select = (): void => {
    const element = field.current;
    if (element === null) return;
    // The engine's focus (and its ring) to the field's box, the DOM's into the text with all of it
    // selected, so Ctrl+C copies it.
    engine.focus(scoped(fieldId));
    element.focus({ preventScroll: true });
    element.select();
    setSelected(true);
  };

  const main =
    state.s === 'failed'
      ? {
          id: `${LINK_ID}.main`,
          label: t('link.retry'),
          icon: 'refresh' as const,
          onPress: () => setTries((n) => n + 1),
        }
      : {
          id: `${LINK_ID}.main`,
          label: t('link.select'),
          icon: 'copy' as const,
          onPress: () => {
            if (state.s === 'ready') select();
          },
        };
  return (
    <Dialog
      id={LINK_ID}
      titleId={LINK_TITLE}
      title={t('link.title')}
      safe={main.id}
      actions={[
        { ...main, variant: 'primary' },
        { id: `${LINK_ID}.close`, label: t('link.close'), onPress: props.close },
      ]}
    >
      <div
        class={cx(styles.content, styles.linkContent)}
        aria-busy={state.s === 'loading' ? 'true' : undefined}
      >
        <p class={styles.item} dir="auto">
          {spec.title}
        </p>
        {state.s === 'failed' ? (
          <p class={styles.failed} role="alert">
            <Icon name="alert" />
            <span class={styles.failedText}>{t('link.failed')}</span>
          </p>
        ) : (
          <>
            <p class={styles.sentence} role="status">
              {t(selected ? 'link.selected' : 'link.how')}
            </p>
            {state.s === 'ready' ? (
              <LinkField
                id={fieldId}
                source={state.source}
                label={t('link.title')}
                field={field}
                select={select}
              />
            ) : (
              <span class={styles.fieldSkeleton}>
                <Skeleton />
              </span>
            )}
            <p class={styles.note}>
              <Icon name="info" />
              <span class={styles.noteText}>{t('link.resume')}</span>
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}

/**
 * The warning while it is due on this device (US-45 AC4, SEC-04), then `next`, which opens the
 * second dialog within the same press (Continue): another app opens from the user's tap only
 * (US-45d). Cancel and Back end the flow.
 */
export function afterWarning(overlays: Overlays, spec: WarnedSpec, next: () => void): void {
  if (!spec.warning.due()) {
    next();
    return;
  }
  overlays.openDialog({
    labelledBy: WARNING_TITLE,
    render: (close) => (
      <WarningDialog
        cancel={close}
        go={(again) => {
          if (again) spec.warning.dismiss(spec.now());
          close();
          next();
        }}
      />
    ),
  });
}

/**
 * Opens "Copy stream link": the warning while it is due on this device, then the link. The focus
 * goes back to what opened it when the last dialog closes.
 */
export function openStreamLink(overlays: Overlays, spec: StreamLinkSpec): void {
  afterWarning(overlays, spec, () => {
    overlays.openDialog({
      labelledBy: LINK_TITLE,
      render: (close) => <LinkDialog spec={spec} close={close} />,
    });
  });
}
