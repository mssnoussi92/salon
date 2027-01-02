// The account switcher (S06; US-07 AC1–AC3; UI-13b; 05 §4.4, §5.4, §5.9, §8.2): a lazy chunk the line's
// accounts and a screen's Switch account (US-04's check card) open. The TV and the laptop: the side
// sheet (a popover beside its key when it is short); touch: the kit's Sheet, with its own rows.
// - One row per saved account in the user's order, "In use" under the one in use; then **Add account**,
//   **Manage accounts…** and, on touch only, **Settings** (05 §4.4 phone wireframe).
// - Keys (05 §5.4 table): the focus starts on the most recently used other account, so the switch
//   from the first row of any top-level screen is Up, Up, OK, OK (US-07 AC1); with no other one, on
//   Add account. Back closes it and the focus goes back to its opener (the dialog layer's).
// With two or more saved accounts it is the account chooser (US-69; ADR-0020 §9; 05 §4.4): **All
// accounts** first ("Every saved account together"), a tick on the view shown, "In use" on the account in
// use, "Left out of All accounts" on one that is out; the focus starts on All accounts when one account is
// shown, else on the account in use.
// - Under them, on the TV and the laptop, what the open section gives (`useCategoryChoices`): the
//   category's From, Sort and Hide, headed by its name. They stay in sight under a long list, and Right
//   goes to them from any row (side-sheet.tsx). On touch they are behind the title line's ⋯.
// - OK, a click or a tap on a row: the switch (playback stops first, US-07 AC2), "Switching…" on the
//   row meanwhile, then that account's Home; a switch that failed closes the switcher and shows the
//   error table's words in a dialog (the Accounts manager's).
import { writable } from '@salon/core/ports';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { StatusBadgeProps } from '../../components/badges.tsx';
import { cx } from '../../components/control.ts';
import { Sheet } from '../../components/overlays.tsx';
import { AccountRow, SettingsRow } from '../../components/rows.tsx';
import { SideSheet, type SideSheetGroup, type SideSheetRow } from '../../components/side-sheet.tsx';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import type { CategoryChoices, ChoiceRow } from '../../shell/stage/types.ts';
import type { AppContext, SwitcherOpening } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import styles from './accounts.module.css';
import type { Working } from './accounts-model.ts';
import { showError } from './error-dialog.tsx';
import { rowWords } from './row-words.ts';
import { createSwitcherModel, type SwitcherModel, type SwitcherRow } from './switcher-model.ts';
import type { AccountsDeps } from './types.ts';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];
const { truncate, visuallyHidden } = UTILITY_CLASSES;

/** The trap and its parts (the dialog layer is outside every screen's scope). */
const SWITCHER_ID = 'account-switcher';
const TITLE_ID = `${SWITCHER_ID}-title`;
const LIST_ID = `${SWITCHER_ID}.list`;
const ACTIONS_ID = `${SWITCHER_ID}.actions`;

const keyOf = (row: SwitcherRow): string => (row.kind === 'all' ? 'all' : row.account.id);

interface SwitcherProps {
  readonly model: SwitcherModel;
  readonly close: () => void;
  readonly pick: (row: SwitcherRow) => void;
}

// ---- The TV and the laptop ----

/** The drawings of the rows a section gives, by their ID (05 §4.4). */
const CHOICE_ICONS: Readonly<Record<string, IconName>> = {
  from: 'sources',
  sort: 'sort',
  hide: 'eye-off',
};

const NO_CHOICES = writable<CategoryChoices | null>(null);

/**
 * An account's row: its nickname; under it "In use" and what goes on; at its end one mark at most, a state
 * that isn't Active or the time left within 7 days (05 §2.3). What is not drawn is still read.
 */
function accountRow(
  row: SwitcherRow & { readonly kind: 'account' },
  working: Working | null,
  translator: Translator,
): Pick<SideSheetRow, 'label' | 'line' | 'badge' | 'spoken'> {
  const { t } = translator;
  const { account, out } = row;
  const { status, expiry, note } = rowWords(account, working, translator);
  const line = [
    account.isActive ? t('components.account.inuse') : '',
    out ? t('accounts.chooser.out') : '',
    note ?? '',
  ].filter((words) => words !== '');
  const active = status.kind === 'success';
  const ends = typeof expiry === 'object' ? expiry : undefined;
  const badge: StatusBadgeProps | undefined = active ? ends : status;
  const spoken = [active ? status.text : '', typeof expiry === 'string' ? expiry : '']
    .filter((words) => words !== '')
    .join(', ');
  return {
    label: account.nickname,
    ...(line.length === 0 ? {} : { line: line.join(' · ') }),
    ...(badge === undefined ? {} : { badge }),
    ...(spoken === '' ? {} : { spoken }),
  };
}

