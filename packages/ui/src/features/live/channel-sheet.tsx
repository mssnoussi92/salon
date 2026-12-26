// A channel's sheet (UI-17; J6; 05 §4.6, §2.17): its plate and its name, the favourite first, the accounts
// that have it when there are several, and its evening. A long press on touch; on the TV and the laptop
// Right, a right click or, on the laptop, ⋯. On the phone the sources are one row that names them and opens
// their list, and the evening comes last on every touch screen, because its length isn't known; the TV and
// the laptop have it before the sources. It takes no focus, so on the TV it is six lines, which stand whole
// over the sheet's foot: nothing could scroll to a line under it.
import type { ChannelSource } from '@salon/core/app';
import type { InputEvent } from '@salon/core/ports';
import { isArrow, toLogicalDir, type ActionResult } from '@salon/focus';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import type { Overlays } from '../../shell/types.ts';
import { cx, useControl } from '../../components/control.ts';
import { Plate } from '../../components/plate.tsx';
import { SideSheet, type SideSheetGroup, type SideSheetRow } from '../../components/side-sheet.tsx';
import { Thread } from '../../components/thread.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { useTouchLayout } from '../../shell/touch-layout.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { useCategoryPress } from '../languages/category-options.tsx';
import { useNamedSources, type NamedSource } from './across.tsx';
import styles from './channel-sheet.module.css';
import { eveningOf, isTonight, type EveningLine } from './evening.ts';
import type { AcrossAccounts, LiveEntry, LiveTv } from './live-view.ts';

const CHANNEL_SHEET = 'live-channel';
const SOURCES_SHEET = 'live-sources';
const NONE: readonly ChannelSource[] = [];
const OPEN = 'data-open';
/** The evening's lines on the TV, as drawn; elsewhere evening.ts's. */
export const TV_LINES = 6;

/**
 * What the sheet needs of the screen that opens it: Live TV's model has it all, and another list of
 * channels (Home's evening) can give the same without being Live TV.
 */
export interface SheetChannels<R> extends Pick<
  LiveTv<LiveEntry, R>,
  'programmes' | 'now' | 'starred' | 'stars' | 'itemOf' | 'epgKeyOf' | 'toggleFavourite' | 'play'
> {
  readonly across?: Pick<AcrossAccounts<R>, 'sourcesOf' | 'playFrom'>;
  /** "Watch the channel now" comes first: OK on what opened the sheet doesn't play it (05 §2.17). */
  readonly watch?: boolean;
}

interface SheetProps<R> {
  readonly model: SheetChannels<R>;
  readonly row: R;
  readonly close: () => void;
}

/**
 * Opens it from the control that has the focus, which has the focus again once it is closed. Returns what
 * closes it.
 */
export function openChannelSheet<R>(
  overlays: Overlays,
  model: SheetChannels<R>,
  row: R,
): () => void {
  // The row it is about keeps a light ground on the TV while the sheet has the focus (tv.module.css).
  const opener = document.activeElement;
  opener?.setAttribute(OPEN, '');
  return overlays.openDialog({
    labelledBy: `${CHANNEL_SHEET}-title`,
    onClose: () => opener?.removeAttribute(OPEN),
    render: (close) => <ChannelSheet model={model} row={row} close={close} />,
  });
}

/**
 * What opens it in a list of channels: `press` for the list's box, a right click or a long press on a row;
 * `onAction` for the list, the arrow toward the end of a row (05 §4.6, J6; not on touch).
 */
export function useChannelSheet<R>(model: SheetChannels<R>, rows: readonly R[]) {
  const { overlays } = useApp();
  const { dir } = useTranslator();
  const shown = useRef<(() => void) | undefined>(undefined);
  const open = useMemo(
    () =>
      (row: R): void => {
        shown.current = openChannelSheet(overlays, model, row);
      },
    [overlays, model],
  );
  // It goes with the list it is about: the one over a channel closes by itself (05 §4.11.3).
  useLayoutEffect(() => () => shown.current?.(), []);
  const press = useCategoryPress((index) => rows[index], open);
  const onAction = (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    if (!isArrow(event.action) || toLogicalDir(event.action, dir) !== 'next') return undefined;
    const row = at.index === undefined ? undefined : rows[at.index];
    // Held, the arrow that brought the focus here opens nothing.
    if (event.phase === 'down' && row !== undefined) open(row);
    return true;
  };
  return { open, press, onAction };
}

/** One row per account, in the order they play; OK plays the channel from it (US-67b). */
function useSourceRows<R>(
  { model, row }: SheetProps<R>,
  sources: readonly NamedSource[],
  close: () => void,
): readonly SideSheetRow[] {
  const { t } = useTranslator();
  const tv = useUiMode() === 'tv';
  return sources.map(({ key, source, name, which }, i) => ({
    id: `source-${key}`,
    ...(tv ? { icon: 'play' as const } : {}),
    label: isolate(name),
    ...(i === 0 ? { note: t('live.sources.first') } : {}),
    ...(which === undefined ? {} : { value: which }),
    onPress: () => {
      close();
      if (i === 0) model.play(row);
      else model.across?.playFrom(row, source);
    },
  }));
}

