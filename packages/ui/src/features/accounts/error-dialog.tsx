// An account action that failed (US-06, US-07; 05 §4.14.1 "Dialog"): the error table's title and
// sentence (US-51a), Details with the code and the operation, and OK. The Accounts manager's and
// the account switcher's: a switch, a rename or a deletion that didn't happen says why; and
// Settings → Data and privacy's (US-53): a clear, a removal or a reset that didn't happen.
import { describeError } from '@salon/core/app';
import type { AppError } from '@salon/core/domain';
import { Dialog } from '../../components/overlays.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import type { Overlays } from '../../shell/types.ts';
import { errorWords } from '../errors/words.ts';
import styles from './accounts.module.css';

const ERROR_ID = 'accounts-error';

function ErrorDialog(props: { readonly error: AppError; readonly close: () => void }) {
  const translator = useTranslator();
  const tv = useUiMode() === 'tv';
  const description = describeError(props.error, { tv });
  const words = errorWords(description, translator);
  return (
    <Dialog
      id={ERROR_ID}
      titleId={`${ERROR_ID}-title`}
      title={words.title}
      actions={[
        { id: `${ERROR_ID}.ok`, label: translator.t('accounts.error.ok'), onPress: props.close },
      ]}
    >
      <p class={styles.dialogText}>{words.sentence}</p>
      <p class={styles.details}>{description.details}</p>
    </Dialog>
  );
}

/**
 * Shows `error` in a dialog closed with OK; nothing when the action went through (null).
 * `onClose`: what follows once it closes, with OK or Back (Settings' failed reset reloads, US-53).
 */
export function showError(overlays: Overlays, error: AppError | null, onClose?: () => void): void {
  if (error === null) return;
  overlays.openDialog({
    labelledBy: `${ERROR_ID}-title`,
    render: (close) => <ErrorDialog error={error} close={close} />,
    ...(onClose === undefined ? {} : { onClose }),
  });
}
