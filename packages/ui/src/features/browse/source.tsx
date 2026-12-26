// Whose category the grid shows, under All accounts (US-69; ADR-0020 §11.2; 05 §4.7, §4.16): the
// "From: Backup ▾" of the TV and the laptop, which opens the entry's sources, the one shown checked and focused;
// with one source, "From: Backup" in plain text when it isn't the account in use's. An account with
// two categories in the entry says which: "Backup · Action", in the list and on the closed switch.
import type { CategorySource } from '@salon/core/app';
import { writable, type ReadableStore } from '@salon/core/ports';
import { useState } from 'preact/hooks';
import { OptionsMenu, Select } from '../../components/choice.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { useStore } from '../../shell/use-store.ts';
import type { BrowseModel, SourceShown } from './browse-view.ts';
import styles from './source.module.css';

const SOURCE_MENU = 'browse-source';
const NO_SOURCE: ReadableStore<SourceShown | null> = writable(null);

export const sourceName = ({
  nickname,
  category,
}: Pick<CategorySource, 'nickname' | 'category'>): string =>
  category === undefined ? nickname : `${isolate(nickname)} · ${isolate(category)}`;

/** The account of the grid's category; null in Favourites, and with one account's screen. */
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
          options={choices.map((each, i) => ({ key: String(i), label: sourceName(each) }))}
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
  const value = sourceName(source);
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
          <ProviderText text={source.nickname} class={styles.name} />
        </p>
      )}
    </div>
  );
}
