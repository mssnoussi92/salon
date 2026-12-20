// "Open in another app" (US-45d; PRD US-45 AC1, AC2, AC4, AC5, SEC-04; 05 §4.8, §4.11, §4.14.2,
// §4.16): a browser on an Android phone or tablet hands the item's stream to a video player such
// as VLC (the platform's `intent:` URL, platform-web/external).
// - The warning first, the one Copy stream link shows (`afterWarning`: the stream's address holds
//   the account's password; "Don't show this again" holds for both).
// - Then this dialog, opened within the same press: the other app is asked for at once, and again
//   on each Try again, always from the user's tap (Chrome opens another app only then). `open` is
//   the controller's `openExternally`, which lets Salon's stream go first (PLY-13).
//   - "Opening it in another app…" with a spinner while the page waits (about 2 s);
//   - the other app came to the front (`opened`): the dialog closes by itself;
//   - nothing seen (`unknown`): "If nothing opened, install a video player such as VLC, then try
//     again." (US-45 AC1's hint) with **Try again** · Close;
//   - it couldn't (`failed`: no link, or the tap's activation was gone): the words say so, with
//     **Try again** · Close.
//   The line under it says another app doesn't update the resume point (US-45 AC5). The stream's
//   address never reaches this dialog: the platform hands it to the browser alone.
// Keys: the actions; Back is Close. The dialog keeps one width while its words change.
import type { ExternalOutcome } from '@salon/core/ports';
import { useEffect, useState } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import type { PanelAction } from '../../components/feedback.tsx';
import { Dialog } from '../../components/overlays.tsx';
import { Spinner } from '../../components/spinner.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import type { Overlays } from '../../shell/types.ts';
import { afterWarning, type WarnedSpec } from './stream-link.tsx';
import styles from './stream-link.module.css';

/** The dialog's focus ID; its actions' are `<id>.<name>`, its title's `<id>-title`. */
const APP_ID = 'open-app';
const APP_TITLE = `${APP_ID}-title`;

export interface OpenInAppSpec extends WarnedSpec {
  /**
   * Hands the item to another app now: `openExternally(kind, ctx)`, which lets the account's
   * stream go first (PLY-13). Called once per open, and again on Try again.
   */
  readonly open: () => Promise<ExternalOutcome>;
}

/** What the dialog shows: the wait, the hint, or why it couldn't. */
type AppState = 'opening' | 'unknown' | 'failed';

function AppDialog(props: { readonly spec: OpenInAppSpec; readonly close: () => void }) {
  const { t } = useTranslator();
  const { spec, close } = props;
  const [state, setState] = useState<AppState>('opening');
  const [tries, setTries] = useState(0);

  // The other app, asked for now; a newer try or a close drops an older answer.
  useEffect(() => {
    let open = true;
    setState('opening');
    spec.open().then(
      (outcome) => {
        if (!open) return;
        if (outcome.result === 'opened') close();
        else setState(outcome.result === 'unknown' ? 'unknown' : 'failed');
      },
      () => {
        if (open) setState('failed');
      },
    );
    return () => {
      open = false;
    };
  }, [spec, close, tries]);

  // Both actions from the start, so their order never changes under the keys; Try again waits
  // while the other app is being asked for.
  const actions: readonly PanelAction[] = [
    {
      id: `${APP_ID}.retry`,
      label: t('link.retry'),
      icon: 'refresh',
      variant: 'primary',
      onPress: () => {
        if (state !== 'opening') setTries((n) => n + 1);
      },
    },
    { id: `${APP_ID}.close`, label: t('link.close'), onPress: close },
  ];
  return (
    <Dialog
      id={APP_ID}
      titleId={APP_TITLE}
      title={t('link.app')}
      safe={`${APP_ID}.close`}
      actions={actions}
    >
      <div
        class={cx(styles.content, styles.linkContent)}
        aria-busy={state === 'opening' ? 'true' : undefined}
      >
        <p class={styles.item} dir="auto">
          {spec.title}
        </p>
        {state === 'failed' ? (
          <p class={styles.failed} role="alert">
            <Icon name="alert" />
            <span class={styles.failedText}>{t('link.app.failed')}</span>
          </p>
        ) : (
          <p class={styles.status} role="status">
            {state === 'opening' ? (
              <Spinner size="inline" delayed={false} />
            ) : (
              <Icon name="external-app" />
            )}
            <span class={styles.statusText}>
              {t(state === 'opening' ? 'link.app.opening' : 'link.app.hint')}
            </span>
          </p>
        )}
        <p class={styles.note}>
          <Icon name="info" />
          <span class={styles.noteText}>{t('link.resume')}</span>
        </p>
      </div>
    </Dialog>
  );
}

/**
 * Opens "Open in another app": the warning while it is due on this device, then the dialog that
 * hands the item over. The focus goes back to what opened it when the last dialog closes.
 */
export function openInApp(overlays: Overlays, spec: OpenInAppSpec): void {
  afterWarning(overlays, spec, () => {
    overlays.openDialog({
      labelledBy: APP_TITLE,
      render: (close) => <AppDialog spec={spec} close={close} />,
    });
  });
}