function ChannelSheet<R>(props: SheetProps<R>) {
  const { model, row, close } = props;
  const { t } = useTranslator();
  const { overlays } = useApp();
  const mode = useUiMode();
  const layout = useTouchLayout(mode);
  const starred = useStore(model.starred)(row);
  const programmes = useStore(model.programmes);
  const now = useStore(model.now);
  const tv = mode === 'tv';
  const lines = tv ? TV_LINES : undefined;
  const evening = eveningOf(programmes.get(model.epgKeyOf(row)), now, lines);
  const sources = useNamedSources(model.across?.sourcesOf(row) ?? NONE);
  const sourceRows = useSourceRows(props, sources, close);
  const { title, image } = model.itemOf(row);

  const groups: SideSheetGroup[] = [];
  const first: SideSheetRow[] = [];
  if (model.watch === true) {
    first.push({
      id: 'watch',
      icon: 'play',
      label: t('live.sheet.watch'),
      onPress: () => {
        close();
        model.play(row);
      },
    });
  }
  if (model.stars) {
    first.push({
      id: 'favourite',
      icon: starred ? 'star-filled' : 'star',
      label: t(starred ? 'live.sheet.remove' : 'live.sheet.add'),
      onPress: () => {
        close();
        model.toggleFavourite(row);
      },
    });
  }
  if (first.length > 0) groups.push({ id: 'favourite', rows: first });
  if (sources.length > 1) {
    const heading = t('live.sources.title', sources.length);
    groups.push(
      layout === 'phone' || layout === 'landscape'
        ? {
            id: 'sources',
            body: (
              <SourcesRow
                heading={heading}
                sources={sources}
                onPress={() =>
                  overlays.openDialog({
                    labelledBy: `${SOURCES_SHEET}-title`,
                    render: (back) => (
                      <SourcesSheet
                        {...props}
                        sources={sources}
                        close={() => {
                          back();
                          close();
                        }}
                        back={back}
                      />
                    ),
                  })
                }
              />
            ),
          }
        : { id: 'sources', heading, rows: sourceRows },
    );
  }
  if (evening.length > 0) {
    const tonight = {
      id: 'evening',
      heading: t(isTonight(now) ? 'live.sheet.tonight' : 'live.sheet.today'),
      body: <Evening lines={evening} tv={tv} />,
    };
    if (mode === 'touch') groups.push(tonight);
    else groups.splice(first.length > 0 ? 1 : 0, 0, tonight);
  }
  return (
    <SideSheet
      id={CHANNEL_SHEET}
      titleId={`${CHANNEL_SHEET}-title`}
      title={title}
      art={
        <span class={styles.art}>
          <Plate name={title} logo={image} class={styles.plate} />
        </span>
      }
      groups={groups}
      onClose={close}
    />
  );
}

/** The phone: "Sources", and under it the accounts in their order (05 §4.6). */
function SourcesRow(props: {
  readonly heading: string;
  readonly sources: readonly NamedSource[];
  readonly onPress: () => void;
}) {
  const { t } = useTranslator();
  const ref = useControl(`${CHANNEL_SHEET}.sources`, { order: 1 });
  const names = props.sources.map(({ name }, i) =>
    i === 0 ? `${isolate(name)} ${t('live.sources.first')}` : isolate(name),
  );
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.sourcesRow, FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control)}
      aria-haspopup="dialog"
      onClick={props.onPress}
    >
      <Icon name="sources" />
      <span class={styles.sourcesWords}>
        <span>{props.heading}</span>
        <span class={cx(styles.sourcesNames, UTILITY_CLASSES.truncate)}>{names.join(' • ')}</span>
      </span>
      <Icon name="chevron-end" />
    </button>
  );
}

function SourcesSheet<R>(
  props: SheetProps<R> & {
    readonly sources: readonly NamedSource[];
    readonly back: () => void;
  },
) {
  const { t } = useTranslator();
  const rows = useSourceRows(props, props.sources, props.close);
  return (
    <SideSheet
      id={SOURCES_SHEET}
      titleId={`${SOURCES_SHEET}-title`}
      title={t('live.sources.title', rows.length)}
      groups={[{ id: 'sources', rows }]}
      onClose={props.back}
    />
  );
}

/**
 * One line per programme, with its start and its end. The one on now has its thread under it on the TV;
 * elsewhere it stands on a piece tinted up to the hour (05 §2.17).
 */
export function Evening({
  lines,
  tv,
}: {
  readonly lines: readonly EveningLine[];
  readonly tv: boolean;
}) {
  const { t, format } = useTranslator();
  return (
    <ul class={cx(styles.evening, tv && styles.onTv)}>
      {lines.map(({ programme: { title, start, end }, past }) => (
        <li
          key={start}
          class={cx(styles.line, past !== undefined && (tv ? styles.now : styles.piece))}
          {...(past === undefined || tv ? {} : { style: { '--past': past.toFixed(4) } })}
        >
          <span class={cx(styles.hours, UTILITY_CLASSES.tabularNums)}>
            {t('live.sheet.span', format.time(start), format.time(end))}
          </span>
          <span class={styles.programme}>
            <ProviderText as="span" text={title} class={styles.title} />
            {tv && past !== undefined && <Thread at={past} size="small" class={styles.thread} />}
          </span>
        </li>
      ))}
    </ul>
  );
}
