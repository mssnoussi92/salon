// The account switcher (S06; US-07 AC1–AC3; 05 §4.4, §5.4, §5.9, §8.2): a lazy chunk the header's
// account chip and a screen's Switch account (US-04's check card) open. A popover under the chip on
// TV and the desktop (centred when a screen opens it), the kit's Sheet on the phone.
// - Top to bottom: the title, one row per saved account in the user's order (the kit's AccountRow,
//   the phone's three lines: nickname with "In use", the host partly hidden, the status chip and
//   the countdown, as the Accounts manager draws them), in UI-04's VirtualList so twenty accounts
//   scroll as smoothly as two; then **Add account**, **Manage accounts…** and, on the phone's sheet
//   only, **Settings** (05 §4.4 phone wireframe).
// - Keys (05 §5.4 table): the focus starts on the most recently used other account, so the switch
//   from the first row of any top-level screen is Up, Up, OK, OK (US-07 AC1); with no other one, on
//   Add account. Back closes it and the focus goes back to the chip (the dialog layer's).
// - OK, a click or a tap on a row: the switch (playback stops first, US-07 AC2), "Switching…" on the
//   row meanwhile, then that account's Home; a switch that failed closes the switcher and shows the
//   error table's words in a dialog (the Accounts manager's).
import type { UiMode } from '@salon/core/ports';
import { createContext } from 'preact';
import { useContext, useMemo, useState } from 'preact/hooks';
import { Sheet } from '../../components/overlays.tsx';
import { AccountRow, SettingsRow } from '../../components/rows.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { AppContext, SwitcherOpening } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { LIST_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import styles from './accounts.module.css';
import { showError } from './error-dialog.tsx';
import { rowWords } from './row-words.ts';
import { createSwitcherModel, type SwitcherModel } from './switcher-model.ts';
import type { AccountsDeps, ManagedAccount } from './types.ts';

/** The trap and its parts (the dialog layer is outside every screen's scope). */
const SWITCHER_ID = 'account-switcher';
const TITLE_ID = `${SWITCHER_ID}-title`;
const LIST_ID = `${SWITCHER_ID}.list`;
const ACTIONS_ID = `${SWITCHER_ID}.actions`;
const ADD_ID = `${SWITCHER_ID}.add`;
const MANAGE_ID = `${SWITCHER_ID}.manage`;
const SETTINGS_ID = `${SWITCHER_ID}.settings`;

/**
 * The rows (05 §3.3): the phone's three lines in every mode, the popover being narrow (120 TV px,
 * 96 px elsewhere). The ring's room on TV and the desktop, as UI-04's other lists; none in a sheet.
 */
const ROWS: Readonly<Record<UiMode, ListLayout>> = {
  tv: {
    kind: 'list',
    scroll: 'transform',
    axis: 'block',
    tileSize: 120,
    gap: 12,
    padding: { start: 16, end: 16, cross: 16 },
    anchor: LIST_ANCHOR,
  },
  desktop: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: 96,
    gap: 8,
    padding: { start: 8, end: 8, cross: 8 },
    anchor: LIST_ANCHOR,
  },
  touch: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: 96,
    gap: 8,
    padding: { start: 0, end: 0, cross: 0 },
    anchor: LIST_ANCHOR,
  },
};

/** As tall as its rows, at most half the screen: the virtualiser needs a set size. */
function listRem(count: number, layout: ListLayout): number {
  const rows = count * layout.tileSize + Math.max(0, count - 1) * layout.gap;
  return (layout.padding.start + rows + layout.padding.end) / 16;
}

const accountKey = (account: ManagedAccount): string => account.id;

/** What every row reads: the model, and what OK on it does. */
interface RowContext {
  readonly model: SwitcherModel;
  readonly pick: (account: ManagedAccount) => void;
}

const Rows = createContext<RowContext | null>(null);

/** A row (module level, so it keeps its identity, UI-04 DESIGN.md §9). */
function SwitcherTile({ item, control }: TileProps<ManagedAccount>) {
  const context = useContext(Rows);
  if (context === null) throw new Error('SwitcherTile: outside the account switcher');
  const translator = useTranslator();
  const working = useStore(context.model.working);
  const words = rowWords(item, working, translator);
  return (
    <AccountRow
      control={control}
      nickname={item.nickname}
      host={item.maskedHost}
      status={words.status}
      inUse={item.isActive}
      stacked
      onSelect={() => context.pick(item)}
      {...(words.expiry === undefined ? {} : { expiry: words.expiry })}
      {...(words.note === undefined ? {} : { note: words.note })}
    />
  );
}

