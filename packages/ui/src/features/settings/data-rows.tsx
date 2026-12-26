// Settings → Data and privacy's rows and confirmations (US-53, SET-04; 05 §4.12, §4.14.1, §4.16;
// OD-11). Each row is a Settings row like the others, and says whom it applies to (every saved account,
// or the account in use); what goes and what stays is its explanation (row-words.ts). OK, a click or a tap opens its confirmation, which says what will be lost, with
// **Cancel** focused and the destructive action in danger words (05 §4.16: "Destructive action
// never focused first"); Back cancels. Remove all accounts opens US-10's own dialog. While an action
// runs its row says so in place of a value; an action that failed says why in a dialog (US-51a's
// words, the Accounts manager's), and a reset that failed reloads the page once it is closed.
import type { ComponentChildren } from 'preact';
import { Dialog } from '../../components/overlays.tsx';
import { SettingsRow } from '../../components/rows.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { MessageKey, Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import type { Overlays } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { showError } from '../accounts/error-dialog.tsx';
import { confirmRemoveAll } from '../accounts/remove-all.tsx';
import type { DataModel, DataScope } from './data-model.ts';
import { Hint } from './hint.tsx';
import type { Words } from './row-words.ts';
import styles from './settings.module.css';
import type { DataRowId } from './types.ts';

/** What a row says while it runs, in place of its value. */
const BUSY = {
  'clear-cache': 'settings.data.clearing',
  'clear-progress': 'settings.data.clearing',
  'remove-accounts': 'settings.data.removing',
  'reset-app': 'settings.data.resetting',
} as const satisfies Readonly<Record<DataRowId, MessageKey>>;

/** A confirmation of this file's own (Remove all accounts has US-10's). */
type OwnDialog = Exclude<DataRowId, 'remove-accounts'>;

const DIALOG_WORDS = {
  'clear-cache': { title: 'settings.data.cache.title', confirm: 'settings.data.cache.confirm' },
  'clear-progress': {
    title: 'settings.data.progress.title',
    confirm: 'settings.data.progress.confirm',
  },
  'reset-app': { title: 'settings.data.reset.title', confirm: 'settings.data.reset.confirm' },
} as const satisfies Readonly<Record<OwnDialog, { title: MessageKey; confirm: MessageKey }>>;

/** What will be lost, then what is kept or what follows (US-53 AC1). */
function dialogLines(
  row: OwnDialog,
  { inUse, progressOfAll }: DataScope,
  t: Translator['t'],
): string[] {
  switch (row) {
    case 'clear-cache':
      return [t('settings.data.cache.lost'), t('settings.data.cache.kept')];
    case 'clear-progress':
      if (progressOfAll) {
        return [t('settings.data.progress.lost.all'), t('settings.data.progress.kept.all')];
      }
      return [
        t('settings.data.progress.lost', isolate(inUse ?? '')),
        t('settings.data.progress.kept'),
      ];
    case 'reset-app':
      return [t('settings.data.reset.lost'), t('settings.data.reset.next')];
  }
}

function DataDialog(props: {
  readonly row: OwnDialog;
  readonly scope: DataScope;
  readonly cancel: () => void;
  readonly confirm: () => void;
}) {
  const { t } = useTranslator();
  const id = `settings-data-${props.row}`;
  const words = DIALOG_WORDS[props.row];
  const lines: ComponentChildren[] = dialogLines(props.row, props.scope, t).map((line) => (
    <p key={line} class={styles.dialogText}>
      {line}
    </p>
  ));
  return (
    <Dialog
      id={id}
      titleId={`${id}-title`}
      title={t(words.title)}
      safe={`${id}.cancel`}
      actions={[
        { id: `${id}.cancel`, label: t('settings.data.cancel'), onPress: props.cancel },
        {
          id: `${id}.confirm`,
          label: t(words.confirm),
          variant: 'destructive',
          onPress: props.confirm,
        },
      ]}
    >
      {lines}
    </Dialog>
  );
}

/**
 * Asks first, then runs the row's action once the dialog closed; a failure says why. A row pressed
 * while another action runs opens nothing.
 */
function confirmRow(overlays: Overlays, model: DataModel, row: DataRowId): void {
  if (model.working.get() !== null) return;
  const start = (): void => {
    void model.run(row).then((error) => {
      showError(overlays, error, row === 'reset-app' ? () => model.reload() : undefined);
    });
  };
  if (row === 'remove-accounts') {
    confirmRemoveAll(overlays, start);
    return;
  }
  const scope = model.scope.get();
  overlays.openDialog({
    labelledBy: `settings-data-${row}-title`,
    render: (close) => (
      <DataDialog
        row={row}
        scope={scope}
        cancel={close}
        confirm={() => {
          close();
          start();
        }}
      />
    ),
  });
}

/** One of Data and privacy's rows. `state`: whom it acts on, at its end or under its name. */
export function DataRow(props: {
  readonly model: DataModel;
  readonly row: DataRowId;
  readonly id: string;
  readonly words: Words;
  readonly state: { readonly value?: string; readonly detail?: string };
}) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const { model, row, words } = props;
  const working = useStore(model.working);
  const scope = useStore(model.scope);
  // Nothing to act on: no account in use, or none saved. Still focusable on TV (05 §2.8); its state
  // says why.
  const none =
    (row === 'clear-progress' && !scope.progressOfAll && scope.inUse === null) ||
    (row === 'remove-accounts' && scope.saved === 0);
  return (
    <>
      <SettingsRow
        id={props.id}
        label={words.label}
        {...props.state}
        disabled={none}
        onSelect={() => confirmRow(overlays, model, row)}
        {...(working === row ? { value: t(BUSY[row]) } : {})}
      />
      <Hint text={words.hint} />
    </>
  );
}
