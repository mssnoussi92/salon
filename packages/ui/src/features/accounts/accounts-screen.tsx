// The Accounts manager (S07, `#/accounts`; US-06 AC1–AC4; 05 §4.4, §4.14.1, §4.15.2, §4.16, §5.4,
// §5.8): a lazy screen, one level down.
// - TV and laptop: the wall names the focused account, its state and its end; away from the rows, the
//   screen and what its rows do. On the table **Add account**, then one row per saved account in the
//   user's order (the kit's AccountRow in UI-04's VirtualList, so twenty accounts scroll as smoothly as
//   two, AC2): nickname, host partly hidden, status chip, expiry, "In use" on the active one (AC1). On a
//   browser that keeps nothing, the notice that the account lasts for the page.
// - Touch: the title is the frame's, the sentence and the rows are the page, Add account is in the slot.
// - TV and a wide desktop window: one line of columns that line up from row to row; the phone and
//   a narrow window: the phone wireframe's three lines, with ⋯.
// - Keys (05 §5.4): zones top actions · rows · foot (US-10); the focus starts on the account in use
//   (else the first), Up from the first row reaches Add account (with the companion on TV, Receive
//   from my phone is one Left from it, US-05a; in the Android app a phone has it too, before Send to TV,
//   AND-03e), Back is the previous screen's. OK on a row
//   opens its menu: **Use this account** (not on the one in use) · **Replace details…** (US-08:
//   the account form's replace mode) · **Status** (US-50: the account's Status, S08) ·
//   **Rename** · **Delete**; a panel on TV and desktop, the kit's Sheet on the phone (05 §8.2).
//   With the companion (US-05b), **Send to TV** after Add account and after Status in the menu, on
//   the phone, the tablet and the desktop: S05, that account ticked from its menu.
// - Mouse and touch: a click or a tap on a row opens the same menu (05 §5.8: the ⋯ is visible).
// - Rename asks in a dialog whose field takes the focus (05 §4.14.1: an empty name is a field
//   message); Delete asks first with **Cancel** focused (05 §4.16), saying what follows when it is
//   the account in use or the last one. A failed action shows the error table's words (US-51a) in
//   a dialog closed with OK.
// - Remove all accounts from this device (US-10) at the foot, under the list, the last zone (Down
//   from the last row; on the phone, full width): its confirmation says what goes and what stays,
//   Cancel focused (remove-all.tsx); then Welcome. Never shown without an account.
import { describeError } from '@salon/core/app';
import type { UiMode } from '@salon/core/ports';
import { createContext } from 'preact';
import { useContext, useMemo, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { EmptyState, Notice } from '../../components/feedback.tsx';
import { TextField } from '../../components/field.tsx';
import { Dialog } from '../../components/overlays.tsx';
import { AccountRow } from '../../components/rows.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { WallSays } from '../../shell/stage/types.ts';
import { useStage, useTableSlot, useWall } from '../../shell/stage/use-stage.ts';
import { usePointerScroll } from '../../shell/pointer-scroll.ts';
import { defineScreen } from '../../shell/screen.ts';
import { useMediaQuery } from '../../shell/touch-layout.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { LIST_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { errorWords } from '../errors/words.ts';
import { placeWords, receives } from '../handoff/here.ts';
import { openActionMenu } from '../movie-detail/more-menu.tsx';
import { PageTop } from '../tracks/page-top.tsx';
import { createAccountsModel, type AccountsModel } from './accounts-model.ts';
import styles from './accounts.module.css';
import { showError } from './error-dialog.tsx';
import { confirmRemoveAll } from './remove-all.tsx';
import { rowWords, wallLine } from './row-words.ts';
import type { AccountsDeps, ManagedAccount } from './types.ts';

/** How the rows are drawn: TV and desktop columns, or the phone's three lines. */
type RowShape = UiMode | 'stacked';

/**
 * The rows (05 §3.3): two lines on TV (96 TV px) and the desktop (64 px); three on the phone and in
 * a narrow window (96 px). The ring's room on TV and the desktop, as UI-04's other lists.
 */
const ROWS: Readonly<Record<RowShape, ListLayout>> = {
  tv: {
    kind: 'list',
    scroll: 'transform',
    axis: 'block',
    tileSize: 96,
    gap: 4,
    padding: { start: 16, end: 16, cross: 16 },
    anchor: LIST_ANCHOR,
  },
  desktop: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: 64,
    gap: 8,
    padding: { start: 8, end: 8, cross: 8 },
    anchor: LIST_ANCHOR,
  },
  stacked: {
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
    padding: { start: 0, end: 8, cross: 0 },
    anchor: LIST_ANCHOR,
  },
};

