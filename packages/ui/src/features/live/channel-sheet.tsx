// A channel's sheet (UI-17; J6; 05 §4.6, §2.17): its plate and its name, the favourite first, the accounts
// that have it when there are several, and its evening. A long press on touch; on the laptop Right, ⋯ or a
// right click. On the phone the sources are one row that names them and opens their list, and the evening
// comes last on every touch screen, because its length isn't known; the laptop has it before the sources.
import type { ChannelSource } from '@salon/core/app';
import type { OverlayController } from '../../shell/overlays.ts';
import { cx, useControl } from '../../components/control.ts';
import { Plate } from '../../components/plate.tsx';
import { SideSheet, type SideSheetGroup, type SideSheetRow } from '../../components/side-sheet.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { useTouchLayout } from '../../shell/touch-layout.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { useNamedSources, type NamedSource } from './across.tsx';
import { eveningOf, isTonight, type EveningLine } from './evening.ts';
import type { LiveEntry, LiveTv } from './live-view.ts';
import styles from './page.module.css';

const CHANNEL_SHEET = 'live-channel';
const SOURCES_SHEET = 'live-sources';
const NONE: readonly ChannelSource[] = [];

interface SheetProps<E extends LiveEntry, R> {
  readonly model: LiveTv<E, R>;
  readonly row: R;
  readonly close: () => void;
}

export function openChannelSheet<E extends LiveEntry, R>(
  overlays: OverlayController,
  model: LiveTv<E, R>,
  row: R,
): void {
  overlays.openDialog({
    labelledBy: `${CHANNEL_SHEET}-title`,
    render: (close) => <ChannelSheet model={model} row={row} close={close} />,
  });
}

/** One row per account, in the order they play; OK plays the channel from it (US-67b). */
function useSourceRows<E extends LiveEntry, R>(
  { model, row }: SheetProps<E, R>,
  sources: readonly NamedSource[],
  close: () => void,
): readonly SideSheetRow[] {
  const { t } = useTranslator();
  return sources.map(({ key, source, name, which }, i) => ({
    id: `source-${key}`,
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

function ChannelSheet<E extends LiveEntry, R>(props: SheetProps<E, R>) {
  const { model, row, close } = props;
  const { t } = useTranslator();
  const { overlays } = useApp();
  const mode = useUiMode();
  const layout = useTouchLayout(mode);
  const starred = useStore(model.starred)(row);
  const programmes = useStore(model.programmes);
  const now = useStore(model.now);
  const evening = eveningOf(programmes.get(model.epgKeyOf(row)), now);
  const sources = useNamedSources(model.across?.sourcesOf(row) ?? NONE);
  const sourceRows = useSourceRows(props, sources, close);
  const { title, image } = model.itemOf(row);

  const groups: SideSheetGroup[] = [];
  if (model.stars) {
    groups.push({
      id: 'favourite',
      rows: [
        {
          id: 'favourite',
          icon: starred ? 'star-filled' : 'star',
          label: t(starred ? 'live.sheet.remove' : 'live.sheet.add'),
          onPress: () => {
            close();
            model.toggleFavourite(row);
          },
        },
      ],
    });
  }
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
      body: <Evening lines={evening} />,
    };
    if (mode === 'touch') groups.push(tonight);
    else groups.splice(model.stars ? 1 : 0, 0, tonight);
  }
  return (
    <SideSheet
      id={CHANNEL_SHEET}
      titleId={`${CHANNEL_SHEET}-title`}
      title={title}
      art={
        <span class={styles.sheetArt}>
          <Plate name={title} logo={image} class={styles.sheetPlate} />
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

function SourcesSheet<E extends LiveEntry, R>(
  props: SheetProps<E, R> & {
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

/** One line per programme, with its start and its end; the one on now on a piece tinted up to the hour. */
function Evening({ lines }: { readonly lines: readonly EveningLine[] }) {
  const { t, format } = useTranslator();
  return (
    <ul class={styles.evening}>
      {lines.map(({ programme: { title, start, end }, past }) => (
        <li
          key={start}
          class={cx(styles.eveningLine, past !== undefined && styles.eveningNow)}
          {...(past === undefined ? {} : { style: { '--past': past.toFixed(4) } })}
        >
          <span class={cx(styles.eveningHours, UTILITY_CLASSES.tabularNums)}>
            {t('live.span', format.time(start), format.time(end))}
          </span>
          <ProviderText as="span" text={title} class={styles.eveningTitle} />
        </li>
      ))}
    </ul>
  );
}