function SwitcherSide({ model, close, pick }: SwitcherProps) {
  const translator = useTranslator();
  const { t } = translator;
  const { overlays, stage } = useApp();
  const tv = useUiMode() === 'tv';
  const rows = useStore(model.rows);
  const working = useStore(model.working);
  // Only over the section itself: a page's Switch account is about the account (05 §4.4).
  const given = useStore(model.from === 'chip' ? (stage?.parts.choices ?? NO_CHOICES) : NO_CHOICES);
  const [start] = useState(() => {
    const at = model.rows.get()[model.entry()];
    return at === undefined ? 'add' : keyOf(at);
  });
  const several = rows[0]?.kind === 'all';
  const heading = several ? t('accounts.chooser.show') : tv ? t('accounts.title') : undefined;
  const groups: SideSheetGroup[] = [
    {
      id: 'accounts',
      ...(heading === undefined ? {} : { heading }),
      rows: rows.map((row): SideSheetRow => {
        const id = keyOf(row);
        const onPress = (): void => pick(row);
        if (row.kind === 'all') {
          return {
            id,
            icon: 'all-accounts',
            label: t('accounts.chooser.all'),
            line: t('accounts.chooser.all.line'),
            chosen: row.shown,
            onPress,
          };
        }
        return {
          id,
          icon: 'account',
          ...accountRow(row, working, translator),
          chosen: row.shown ?? row.account.isActive,
          onPress,
        };
      }),
    },
    {
      id: 'actions',
      rows: [
        { id: 'add', icon: null, label: t('accounts.add'), onPress: () => model.add() },
        {
          id: 'manage',
          icon: 'settings',
          label: t('accounts.switcher.manage'),
          onPress: () => model.manage(),
        },
      ],
    },
  ];
  if (given !== null && given.rows.length > 0) {
    groups.push({
      id: 'choices',
      heading: given.heading,
      foot: true,
      rows: given.rows.map((row) => {
        const icon = CHOICE_ICONS[row.id];
        return {
          id: row.id,
          label: row.label,
          ...(icon === undefined ? {} : { icon }),
          ...(row.value === undefined ? {} : { value: row.value }),
          onPress: () => {
            if (row.options === undefined) {
              close();
              row.onChoose();
            } else openOptions(overlays, row, close);
          },
        };
      }),
    });
  }
  return (
    <SideSheet
      id={SWITCHER_ID}
      titleId={TITLE_ID}
      title={t('accounts.title')}
      titleHidden={tv}
      groups={groups}
      start={start}
      onClose={close}
    />
  );
}

/** A row's options in a sheet over the accounts': Back comes back to them, a choice closes both. */
function openOptions(overlays: AppContext['overlays'], row: ChoiceRow, closeAll: () => void): void {
  const id = `${SWITCHER_ID}-${row.id}`;
  const titleId = `${id}-title`;
  overlays.openDialog({
    labelledBy: titleId,
    render: (back) => (
      <SideSheet
        id={id}
        titleId={titleId}
        title={row.label}
        groups={[
          {
            id: 'options',
            rows: (row.options ?? []).map((option) => ({
              id: option.id,
              label: option.label,
              chosen: option.chosen,
              onPress: () => {
                back();
                closeAll();
                row.onChoose(option.id);
              },
            })),
          },
        ]}
        onClose={back}
      />
    ),
  });
}

// ---- Touch ----