function SwitcherBody({ model }: { readonly model: SwitcherModel }) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const mode = useUiMode();
  const { engine } = useFocusEngine();
  const accounts = useStore(model.accounts);
  const context = useMemo<RowContext>(
    () => ({
      model,
      pick: (account) => void model.pick(account.id).then((error) => showError(overlays, error)),
    }),
    [model, overlays],
  );
  const layout = ROWS[mode];
  // The focus enters on the row it left (within this opening), else the likely target (05 §5.4).
  const entryIndex = (): number => {
    const now = model.accounts.get();
    const remembered = engine.remembered(LIST_ID);
    if (remembered !== undefined && 'index' in remembered) {
      const at =
        remembered.key === undefined
          ? remembered.index
          : now.findIndex((account) => account.id === remembered.key);
      if (at >= 0 && at < now.length) return at;
    }
    return Math.max(0, model.entry());
  };
  return (
    <>
      {accounts.length > 0 && (
        <div
          class={styles.switcherList}
          style={{ blockSize: `min(50vh, ${String(listRem(accounts.length, layout))}rem)` }}
        >
          <div class={styles.fill}>
            <Rows.Provider value={context}>
              <VirtualList
                id={LIST_ID}
                items={accounts}
                itemKey={accountKey}
                Tile={SwitcherTile}
                label={t('accounts.list')}
                layout={layout}
                entryIndex={entryIndex}
              />
            </Rows.Provider>
          </div>
        </div>
      )}
      <FocusZone
        id={ACTIONS_ID}
        layout="column"
        rememberLast={false}
        defaultChild={ADD_ID}
        class={styles.switcherActions}
      >
        <SettingsRow id={ADD_ID} label={t('accounts.add')} onSelect={() => model.add()} />
        <SettingsRow
          id={MANAGE_ID}
          label={t('accounts.switcher.manage')}
          onSelect={() => model.manage()}
        />
        {mode === 'touch' && model.from === 'chip' && (
          <SettingsRow
            id={SETTINGS_ID}
            label={t('header.tab.settings')}
            onSelect={() => model.settings()}
          />
        )}
      </FocusZone>
    </>
  );
}

/** The popover (TV, desktop) or the sheet (the phone). */
function Switcher({ model, close }: { readonly model: SwitcherModel; readonly close: () => void }) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const { engine } = useFocusEngine();
  // Each opening starts where 05 §5.4 says, not where the last one ended.
  useState(() => {
    engine.forget(LIST_ID);
    engine.forget(ACTIONS_ID);
    return null;
  });
  const entry = model.entry() >= 0 ? LIST_ID : ACTIONS_ID;
  const body = <SwitcherBody model={model} />;
  if (mode === 'touch') {
    return (
      <Sheet
        id={SWITCHER_ID}
        titleId={TITLE_ID}
        title={t('accounts.title')}
        onClose={close}
        defaultChild={entry}
      >
        {body}
      </Sheet>
    );
  }
  return (
    <FocusZone
      id={SWITCHER_ID}
      type="trap"
      layout="column"
      defaultChild={entry}
      class={styles.popover}
    >
      <h2 id={TITLE_ID} class={styles.popoverTitle}>
        {t('accounts.title')}
      </h2>
      {body}
    </FocusZone>
  );
}

/**
 * Opens the switcher (US-07): under the chip from the header (TV, desktop), centred from a screen,
 * a sheet on the phone. `opening.onClose` runs once when it closes, however; `manage` is the
 * Accounts manager's route.
 */
export function openSwitcher(
  ctx: AppContext,
  deps: AccountsDeps,
  opening: SwitcherOpening,
  manage: string,
): void {
  let close: () => void = () => undefined;
  const model = createSwitcherModel(ctx, deps, {
    from: opening.from,
    manage,
    close: () => close(),
  });
  const popover = ctx.ui.mode.get() !== 'touch' && opening.from === 'chip';
  close = ctx.overlays.openDialog({
    labelledBy: TITLE_ID,
    onClose: () => opening.onClose?.(),
    ...(popover ? { placement: 'top-end' as const } : {}),
    render: (done) => <Switcher model={model} close={done} />,
  });
}
