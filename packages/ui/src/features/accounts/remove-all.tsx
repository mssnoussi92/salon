// Remove all accounts from this device (US-10; PRD US-10 AC3, US-53 AC1, SET-04; 05 §4.12 "Data and
// privacy", §4.15.2 "Accounts, all removed: Goes to Welcome (S01)", §4.16's rule "Destructive
// action never focused first"): the confirmation that says what goes and what stays, with
// **Cancel** focused. What follows it is `removeAllAccounts` (accounts-model.ts): the root's
// `SavedAccounts.removeAll` (CORE-11a), a toast, then Welcome on a new stack.
// The Accounts manager offers it at the foot of its list (05 places it in Settings → Data and
// privacy, US-53, and nowhere in the manager; with no Sign out since US-06, the manager is where
// the household looks for it now). The seam for US-53: its Data and privacy row opens the same
// dialog, `confirmRemoveAll(ctx.overlays, () => removeAllAccounts(ctx, deps)…)`, once it exports
// `removeAllAccounts` (module-private until a second caller needs it).
import { Dialog } from '../../components/overlays.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import type { Overlays } from '../../shell/types.ts';
import styles from './accounts.module.css';

const DIALOG_ID = 'accounts-remove-all';

function RemoveAllDialog(props: { readonly cancel: () => void; readonly confirm: () => void }) {
  const { t } = useTranslator();
  return (
    <Dialog
      id={DIALOG_ID}
      titleId={`${DIALOG_ID}-title`}
      title={t('accounts.clear.title')}
      safe={`${DIALOG_ID}.cancel`}
      actions={[
        { id: `${DIALOG_ID}.cancel`, label: t('accounts.clear.cancel'), onPress: props.cancel },
        {
          id: `${DIALOG_ID}.confirm`,
          label: t('accounts.clear.confirm'),
          variant: 'destructive',
          onPress: props.confirm,
        },
      ]}
    >
      <p class={styles.dialogText}>{t('accounts.clear.lost')}</p>
      <p class={styles.dialogText}>{t('accounts.clear.kept')}</p>
    </Dialog>
  );
}

/**
 * Asks first (05 §4.16: Cancel focused, Back cancels); `confirm` runs once the household chose
 * **Remove all**, after the dialog closed.
 */
export function confirmRemoveAll(overlays: Overlays, confirm: () => void): void {
  overlays.openDialog({
    labelledBy: `${DIALOG_ID}-title`,
    render: (close) => (
      <RemoveAllDialog
        cancel={close}
        confirm={() => {
          close();
          confirm();
        }}
      />
    ),
  });
}
