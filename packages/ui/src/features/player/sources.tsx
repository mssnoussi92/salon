// Other sources in the player (US-65; 05 §4.11.7; ADR-0020 §3), with two or more saved accounts:
// - the failure panel's part (`SourceOffers`), under its actions, above the bottom row (US-51c):
//   "Looking in your other accounts…", up to 3 "Play from “‹nickname›”" offers (sure matches
//   first, the others labelled), "Trying “‹nickname›”…", "Not in your other accounts" or "Also
//   tried: …", and **Other sources…** in every one of these states. The panel's first action keeps
//   the focus while they arrive: Down reaches the offers, then Other sources…, then the bottom row.
//   A row of buttons on TV and the desktop; on touch, the phone's and the tablet's, full-width
//   buttons one above the other, and on a phone held sideways one row of equal widths;
// - the notice (`SourceNotice`), "Now playing from “‹nickname›”", 4 s at the top, passive, never
//   focused, read politely by screen readers (the status bar's live region);
// - the source line (`SourceLine`), " · ‹nickname›" after the title in secondary text, under it
//   and without the dot on a phone upright (BUG-PLY-14);
// - the sheet (`openSourcesSheet`), from ⋯ More → Other sources while something starts, plays or
//   has failed, or Other sources… on the panel: the title and the item's, the first source
//   ("Playing", or "Try again"), then every other saved account in the user's order with its
//   copies, each under its own name and labelled when it isn't a sure match, or its one word; the
//   foot line says how copies are found. A side sheet at the inline end, 480 px, on TV and the
//   desktop (✕ on the desktop; Back everywhere); the kit's bottom sheet on the phone, 480 px wide
//   on a tablet, its title in line with the rows. The focus starts on the first copy not playing
//   (moved there once when it arrives, if it is still on the first row), else the first row; Up
//   and Down walk the rows, OK plays, Back closes it and the focus goes back to what opened it.
//   The list is a plain one, not UI-04's VirtualList: it holds the saved accounts (a household's
//   handful) and their few copies, never a catalogue.
// Choosing a copy closes the sheet, then plays it through the policy (the lease lets the playing
// or failed stream go first); the notice and the source line follow.
import { writable, type ReadableStore } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';
import { Sheet } from '../../components/overlays.tsx';
import { Spinner } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { Overlays } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import type { PlayerModel } from './player-model.ts';
import playerStyles from './player.module.css';
import {
  COPY_LABEL_KEYS,
  copyLabel,
  nicknameOf,
  sheetRows,
  type PlayerSourcesModel,
  type SheetRow,
} from './sources-model.ts';
import styles from './sources.module.css';

const NO_NAME: ReadableStore<string | null> = writable(null);

/** Other sources… on the panel: the last control of the failure's part (Down stays there). */
export const SOURCES_LAST = 'sources-more';

/** The kit's look of a control: the ring, the TV fill, hover and press (UI-02a). */
const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

/**
 * The panel's part under its actions (05 §4.11.7 "Ask me", "Switch automatically"), while the
 * policy handles this screen's failure; nothing otherwise. `openSheet`: Other sources….
 */
