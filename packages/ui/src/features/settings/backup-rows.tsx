// Settings → Data and privacy's Export library and Import library (US-41; 05 §4.12), on the phone and
// the desktop: a row each, with the kit's row and this section's hint.
// - Export library: under its hint the box "Include accounts (contains passwords)", with its warning
//   while it is ticked. The press makes the file and hands it to the browser's downloads.
// - Import library: the press opens the system's file window (a hidden file input, as the player's
//   subtitle file, PLY-07a). Closed with no file, nothing happens. Any file can be chosen where the
//   system lets one, a picture too: the service says what it is.
// - What came of it stands under the row, in a status region that is always there, so screen readers
//   hear it; the focus stays on the row that was pressed. An error of the storage or the app is a
//   dialog, as this section's others.
import { useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';
import { SettingsRow } from '../../components/rows.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { showError } from '../accounts/error-dialog.tsx';
import type { BackupModel } from './backup-model.ts';
import { exportWords, importWords } from './backup-words.ts';
import styles from './settings.module.css';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

/** `.json` for a computer's window, the type for a phone's. */
const ACCEPT = '.json,application/json';

const boxId = (id: string): string => `${id}.accounts`;

/** Export library's controls: the row `id`, then its box. */
export const exportFocusIds = (id: string): readonly string[] => [id, boxId(id)];

/** Sentences under a row, each with its shape; said by screen readers when they change. */
function Told({ words, icon }: { readonly words: readonly string[]; readonly icon: IconName }) {
  return (
    <div role="status">
      {words.map((text, i) => (
        <p key={i} class={cx(styles.hint, styles.told)}>
          <Icon name={i === 0 ? icon : 'info'} />
          <span>{text}</span>
        </p>
      ))}
    </div>
  );
}

function Box(props: {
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
      class={cx(styles.box, ...CONTROL)}
      onClick={() => props.onToggle(!ticked)}
    >
      <Icon name={ticked ? 'tick-box-on' : 'tick-box-off'} />
      <span>{props.label}</span>
    </button>
  );
}

export function ExportRow({ model, id }: { readonly model: BackupModel; readonly id: string }) {
  const translator = useTranslator();
  const { t } = translator;
  const { overlays } = useApp();
  const busy = useStore(model.working) === 'export';
  const accounts = useStore(model.accounts);
  const done = useStore(model.exported);
  return (
    <>
      <SettingsRow
        id={id}
        label={t('settings.export')}
        acts
        onSelect={() => void model.exportLibrary().then((error) => showError(overlays, error))}
        {...(busy ? { value: t('settings.export.busy') } : {})}
      />
      <p class={styles.hint}>{t('settings.export.hint')}</p>
      <Box
        id={boxId(id)}
        label={t('settings.export.accounts')}
        ticked={accounts}
        onToggle={(ticked) => model.includeAccounts(ticked)}
      />
      <Told icon="warning" words={accounts ? [t('settings.export.accounts.warning')] : []} />
      <Told icon="check" words={done === null ? [] : exportWords(done, translator)} />
    </>
  );
}

export function ImportRow({ model, id }: { readonly model: BackupModel; readonly id: string }) {
  const translator = useTranslator();
  const { t } = translator;
  const { overlays } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const working = useStore(model.working);
  const done = useStore(model.imported);
  const others = done?.kind === 'imported' ? done.report.accounts.otherPassword : [];
  return (
    <>
      <SettingsRow
        id={id}
        label={t('settings.import')}
        acts
        onSelect={() => {
          if (working === null) input.current?.click();
        }}
        {...(working === 'import' ? { value: t('settings.import.busy') } : {})}
      />
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        class={UTILITY_CLASSES.visuallyHidden}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const element = event.currentTarget;
          const file = element.files?.[0];
          // Emptied, so that the same file can be chosen again.
          element.value = '';
          if (file === undefined) return;
          void model.importLibrary(file).then((error) => showError(overlays, error));
        }}
      />
      <p class={styles.hint}>{t('settings.import.hint')}</p>
      <Told
        icon={done?.kind === 'refused' ? 'alert' : 'check'}
        words={
          done === null ? [] : importWords(done, translator, (account) => model.nickname(account))
        }
      />
      {others.map((account) => (
        <div key={account} class={styles.hint}>
          <Button
            id={`${id}.replace.${account}`}
            label={t('settings.import.replace', isolate(model.nickname(account)))}
            onPress={() => model.replace(account)}
          />
        </div>
      ))}
    </>
  );
}