/** A desktop window narrower than this draws the phone's rows: the columns need the width. */
const NARROW_QUERY = '(max-width: 759.98px)';

const LIST_ID = 'list';
const MENU_ID = 'accounts-menu';
const RENAME_ID = 'account-rename';
const RENAME_FIELD = `${RENAME_ID}.name`;
const RENAME_SAVE = `${RENAME_ID}.save`;
const DELETE_ID = 'account-delete';

const accountKey = (account: ManagedAccount): string => account.id;

/** What every row reads: the model, its shape, and what OK on it opens. */
interface RowContext {
  readonly model: AccountsModel;
  readonly shape: RowShape;
  readonly open: (account: ManagedAccount) => void;
}

const Rows = createContext<RowContext | null>(null);

function useRows(): RowContext {
  const context = useContext(Rows);
  if (context === null) throw new Error('AccountTile: outside the accounts list');
  return context;
}

/** A row (module level, so it keeps its identity, UI-04 DESIGN.md §9). */
function AccountTile({ item, control }: TileProps<ManagedAccount>) {
  const context = useRows();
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
      menu
      stacked={context.shape === 'stacked' || context.shape === 'touch'}
      onSelect={() => context.open(item)}
      {...(words.expiry === undefined ? {} : { expiry: words.expiry })}
      {...(words.note === undefined ? {} : { note: words.note })}
    />
  );
}

/**
 * Rename (US-06 AC3): the nickname in a field that takes the focus, then Save. Empty, the field
 * says so and keeps the focus (05 §4.14.1); a rename that failed says why under the field. The
 * field opens with the nickname as every screen shows it, its host and credentials masked (US-10),
 * so a Save with the text it opened with renames nothing: the stored nickname stays as typed.
 */
