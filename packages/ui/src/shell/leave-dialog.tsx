// "Leave Salon?" (US-12 AC3; ADR-0006 §4 step 4; 05 §4.16, §5.2 row 10): Back at the bottom of
// the stack (Home, or Welcome with no account). The kit's Dialog, Stay focused; Back closes it, as
// Stay does (the overlay step of the chain). Leave goes through the platform's exit: on the web the
// input source steps back past its history trap. When Salon is the tab's first page there is no
// page to go back to: the device's next Back leaves instead, and a toast says so.
import { Dialog } from '../components/overlays.tsx';
import { useTranslator } from '../i18n/use-translator.ts';
import type { I18n } from '../i18n/types.ts';
import type { Overlays } from './types.ts';

/** The dialog's title, for `aria-labelledby`. */
const TITLE_ID = 'shell-leave-title';

function LeaveDialog(props: { readonly stay: () => void; readonly leave: () => void }) {
  const { t } = useTranslator();
  return (
    <Dialog
      id="shell-leave"
      titleId={TITLE_ID}
      title={t('shell.leave.title')}
      safe="shell-leave.stay"
      actions={[
        { id: 'shell-leave.stay', label: t('shell.leave.stay'), onPress: props.stay },
        { id: 'shell-leave.go', label: t('shell.leave.go'), onPress: props.leave },
      ]}
    />
  );
}

/**
 * Opens "Leave Salon?". `exit` is the platform's (true: the page is going); without one, Leave only
 * closes the dialog.
 */
export function openLeaveDialog(
  overlays: Overlays,
  i18n: I18n,
  exit: (() => boolean) | undefined,
): void {
  overlays.openDialog({
    labelledBy: TITLE_ID,
    render: (close) => (
      <LeaveDialog
        stay={close}
        leave={() => {
          close();
          if (exit?.() === false) {
            overlays.showToast({ text: i18n.translator.get().t('shell.leave.again') });
          }
        }}
      />
    ),
  });
}
