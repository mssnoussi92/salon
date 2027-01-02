// The sheet of the other sources (US-65; 05 §4.11.7), from ⋯ More → Other sources while something
// starts, plays or has failed, or Other sources… on the failure's panel: the title and the item's,
// the first source ("Playing", or "Try again"), then every other saved account in the user's order
// with its copies, each under its own name and labelled when it isn't a sure match, or its one word;
// the foot line says how copies are found. On the TV the kit's side sheet (UI-18), a row for each account and for each
// of its copies; on the desktop a side sheet at the inline end, 480 px, with ✕; the kit's bottom sheet on the phone, 480 px wide on a
// tablet, its title in line with the rows. The focus starts on the first copy not tried yet, or not playing (moved
// there once when it arrives, if it is still on the first row), else the first row; Up and Down walk
// the rows, OK plays, Back closes it and the focus goes back to what opened it. The list is a plain
// one, not UI-04's VirtualList: it holds the saved accounts (a household's handful) and their few
// copies, never a catalogue.
// Choosing a copy closes the sheet, then plays it through the policy (the lease lets the playing
// or failed stream go first); the notice and the source line follow (./sources.tsx).
// It loads after the picture, with the player's other sheets (./sheets.ts, CHORE-SIZE-18).
import type { AccountView, SourceCandidate } from '@salon/core/app';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';
import { Sheet } from '../../components/overlays.tsx';
import { SideSheet, type SideSheetRow } from '../../components/side-sheet.tsx';
import { Spinner } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { Overlays } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import type { PlayerModel } from './player-model.ts';
import {
  COPY_LABEL_KEYS,
  nicknameOf,
  sheetRows,
  SOURCE_WORD_KEYS,
  type PlayerSourcesModel,
  type SheetRow,
} from './sources-model.ts';
import styles from './sources.module.css';

/** The kit's look of a control: the ring, the TV fill, hover and press (UI-02a). */
const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

const SHEET_ID = 'player-sources';
const TITLE_ID = `${SHEET_ID}-title`;
const ORIGIN_ID = `${SHEET_ID}.origin`;
const copyId = (key: string): string => `${SHEET_ID}.${key}`;

/**
 * A row that plays a source: its words, and "Playing" or "Try again" at its end. The one playing
 * stays focusable (Up and Down walk every row) and does nothing.
 */
function SourceRow(props: {
  readonly id: string;
  readonly children: ComponentChildren;
  readonly side?: string;
  readonly playing: boolean;
  readonly onPress: () => void;
}) {
  const ref = useControl(props.id, undefined);
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.choice, props.playing && styles.playing, ...CONTROL)}
      aria-disabled={props.playing ? 'true' : undefined}
      onClick={() => {
        if (!props.playing) props.onPress();
      }}
    >
      <span class={styles.choiceWords}>{props.children}</span>
      {props.side !== undefined && <span class={styles.side}>{props.side}</span>}
    </button>
  );
}

function Rows(props: {
  readonly rows: readonly SheetRow[];
  readonly sources: PlayerSourcesModel;
  readonly close: () => void;
}) {
  const { rows, sources, close } = props;
  const { t } = useTranslator();
  const accounts = useStore(sources.accounts);
  return (
    <div class={styles.rows}>
      {rows.map((row) => {
        const name = nicknameOf(
          accounts,
          row.kind === 'copy' ? row.candidate.accountId : row.accountId,
        );
        if (row.kind === 'origin') {
          return (
            <div key={row.key} class={styles.first}>
              <SourceRow
                id={ORIGIN_ID}
                playing={row.playing}
                side={t(row.playing ? 'player.sources.playing' : 'player.sources.retry')}
                onPress={() => {
                  close();
                  sources.retry();
                }}
              >
                <bdi class={styles.accountName}>{name}</bdi>
              </SourceRow>
            </div>
          );
        }
        if (row.kind === 'account') {
          const word =
            row.word !== null
              ? t(SOURCE_WORD_KEYS[row.word])
              : row.busy
                ? t('player.sources.busy')
                : null;
          return (
            <p key={row.key} class={styles.account}>
              <bdi class={styles.accountName}>{name}</bdi>
              {word !== null && (
                <span class={styles.side}>
                  {row.word === 'looking' && <Spinner size="inline" delayed={false} />}
                  <span>{word}</span>
                </span>
              )}
            </p>
          );
        }
        const { candidate, label } = row;
        return (
          <SourceRow
            key={row.key}
            id={copyId(row.key)}
            playing={row.playing}
            {...(row.playing ? { side: t('player.sources.playing') } : {})}
            onPress={() => {
              close();
              sources.choose(candidate);
            }}
          >
            <ProviderText text={candidate.item.name} as="span" class={styles.copyName} />
            {label !== null && (
              <span class={UTILITY_CLASSES.secondary}>{t(COPY_LABEL_KEYS[label])}</span>
            )}
          </SourceRow>
        );
      })}
    </div>
  );
}

const isSame = (copy: SourceCandidate, other: SourceCandidate | undefined): boolean =>
  copy.accountId === other?.accountId && copy.itemKey === other.itemKey;

/**
 * The rows of the TV (05 §4.11.7): every one says its account. An account without a copy keeps one, with its
 * word; one with several has one for each, under which stands which.
 */
