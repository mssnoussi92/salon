// Whose films the grid shows, under All accounts, when an account couldn't join the others (US-69, US-71
// AC11; ADR-0020 §11.2; 05 §4.7, §4.16): the "From: Together: Monday, Spare ▾" of the TV and the laptop,
// which opens the accounts together and each one that isn't with them, the one shown checked and focused.
// When nobody gave anything, "From: Backup" in plain text. An account with two categories in the entry says
// which: "Backup · Action", in the list and on the closed switch.
import { writable, type ReadableStore } from '@salon/core/ports';
import { useState } from 'preact/hooks';
import { OptionsMenu, Select } from '../../components/choice.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { useStore } from '../../shell/use-store.ts';
import styles from '../live/live.module.css';
import type { BrowseModel, SourceName, SourceShown } from './browse-view.ts';

const SOURCE_MENU = 'browse-source';
const NO_SOURCE: ReadableStore<SourceShown | null> = writable(null);

/** "Backup", "Backup · Action", or "Together: Monday, Spare". */
export function sourceName(
  t: ReturnType<typeof useTranslator>['t'],
  { nicknames, together, category }: SourceName,
): string {
  if (together) return t('browse.together', nicknames.map(isolate).join(', '));
  const [nickname = ''] = nicknames;
  return category === undefined ? nickname : `${isolate(nickname)} · ${isolate(category)}`;
}

/** Whose films are shown, where it has to be said; null else, and with one account's screen. */
export const useSource = (model: BrowseModel): SourceShown | null =>
  useStore(model.across?.source ?? NO_SOURCE);

/** Before Sort ▾, whichever mounts first. */
const SOURCE_ORDER = -1;

function SourceSwitch(props: { readonly model: BrowseModel; readonly source: SourceShown }) {
  const { model, source } = props;
  const { t } = useTranslator();
  const { overlays } = useApp();
  const [expanded, setExpanded] = useState(false);
  const { choices } = source;
  const open = (): void => {
    setExpanded(true);
    overlays.openDialog({
      labelledBy: `${SOURCE_MENU}-title`,
      onClose: () => setExpanded(false),
      render: (close) => (
        <OptionsMenu
          id={SOURCE_MENU}
          title={t('browse.source.title')}
          options={choices.map((each, i) => ({ key: String(i), label: sourceName(t, each) }))}
          chosen={String(choices.findIndex((each) => each.shown))}
          onChoose={(key) => {
            close();
            const chosen = choices[Number(key)];
            if (chosen !== undefined) model.across?.show(chosen);
          }}
        />
      ),
    });
  };
  const value = sourceName(t, source);
  return (
    <Select
      id="source"
      focus={{ order: SOURCE_ORDER }}
      label={t('browse.source')}
      value={value}
      name={t('browse.source.name', value, choices.length)}
      expanded={expanded}
      onOpen={open}
      truncate
    />
  );
}

/** "From: Backup ▾", or "From: Backup" when there is nothing to choose. */
export function Source(props: { readonly model: BrowseModel; readonly source: SourceShown }) {
  const { t } = useTranslator();
  const { source } = props;
  return (
    <div class={styles.cell}>
      {source.choices.length > 0 ? (
        <SourceSwitch {...props} />
      ) : (
        <p class={styles.source}>
          {t('components.select.label', t('browse.source'))}{' '}
          <ProviderText text={sourceName(t, source)} class={styles.name} />
        </p>
      )}
    </div>
  );
}
