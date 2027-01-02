// The keys at the end of the laptop's wall (05 §4.7), which no other look draws: whose films these are, and
// Sort ▾. The TV and touch have the same choices in a sheet (`useChoices`, ./rules.tsx).
// "From: Together: Monday, Spare ▾" (US-69, US-71 AC11; ADR-0020 §11.2; 05 §4.16) is there when an account
// couldn't join the others: it opens the accounts together and each one that isn't with them, the one shown
// checked and focused. When nobody gave anything, "From: Backup" in plain text.
import { useState } from 'preact/hooks';
import { OptionsMenu, Select } from '../../components/choice.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { useStore } from '../../shell/use-store.ts';
import styles from '../live/live.module.css';
import type { BrowseModel, SourceShown } from './browse-view.ts';
import { orderName, useOrders } from './rules.tsx';
import { sourceName } from './source.ts';

const SOURCE_MENU = 'browse-source';
const SORT_MENU = 'browse-sort';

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

/** Sort ▾ on the laptop: its menu stands in the middle (05 §8.2 Select → OptionsMenu). */
export function SortSelect({ model }: { readonly model: BrowseModel }) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const order = useStore(model.order);
  const { names, choose } = useOrders(model);
  const [expanded, setExpanded] = useState(false);
  const open = (): void => {
    setExpanded(true);
    overlays.openDialog({
      labelledBy: `${SORT_MENU}-title`,
      onClose: () => setExpanded(false),
      render: (close) => (
        <OptionsMenu
          id={SORT_MENU}
          title={t('browse.sort.title')}
          options={names.map(([key, label]) => ({ key, label }))}
          chosen={model.order.get()}
          onChoose={(key) => {
            close();
            choose(key);
          }}
        />
      ),
    });
  };
  return (
    <Select
      id="sort"
      label={t('browse.sort')}
      value={t(orderName(model, order))}
      expanded={expanded}
      onOpen={open}
    />
  );
}
