// Whose category the grid shows, under All accounts (US-69; ADR-0020 §11.2; 05 §4.7, §4.16): the
// toolbar's "From: Backup ▾", which opens the entry's sources, the one shown checked and focused;
// with one source, "From: Backup" in plain text when it isn't the account in use's. An account with
// two categories in the entry says which: "Backup · Action", in the list and on the closed switch.
import type { CategorySource } from '@salon/core/app';
import { writable, type ReadableStore } from '@salon/core/ports';
import { useRef, useState } from 'preact/hooks';
import { OptionsMenu, Select } from '../../components/choice.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { useStore } from '../../shell/use-store.ts';
import type { BrowseModel, SourceShown } from './browse-view.ts';
import styles from './browse.module.css';

const SOURCE_MENU = 'browse-source';
const NO_SOURCE: ReadableStore<SourceShown | null> = writable(null);
const NOT_AWAITING = writable(false);

const nameOf = ({ nickname, category }: Pick<CategorySource, 'nickname' | 'category'>): string =>
  category === undefined ? nickname : `${isolate(nickname)} · ${isolate(category)}`;

/** The account of the grid's category; null in Favourites, and with one account's screen. */
export const useSource = (model: BrowseModel): SourceShown | null =>
  useStore(model.across?.source ?? NO_SOURCE);

/**
 * The phone's line for it, when it has one. It takes a line of its own over the grid, so it is there
 * from the start while other accounts are still being read, and stays until another entry is opened:
 * the grid doesn't move when an account answers later.
 */
export function useSourceLine(model: BrowseModel): SourceShown | null {
  const source = useSource(model);
  const awaiting = useStore(model.across?.awaiting ?? NOT_AWAITING);
  const entry = useStore(model.selected)?.id;
  const kept = useRef<string | undefined>(undefined);
  if (source === null) return null;
  if (source.named || awaiting) kept.current = entry;
  return kept.current === entry ? source : null;
}

/** Before Sort ▾ in the toolbar, whichever mounts first; the phone's Category ▾ line before both. */
const SOURCE_ORDER = -1;
export const CATEGORY_ORDER = -2;

function SourceSwitch(props: { readonly model: BrowseModel; readonly source: SourceShown }) {
  const { model, source } = props;
  const { t } = useTranslator();
  const { overlays } = useApp();
  const mode = useUiMode();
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
          options={choices.map((each, i) => ({ key: String(i), label: nameOf(each) }))}
          chosen={String(choices.findIndex((each) => each.shown))}
          onChoose={(key) => {
            close();
            const chosen = choices[Number(key)];
            if (chosen !== undefined) model.across?.show(chosen);
          }}
          {...(mode === 'touch' ? { sheet: { onClose: close } } : {})}
        />
      ),
    });
  };
  const value = nameOf(source);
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
  if (source.choices.length > 0) return <SourceSwitch {...props} />;
  return (
    <p class={styles.source}>
      {t('components.select.label', t('browse.source'))}{' '}
      <ProviderText text={source.nickname} class={styles.sourceName} />
    </p>
  );
}