function RenameDialog(props: {
  readonly model: AccountsModel;
  readonly account: ManagedAccount;
  readonly close: () => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const tv = useUiMode() === 'tv';
  const { engine, scoped } = useFocusEngine();
  const opened = props.account.nickname;
  const [value, setValue] = useState(opened);
  const [error, setError] = useState<string | undefined>(undefined);
  const busy = useRef(false);
  const save = async (): Promise<void> => {
    if (busy.current) return;
    const name = value.trim();
    if (name === '') {
      setError(t('accounts.rename.missing'));
      engine.focus(scoped(RENAME_FIELD));
      return;
    }
    // Unchanged: storing the masked text would replace the nickname as it was typed (US-10).
    if (name === opened.trim()) {
      props.close();
      return;
    }
    busy.current = true;
    const failed = await props.model.rename(props.account.id, name);
    busy.current = false;
    if (failed === null) props.close();
    else setError(errorWords(describeError(failed, { tv }), translator).title);
  };
  return (
    <Dialog
      id={RENAME_ID}
      titleId={`${RENAME_ID}-title`}
      title={t('accounts.rename.title')}
      entry={RENAME_FIELD}
      safe={RENAME_SAVE}
      actions={[
        {
          id: RENAME_SAVE,
          label: t('accounts.rename.save'),
          variant: 'primary',
          onPress: () => void save(),
        },
        { id: `${RENAME_ID}.cancel`, label: t('accounts.rename.cancel'), onPress: props.close },
      ]}
    >
      <div class={styles.field}>
        <TextField
          id={RENAME_FIELD}
          label={t('accounts.rename.field')}
          value={value}
          autoComplete="off"
          onInput={(next) => {
            setValue(next);
            setError(undefined);
          }}
          onCommit={() => {
            engine.focus(scoped(RENAME_SAVE));
            // On the phone and desktop, Enter saves, as a web form does (the check card's way).
            if (!tv) void save();
          }}
          {...(error === undefined ? { hint: t('accounts.rename.hint') } : { error })}
        />
      </div>
    </Dialog>
  );
}

/**
 * Delete's confirmation (05 §4.16): "Delete “Backup” from this device? Favourites and progress for
 * its server are kept.", **Cancel** focused, never the destructive action. The account in use says
 * which account opens in its place; the last one, that the app starts again at Welcome.
 */
function DeleteDialog(props: {
  readonly account: ManagedAccount;
  readonly all: readonly ManagedAccount[];
  readonly cancel: () => void;
  readonly confirm: () => void;
}) {
  const { t } = useTranslator();
  const { account, all } = props;
  const others = all.filter((each) => each.id !== account.id);
  const next = others[0];
  let after: string | undefined;
  if (next === undefined) after = t('accounts.delete.last');
  else if (account.isActive) after = t('accounts.delete.active', isolate(next.nickname));
  return (
    <Dialog
      id={DELETE_ID}
      titleId={`${DELETE_ID}-title`}
      title={t('accounts.delete.title', isolate(account.nickname))}
      safe={`${DELETE_ID}.cancel`}
      actions={[
        { id: `${DELETE_ID}.cancel`, label: t('accounts.delete.cancel'), onPress: props.cancel },
        {
          id: `${DELETE_ID}.confirm`,
          label: t('accounts.delete.confirm'),
          variant: 'destructive',
          onPress: props.confirm,
        },
      ]}
    >
      <p class={styles.dialogText}>{t('accounts.delete.sentence')}</p>
      {after !== undefined && <p class={styles.dialogText}>{after}</p>}
    </Dialog>
  );
}

/** OK, a click or a tap on a row: its menu, then what each action asks first. */
function useRowMenu(model: AccountsModel): (account: ManagedAccount) => void {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const mode = useUiMode();
  const rename = (account: ManagedAccount): void => {
    overlays.openDialog({
      labelledBy: `${RENAME_ID}-title`,
      render: (close) => <RenameDialog model={model} account={account} close={close} />,
    });
  };
  const remove = (account: ManagedAccount): void => {
    overlays.openDialog({
      labelledBy: `${DELETE_ID}-title`,
      render: (close) => (
        <DeleteDialog
          account={account}
          all={model.accounts.get()}
          cancel={close}
          confirm={() => {
            close();
            void model.remove(account.id).then((error) => showError(overlays, error));
          }}
        />
      ),
    });
  };
  return (account) => {
    const actions = [
      ...(account.isActive
        ? []
        : [
            {
              key: 'use',
              label: t('accounts.menu.use'),
              icon: 'check' as const,
              onPress: () => void model.use(account.id).then((error) => showError(overlays, error)),
            },
          ]),
      {
        key: 'replace',
        label: t('accounts.menu.replace'),
        icon: 'refresh' as const,
        onPress: () => model.replace(account.id),
      },
      {
        key: 'status',
        label: t('accounts.menu.status'),
        icon: 'info' as const,
        onPress: () => model.status(account.id),
      },
      // Send to TV after Status (05 §4.4), only with the companion; not on TV, which receives.
      ...(mode !== 'tv' && model.canSend.get()
        ? [
            {
              key: 'send',
              label: t('accounts.menu.send'),
              icon: 'live-tv' as const,
              onPress: () => model.send(account.id),
            },
          ]
        : []),
      {
        key: 'rename',
        label: t('accounts.menu.rename'),
        icon: 'edit' as const,
        onPress: () => rename(account),
      },
      {
        key: 'delete',
        label: t('accounts.menu.delete'),
        icon: 'trash' as const,
        onPress: () => remove(account),
      },
    ];
    openActionMenu(overlays, {
      id: MENU_ID,
      title: account.nickname,
      sheet: mode === 'touch',
      actions,
    });
  };
}

/** The rows in UI-04's list, in a box that fills the rest of the page; it scrolls itself. */
function AccountList(props: {
  readonly model: AccountsModel;
  readonly accounts: readonly ManagedAccount[];
  readonly shape: RowShape;
}) {
  const { model, accounts, shape } = props;
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const open = useRowMenu(model);
  const latestOpen = useRef(open);
  latestOpen.current = open;
  const context = useMemo<RowContext>(
    () => ({ model, shape, open: (account) => latestOpen.current(account) }),
    [model, shape],
  );
  // The focus enters on the row it left (by key), else the account in use (05 §5.4), else the first.
  const latest = useRef(accounts);
  latest.current = accounts;
  const entryIndex = (): number => {
    const now = latest.current;
    const remembered = engine.remembered(scoped(LIST_ID));
    if (remembered !== undefined && 'index' in remembered) {
      const at =
        remembered.key === undefined
          ? remembered.index
          : now.findIndex((account) => account.id === remembered.key);
      if (at >= 0 && at < now.length) return at;
    }
    return Math.max(
      0,
      now.findIndex((account) => account.isActive),
    );
  };
  // On TV the page is as tall as the screen: a finger and the cursor at an edge turn the list.
  const box = useRef<HTMLDivElement>(null);
  usePointerScroll({ list: box });
  return (
    <div ref={box} class={styles.listBox}>
      <div class={UTILITY_CLASSES.cover}>
        <Rows.Provider value={context}>
          <VirtualList
            id={LIST_ID}
            items={accounts}
            itemKey={accountKey}
            Tile={AccountTile}
            label={t('accounts.list')}
            layout={ROWS[shape]}
            entryIndex={entryIndex}
          />
        </Rows.Provider>
      </div>
    </div>
  );
}

/**
 * Remove all accounts (US-10): the foot's one action, in danger words (05 §8.2), after the list so
 * it is never the first thing pressed; it asks first, with Cancel focused.
 */
function RemoveAll({ model }: { readonly model: AccountsModel }) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const working = useStore(model.working);
  return (
    <FocusZone id="foot" layout="row" class={styles.foot}>
      <Button
        id="remove-all"
        label={t('accounts.clear')}
        icon="trash"
        variant="destructive"
        loading={working?.kind === 'remove-all'}
        class={styles.removeAll}
        onPress={() =>
          confirmRemoveAll(overlays, () => {
            void model.removeAll().then((error) => showError(overlays, error));
          })
        }
      />
    </FocusZone>
  );
}