function TouchRow(props: {
  readonly row: SwitcherRow;
  readonly order: number;
  readonly model: SwitcherModel;
  readonly onSelect: () => void;
}) {
  const { row, model, onSelect } = props;
  const translator = useTranslator();
  const { t } = translator;
  const working = useStore(model.working);
  const ref = useFocusItem(`${SWITCHER_ID}.${keyOf(row)}`, { order: props.order });
  if (row.kind === 'all') {
    const { shown } = row;
    return (
      <button
        ref={ref}
        type="button"
        class={cx(styles.allRow, ...CONTROL)}
        aria-current={shown ? 'true' : undefined}
        onClick={onSelect}
      >
        <span class={styles.allDot} aria-hidden="true" />
        <span class={styles.allIcon}>
          <Icon name="all-accounts" />
        </span>
        <span class={styles.allWords}>
          <span class={cx(styles.allName, truncate)}>{t('accounts.chooser.all')}</span>
          <span class={UTILITY_CLASSES.secondary}>{t('accounts.chooser.all.line')}</span>
        </span>
        {shown && (
          <span class={styles.allMark}>
            <Icon name="check" />
            <span class={visuallyHidden}>{t('accounts.chooser.shown')}</span>
          </span>
        )}
      </button>
    );
  }
  const { account, shown, out } = row;
  const words = rowWords(account, working, translator);
  const note = out && working?.id !== account.id ? t('accounts.chooser.out') : words.note;
  return (
    <AccountRow
      control={{ ref }}
      nickname={account.nickname}
      host={account.maskedHost}
      status={words.status}
      inUse={account.isActive}
      stacked
      onSelect={onSelect}
      {...(shown === null ? {} : { view: { shown, word: t('accounts.chooser.shown') } })}
      {...(words.expiry === undefined ? {} : { expiry: words.expiry })}
      {...(note === undefined ? {} : { note })}
    />
  );
}

/** One page of rows, which the sheet scrolls: it opens on the row the focus starts on. */
function SwitcherSheet({ model, close, pick }: SwitcherProps) {
  const { t } = useTranslator();
  const { engine } = useFocusEngine();
  const rows = useStore(model.rows);
  const [entry] = useState(() => {
    // Each opening starts where 05 §5.4 says, not where the last one ended.
    engine.forget(LIST_ID);
    engine.forget(ACTIONS_ID);
    return model.entry();
  });
  const first = useRef<HTMLLIElement>(null);
  // Two rows over it stay in sight, as on the TV (side-sheet.tsx).
  useLayoutEffect(() => {
    const row = first.current;
    const page = row?.closest('ul')?.parentElement?.parentElement;
    if (!row || !page) return;
    const above = row.getBoundingClientRect().top - page.getBoundingClientRect().top;
    const room = page.clientHeight - row.offsetHeight;
    if (above > room) page.scrollTop += above - Math.min(room, 2 * row.offsetHeight);
  }, []);
  const at = rows[entry];
  const action = (id: string, label: string, onSelect: () => void) => (
    <SettingsRow id={`${SWITCHER_ID}.${id}`} label={label} onSelect={onSelect} />
  );
  return (
    <Sheet
      id={SWITCHER_ID}
      titleId={TITLE_ID}
      title={t('accounts.title')}
      onClose={close}
      defaultChild={at === undefined ? ACTIONS_ID : LIST_ID}
    >
      <FocusZone
        id={LIST_ID}
        layout="column"
        {...(at === undefined ? {} : { defaultChild: `${SWITCHER_ID}.${keyOf(at)}` })}
      >
        {rows.length > 0 && (
          <ul role="list" class={styles.rows} aria-label={t('accounts.list')}>
            {rows.map((row, i) => (
              <li key={keyOf(row)} class={styles.rowSlot} {...(i === entry ? { ref: first } : {})}>
                <TouchRow row={row} order={i} model={model} onSelect={() => pick(row)} />
              </li>
            ))}
          </ul>
        )}
      </FocusZone>
      <FocusZone
        id={ACTIONS_ID}
        layout="column"
        rememberLast={false}
        defaultChild={`${SWITCHER_ID}.add`}
        class={styles.switcherActions}
      >
        {action('add', t('accounts.add'), () => model.add())}
        {action('manage', t('accounts.switcher.manage'), () => model.manage())}
        {model.from === 'chip' &&
          action('settings', t('header.tab.settings'), () => model.settings())}
      </FocusZone>
    </Sheet>
  );
}

function Switcher(props: SwitcherProps) {
  return useUiMode() === 'touch' ? <SwitcherSheet {...props} /> : <SwitcherSide {...props} />;
}

/**
 * Opens the switcher (US-07): beside the line's accounts, from the side, or a sheet on touch.
 * `opening.onClose` runs once when it closes, however; `manage` is the Accounts manager's route.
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
  const pick = (row: SwitcherRow): void => {
    const done = row.kind === 'all' ? model.pickAll() : model.pick(row.account.id);
    void done.then((error) => showError(ctx.overlays, error));
  };
  close = ctx.overlays.openDialog({
    labelledBy: TITLE_ID,
    onClose: () => opening.onClose?.(),
    render: (done) => <Switcher model={model} close={done} pick={pick} />,
  });
}