function tvRows(
  rows: readonly SheetRow[],
  views: readonly AccountView[],
  t: Translator['t'],
  then: (act: (sources: PlayerSourcesModel) => void) => () => void,
): readonly SideSheetRow[] {
  const out: SideSheetRow[] = [];
  const busy = new Set(
    rows.flatMap((row) => (row.kind === 'account' && row.busy ? [row.accountId] : [])),
  );
  for (const row of rows) {
    const { key: id } = row;
    if (row.kind === 'copy') {
      const { candidate, label, playing } = row;
      const line = [
        isolate(candidate.item.name),
        ...(label === null ? [] : [t(COPY_LABEL_KEYS[label])]),
      ];
      out.push({
        id,
        icon: 'play',
        label: isolate(nicknameOf(views, candidate.accountId)),
        line: line.join(' · '),
        ...(playing
          ? { value: t('player.sources.playing') }
          : busy.has(candidate.accountId)
            ? { value: t('player.sources.busy') }
            : {}),
        onPress: then((sources) => {
          if (!playing) sources.choose(candidate);
        }),
      });
      continue;
    }
    const label = isolate(nicknameOf(views, row.accountId));
    if (row.kind === 'origin') {
      out.push({
        id,
        icon: 'play',
        label,
        value: t(row.playing ? 'player.sources.playing' : 'player.sources.retry'),
        onPress: then((sources) => {
          if (!row.playing) sources.retry();
        }),
      });
    } else if (row.word !== null) {
      out.push({
        id,
        icon: 'play',
        label,
        value: t(SOURCE_WORD_KEYS[row.word]),
        disabled: true,
        onPress: () => undefined,
      });
    }
  }
  return out;
}

function SourcesSheet(props: {
  readonly model: PlayerModel;
  readonly sources: PlayerSourcesModel;
  readonly list: NonNullable<ReturnType<PlayerSourcesModel['list']>>;
  readonly close: () => void;
}) {
  const { sources, list, close } = props;
  const { t } = useTranslator();
  const mode = useUiMode();
  const { engine, scoped } = useFocusEngine();
  const found = useStore(list.rows);
  const rows = sheetRows(list, found);
  // OK on it plays something else: the surest copy offered, else one of an account not tried, else the first that
  // isn't playing (05 §4.11.7).
  const run = useStore(sources.run);
  const tried = useStore(sources.stops).map((stop) => stop.accountId);
  const [offer] = run.s === 'offers' ? run.offers : [];
  const copies = rows.flatMap((row) => (row.kind === 'copy' && !row.playing ? [row] : []));
  const first =
    copies.find(({ candidate }) => isSame(candidate, offer)) ??
    copies.find(({ candidate }) => !tried.includes(candidate.accountId)) ??
    copies[0];
  const firstId = first === undefined ? null : copyId(first.key);
  // That copy takes the focus once, as it arrives, if the focus is still on the first row where
  // the sheet opened (05 §4.11.7: "opens with the focus on the first copy").
  const moved = useRef(firstId !== null);
  useLayoutEffect(() => {
    if (moved.current || firstId === null) return;
    moved.current = true;
    if (engine.focused.get()?.id === scoped(ORIGIN_ID)) engine.focus(scoped(firstId));
  }, [engine, scoped, firstId]);
  const entry = firstId ?? ORIGIN_ID;
  const views = useStore(sources.accounts);
  if (mode === 'tv') {
    return (
      <SideSheet
        id={SHEET_ID}
        titleId={TITLE_ID}
        title={t('player.options.sources')}
        start={first?.key ?? 'origin'}
        groups={[
          {
            id: 'copies',
            body: <ProviderText text={list.origin.item.title} as="p" class={styles.subtitle} />,
            rows: tvRows(rows, views, t, (act) => () => {
              close();
              act(sources);
            }),
          },
          { id: 'foot', body: <p class={styles.foot}>{t('player.sources.foot')}</p> },
        ]}
        onClose={close}
      />
    );
  }
  const body = (
    <>
      <ProviderText text={list.origin.item.title} as="p" class={styles.subtitle} />
      <Rows rows={rows} sources={sources} close={close} />
      <p class={styles.foot}>{t('player.sources.foot')}</p>
    </>
  );
  if (mode === 'touch') {
    return (
      <div class={styles.touch}>
        <Sheet
          id={SHEET_ID}
          titleId={TITLE_ID}
          title={t('player.options.sources')}
          onClose={close}
          defaultChild={entry}
        >
          {body}
        </Sheet>
      </div>
    );
  }
  return (
    // A side sheet at the inline end (05 §4.11.7): a click beside it closes it as Back does; a
    // press there leaves the focus where it is (05 §5.3 rule 1).
    <div
      class={styles.beside}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <FocusZone
        id={SHEET_ID}
        type="trap"
        layout="column"
        defaultChild={entry}
        class={styles.panel}
      >
        <div class={styles.head}>
          <h2 id={TITLE_ID} class={styles.title}>
            {t('player.options.sources')}
          </h2>
          {mode === 'desktop' && (
            <Button
              id={`${SHEET_ID}.close`}
              label={t('components.close')}
              icon="close"
              iconOnly
              variant="ghost"
              onPress={close}
            />
          )}
        </div>
        <div class={styles.scroll}>{body}</div>
      </FocusZone>
    </div>
  );
}

/**
 * Opens the sheet over the player (⋯ More → Other sources, or Other sources… on the panel): a find
 * over every other account, aborted when it closes. Nothing when there is nothing to list.
 */
export function openSourcesSheet(overlays: Overlays, model: PlayerModel): void {
  const { sources } = model;
  if (sources === null) return;
  const ac = new AbortController();
  const list = sources.list(ac.signal);
  if (list === null) {
    ac.abort();
    return;
  }
  overlays.openDialog({
    labelledBy: TITLE_ID,
    onClose: () => ac.abort(),
    render: (close) => <SourcesSheet model={model} sources={sources} list={list} close={close} />,
  });
}
