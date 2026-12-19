// "Salon can't start" (03 §6.4 "Worker can't start"; WSK-01): the data worker failed to load or
// to boot, so nothing can reach the provider. The kit's ErrorPanel in a dialog, with Reload: there
// is no automatic restart and no main-thread runtime to fall back to (ADR-0008 §5, OD-08).
import { ErrorPanel, useTranslator, type Overlays } from '@salon/ui';

/** The dialog's title ID, for `aria-labelledby`. */
const TITLE_ID = 'start-failed';

function StartFailure({ onReload }: { readonly onReload: () => void }) {
  const { t } = useTranslator();
  return (
    <div id={TITLE_ID}>
      <ErrorPanel
        id="start"
        title={t('shell.start.failed')}
        sentence={t('shell.start.failed.sentence')}
        actions={[{ id: 'reload', label: t('shell.start.reload'), onPress: onReload }]}
      />
    </div>
  );
}

/** Opens the dialog on top of whatever shows; Back closes it, nothing else does. */
export function showStartFailure(overlays: Overlays, reload: () => void): void {
  overlays.openDialog({
    labelledBy: TITLE_ID,
    render: () => <StartFailure onReload={reload} />,
  });
}
