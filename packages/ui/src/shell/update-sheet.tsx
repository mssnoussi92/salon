// What "Update available" opens (CORE-13; US-62 AC4; UI-13b b8; 05 §4.5 item 5, §4.16), a lazy chunk:
// Reload now, or Not now, which hides the line until a later read finds another build.
import { SideSheet } from '../components/side-sheet.tsx';
import { useTranslator } from '../i18n/use-translator.ts';
import type { AppContext, ShellUpdates } from './types.ts';

const ID = 'update';
const TITLE_ID = `${ID}-title`;

function UpdateSheet(props: { readonly updates: ShellUpdates; readonly close: () => void }) {
  const { t } = useTranslator();
  const { updates, close } = props;
  return (
    <SideSheet
      id={ID}
      titleId={TITLE_ID}
      title={t('shell.update.text')}
      groups={[
        {
          id: 'actions',
          rows: [
            {
              id: 'reload',
              icon: 'refresh',
              label: t('shell.update.reload'),
              onPress: () => updates.reload(),
            },
            {
              id: 'later',
              icon: 'close',
              label: t('shell.update.later'),
              onPress: () => {
                close();
                updates.dismiss();
              },
            },
          ],
        },
      ]}
      onClose={close}
    />
  );
}

export function openUpdateSheet({ overlays }: AppContext, updates: ShellUpdates): void {
  overlays.openDialog({
    labelledBy: TITLE_ID,
    render: (close) => <UpdateSheet updates={updates} close={close} />,
  });
}