/** The wall (TV, laptop): the focused account, or the screen and what its rows do. */
function useAccountsWall(accounts: readonly ManagedAccount[]): void {
  const translator = useTranslator();
  const { t } = translator;
  const mode = useUiMode();
  const { engine, scoped } = useFocusEngine();
  const at = useStore(engine.focused);
  const on = at?.id === scoped(LIST_ID) ? accounts[at.index ?? 0] : undefined;
  let says: WallSays;
  if (on !== undefined) {
    const state = rowWords(on, null, translator).status.text;
    says = { size: 1, title: isolate(on.nickname), facts: wallLine(on, state, translator) };
  } else if (accounts.length > 0) {
    const does = t(mode === 'tv' ? 'accounts.intro.tv' : 'accounts.intro');
    says = { size: 1, title: t('accounts.title'), sentence: does };
  } else {
    says = {
      size: 1,
      title: t('accounts.title'),
      sentence: t('accounts.empty'),
      facts: t('accounts.empty.secondary'),
    };
  }
  useWall(says);
}

function AccountsView({ model }: ScreenProps<AccountsModel>) {
  const translator = useTranslator();
  const { t } = translator;
  const mode = useUiMode();
  const touch = mode === 'touch';
  const narrow = useMediaQuery(mode === 'desktop' ? NARROW_QUERY : null, false);
  const shape: RowShape = narrow ? 'stacked' : mode;
  const accounts = useStore(model.accounts);
  const receiving = useStore(model.receiving) && receives(mode);
  const any = accounts.length > 0;
  const sendable = useStore(model.canSend) && any && mode !== 'tv';
  useStage({ tableTop: 376 });
  useAccountsWall(accounts);
  const add = { id: 'add', label: t('accounts.add'), onPress: () => model.add() };
  useTableSlot(touch ? { main: add } : null);
  return (
    <section class={cx(styles.page, touch && styles.touch)} aria-label={t('accounts.title')}>
      <FocusZone id="page" layout="column" defaultChild={any ? LIST_ID : 'top'} class={styles.zone}>
        {touch && (
          <>
            <PageTop mode={mode} title={t('accounts.title')} onBack={() => model.back()} />
            {any && <p class={styles.intro}>{t('accounts.intro')}</p>}
          </>
        )}
        {/* 05 §5.4: "top actions · rows"; Up from the first row lands on Add account. */}
        <FocusZone id="top" layout="row" defaultChild={touch ? 'send' : 'add'} class={styles.top}>
          {mode === 'desktop' && (
            <Button
              id="back"
              label={t('accounts.back')}
              icon="back"
              variant="ghost"
              onPress={() => model.back()}
            />
          )}
          {/* With the companion, before Add account on a TV (05 §4.4). */}
          {receiving && (
            <Button
              id="receive"
              icon="phone"
              label={placeWords(mode, translator)('open')}
              focus={{ order: 0.5 }}
              onPress={() => model.receive()}
            />
          )}
          {!touch && (
            <Button
              {...add}
              icon="account"
              variant={any ? 'secondary' : 'primary'}
              focus={{ order: 1 }}
            />
          )}
          {/* Send to TV after Add account (05 §4.4), with the companion and an account to send. TV
              receives instead (US-05a). */}
          {sendable && (
            <Button
              id="send"
              label={t('accounts.send')}
              icon="live-tv"
              focus={{ order: 2 }}
              onPress={() => model.send()}
            />
          )}
        </FocusZone>
        {model.keeping === 'page' && (
          <div class={styles.notice}>
            <Notice text={t('accounts.page')} />
          </div>
        )}
        {any && <AccountList model={model} accounts={accounts} shape={shape} />}
        {!any && touch && (
          <EmptyState text={t('accounts.empty')} secondary={t('accounts.empty.secondary')} />
        )}
        {any && <RemoveAll model={model} />}
      </FocusZone>
    </section>
  );
}

/** The screen (a lazy chunk): `accountsFeature` registers it at `/accounts`. */
export function accountsScreen(deps: AccountsDeps): ScreenModule {
  return defineScreen({
    createModel: (ctx) => createAccountsModel(ctx, deps),
    View: AccountsView,
  });
}