export function SourceOffers(props: {
  readonly sources: PlayerSourcesModel;
  readonly openSheet: () => void;
}) {
  const { sources, openSheet } = props;
  const { t } = useTranslator();
  const run = useStore(sources.run);
  const accounts = useStore(sources.accounts);
  const line = sources.lineOf(run);
  if (run.s === 'idle' || line === null) return null;
  const name = (id: (typeof line.accounts)[number]): string => nicknameOf(accounts, id);
  const offers = run.s === 'offers' ? run.offers : [];
  const origin = run.failure.ctx.origin ?? run.failure.ctx;
  let words: string | null = null;
  if (line.line === 'looking') words = t('player.sources.looking');
  else if (line.line === 'trying' && line.accounts[0] !== undefined) {
    words = t('player.sources.trying', name(line.accounts[0]));
  } else if (line.line === 'not-found') words = t('player.sources.none');
  else if (line.line === 'also-tried') {
    words = t('player.sources.tried', line.accounts.map((id) => isolate(name(id))).join(', '));
  }
  const busy = line.line === 'looking' || line.line === 'trying';
  return (
    <div class={styles.offers}>
      <p class={styles.line} role="status">
        {words !== null && busy && <Spinner size="inline" delayed={false} />}
        {words !== null && <span>{words}</span>}
      </p>
      <FocusZone id="sources" layout="column" class={styles.choices} order={1}>
        {offers.length > 0 && (
          <FocusZone id="offers" layout="row" class={styles.row} rememberLast={false}>
            {offers.map((offer, i) => {
              const label = copyLabel(offer, origin);
              const words = t('player.sources.offer', name(offer.accountId));
              return (
                <Button
                  key={`${offer.accountId}-${offer.itemKey}`}
                  id={`offer-${String(i)}`}
                  label={label === null ? words : `${words} · ${t(COPY_LABEL_KEYS[label])}`}
                  onPress={() => sources.choose(offer)}
                  class={styles.offer}
                />
              );
            })}
          </FocusZone>
        )}
        <Button
          id={SOURCES_LAST}
          label={t('player.sources.more')}
          variant="ghost"
          haspopup="dialog"
          onPress={openSheet}
          class={styles.more}
          // Under the offers by keys too: they register after it, once found.
          focus={{ order: 1 }}
        />
      </FocusZone>
    </div>
  );
}

/** "Now playing from “‹nickname›”" for 4 s once a copy plays (05 §4.11.7): passive, never focused. */
export function SourceNotice({ sources }: { readonly sources: PlayerSourcesModel }) {
  const { t } = useTranslator();
  const name = useStore(sources.notice);
  if (name === null) return null;
  return (
    <p class={cx(playerStyles.status, styles.notice)}>
      <Icon name="info" />
      <span>{t('player.sources.notice', name)}</span>
    </p>
  );
}

/** The nickname the source line shows now, or null with one saved account: no line. */
export const useSourceName = (model: PlayerModel): string | null =>
  useStore(model.sources?.source ?? NO_NAME);

/**
 * The source line's account (05 §4.11.3, §4.11.4: "‹title› · ‹nickname›"), after a title, in
 * secondary text: two or more saved accounts only.
 */
export function SourceLine(props: {
  readonly model: PlayerModel;
  readonly class?: string | undefined;
}) {
  const name = useSourceName(props.model);
  if (name === null) return null;
  return (
    <span class={cx(styles.source, UTILITY_CLASSES.truncate, props.class)}>
      <span class={styles.dot} aria-hidden="true">
        ·
      </span>
      <span class={UTILITY_CLASSES.visuallyHidden}>{', '}</span>
      <bdi>{name}</bdi>
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// The sheet
// ---------------------------------------------------------------------------------------------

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

const WORD_KEYS = {
  looking: 'player.sources.word.looking',
  'not-found': 'player.sources.word.notfound',
  'too-large': 'player.sources.word.toolarge',
  'no-answer': 'player.sources.word.noanswer',
  expired: 'player.sources.word.expired',
  disabled: 'player.sources.word.disabled',
  'login-missing': 'player.sources.word.loginmissing',
} as const;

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
            row.word !== null ? t(WORD_KEYS[row.word]) : row.busy ? t('player.sources.busy') : null;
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
            {label !== null && <span class={styles.label}>{t(COPY_LABEL_KEYS[label])}</span>}
          </SourceRow>
        );
      })}
    </div>
  );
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
  // The first copy that isn't the one playing: OK on it plays something else.
  const first = rows.find((row) => row.kind === 'copy' && !row.playing);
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
          title={t('player.sources.title')}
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
            {t('player.sources.title')}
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
