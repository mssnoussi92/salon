// The evening grid on the TV (UI-14; 05 §2.17, §4.5): what the household's channels show now and next,
// under their hours and across the line of the hour it is. Where a programme stands is evening.ts's. Five
// rows stand on the table; the rest come by row, by one transform, and what isn't there is neither drawn
// nor asked for. The rows have their height from the start, so nothing moves when programmes arrive; the
// programme on now and the channel without any are one control, so the focus stays under it.
import type { Programme } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { FocusSource, FocusTarget } from '@salon/focus';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { cx, useControl } from '../../components/control.ts';
import { minuteOf } from '../../components/ends-at.tsx';
import { Plate } from '../../components/plate.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { openChannelSheet } from '../live/channel-sheet.tsx';
import { useCardAccount, useHomeModel } from './cards.tsx';
import { LONG_LINE_MS, layoutEvening, type EveningPiece, type EveningRow } from './evening.ts';
import type { EveningChannel } from './evening-programmes.ts';
import { eveningSheet } from './evening-sheet.ts';
import { eveningChannel } from './rows.ts';
import styles from './tv-home.module.css';
import type { HomeChannel } from './types.ts';

/** 05 §2.17: 20 rows at most, 5 on the table at once. */
const ROWS_MOST = 20;
export const ROWS_AT_ONCE = 5;

/** The line of time, in TV px: from 266 to the safe area at 1824. Its pieces are set in rem. */
const LINE = 1558;
/** What runs off the line's end goes to the TV's: as far as the safe area is wide. */
const RUNS_OFF = 96;
/** The words of a channel without a programme now end this far before what comes next. */
const BARE_LEAST = 176;
const GAP = 16;

const rem = (px: number): string => `${String(Math.round(px * 100) / 1600)}rem`;

/** A favourite channel, and as its programmes are asked for. */
export interface Shown {
  readonly channel: HomeChannel;
  readonly asked: EveningChannel;
}

export const shownOf = (channels: readonly HomeChannel[]): readonly Shown[] =>
  channels.slice(0, ROWS_MOST).flatMap((channel) => {
    const asked = eveningChannel(channel);
    return asked === null ? [] : [{ channel, asked }];
  });

/** What the remote is on, in a row: the plate, the programme on now (or the channel), the next one. */
export type EveningPart = 'plate' | 'now' | 'next';
const ID = /^evening\.(.+)\.(plate|now|next)$/;

/** The channel and the part a focus ID (without its scope) names; null for another row's. */
export function eveningPart(
  id: string,
): { readonly key: string; readonly part: EveningPart } | null {
  const [, key, part] = ID.exec(id) ?? [];
  return key === undefined ? null : { key, part: part as EveningPart };
}

const SPAN = { ms: LONG_LINE_MS, size: LINE } as const;

/** What a channel shows now and next. */
export const rowOf = (programmes: readonly Programme[] | undefined, now: number): EveningRow =>
  layoutEvening([programmes], now, SPAN).rows[0] ?? { now: null, next: null };

/** A row's plate says the channel and all it shows; its programmes, each its own. */
function spoken(name: string, { now, next }: EveningRow, { t, format }: Translator): string {
  return [
    name,
    now && t('home.evening.on', now.programme.title, format.time(now.programme.end)),
    next && t('home.evening.next', next.programme.title, format.time(next.programme.start)),
  ]
    .filter((part) => part !== null)
    .join(', ');
}

const placed = ({ start, size, runsOff }: EveningPiece) => ({
  left: rem(start),
  inlineSize: rem(size + (runsOff ? RUNS_OFF : 0)),
});

/**
 * Its keys are not the browser's own stops (`tabIndex`), as the cards aren't: a row that isn't on the
 * table is only out of sight, and Tab would scroll the page to it.
 */
function GridRow(props: {
  readonly shown: Shown;
  readonly row: EveningRow;
  /** The hour it is, on the line. */
  readonly now: number;
  readonly order: number;
  readonly off: boolean;
  readonly awake: boolean;
  readonly onSheet: (shown: Shown) => void;
}) {
  const { channel, asked } = props.shown;
  const { now, next } = props.row;
  // Once it has been in sight a plate stays: the next visit has nothing to build or to load.
  const seen = useRef(false);
  seen.current ||= props.awake && !props.off;
  const model = useHomeModel();
  const translator = useTranslator();
  const { t, format } = translator;
  const { from = '' } = useCardAccount(channel);
  const { title, image } = asked.item;
  const id = `evening.${asked.key}`;
  // What is on now plays; the plate and what comes next open the channel's sheet (05 §2.17).
  const play = (): void => model.open(channel);
  const openSheet = (): void => props.onSheet(props.shown);
  const plate = useControl(`${id}.plate`, { order: 0 });
  const main = useControl(`${id}.now`, { order: 1 });
  const shownNext = now === null || next?.words === true ? next : null;
  const wide = next === null ? null : Math.max(BARE_LEAST, next.start - props.now - GAP);
  const past = now === null ? 0 : Math.min(1, Math.max(0, (props.now - now.start) / now.size));
  return (
    <>
      <button
        ref={plate}
        type="button"
        tabIndex={-1}
        class={cx(styles.plateKey, FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control)}
        aria-label={spoken(title, props.row, translator) + from}
        aria-haspopup="dialog"
        onClick={openSheet}
      >
        {seen.current && <Plate name={title} logo={image} class={styles.plate} />}
      </button>
      <div class={styles.time} dir="ltr">
        <button
          ref={main}
          type="button"
          tabIndex={-1}
          class={cx(
            now === null ? styles.bare : styles.piece,
            now?.runsOff === true && styles.runsOff,
            FOCUS_RING_CLASSES.ring,
            FOCUS_RING_CLASSES.fill,
            INTERACTION_CLASSES.control,
          )}
          style={
            now === null
              ? { left: rem(props.now + GAP), inlineSize: wide === null ? 'auto' : rem(wide) }
              : { ...placed(now), '--past': rem(past * now.size) }
          }
          aria-label={
            now === null
              ? title + from
              : t('home.evening.on', now.programme.title, format.time(now.programme.end)) + from
          }
          onClick={play}
        >
          {now === null ? (
            <ProviderText as="span" text={title} class={UTILITY_CLASSES.truncate} />
          ) : (
            now.words && (
              <ProviderText
                as="span"
                text={now.programme.title}
                class={cx(styles.pieceTitle, UTILITY_CLASSES.truncate)}
              />
            )
          )}
        </button>
        {shownNext !== null && (
          <Next
            id={`${id}.next`}
            piece={shownNext}
            from={now === null ? props.now + GAP + (wide ?? 0) : 0}
            end={from}
            onPress={openSheet}
          />
        )}
      </div>
    </>
  );
}

/** Words alone: "21:30 Its title", to the end of the line at most. */
function Next(props: {
  readonly id: string;
  readonly piece: EveningPiece;
  /** Not before this: the words of a channel without a programme now. */
  readonly from: number;
  readonly end: string;
  readonly onPress: () => void;
}) {
  const { programme } = props.piece;
  const { t, format } = useTranslator();
  const ref = useControl(props.id, { order: 2 });
  const start = Math.max(props.from, props.piece.start);
  if (LINE - start < BARE_LEAST) return null;
  const time = format.time(programme.start);
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      class={cx(
        styles.next,
        FOCUS_RING_CLASSES.ring,
        FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      style={{ left: rem(start + 8), maxInlineSize: rem(LINE - start - 8) }}
      aria-label={t('home.evening.next', programme.title, time) + props.end}
      aria-haspopup="dialog"
      onClick={props.onPress}
    >
      <span class={styles.nextTime}>{time}</span>
      <ProviderText as="span" text={programme.title} class={UTILITY_CLASSES.truncate} />
    </button>
  );
}

export interface EveningProps {
  readonly shown: readonly Shown[];
  readonly heading: string;
  readonly order: number;
  /** The first row on the table. */
  readonly top: number;
  readonly onTop: (top: number) => void;
  /** The grid has been on the table: its logos may be asked for. */
  readonly awake: ReadableStore<boolean>;
}

export function EveningGrid(props: EveningProps) {
  const { shown, top, onTop } = props;
  const awake = useStore(props.awake);
  const model = useHomeModel();
  const { format } = useTranslator();
  const { scoped } = useFocusEngine();
  const { clock, overlays } = useApp();
  const now = useStore(minuteOf(clock));
  const sheet = useMemo(() => eveningSheet(model, clock), [model, clock]);
  const programmes = useStore(model.evening.programmes);
  const track = useRef<HTMLDivElement>(null);
  const evening = useMemo(
    () =>
      layoutEvening(
        shown.map(({ asked }) => programmes.get(asked.key)),
        now,
        SPAN,
      ),
    [shown, programmes, now],
  );

  /** Puts the rows from `first` on the table: before the focus goes there, in the key's own frame. */
  const place = (first: number): void => {
    const el = track.current;
    if (el === null) return;
    el.style.transform = first === 0 ? '' : `translateY(${String(first * -7.25)}rem)`;
    [...el.querySelectorAll('[data-row]')].forEach((row, i) =>
      row.toggleAttribute('data-off', i < first || i >= first + ROWS_AT_ONCE),
    );
  };
  const reveal = (at: FocusTarget, source: FocusSource): void => {
    if (source === 'pointer') return;
    const on = eveningPart(at.id.slice(scoped('').length));
    const index = shown.findIndex(({ asked }) => asked.key === on?.key);
    if (index === -1) return;
    const first = Math.min(index, Math.max(top, index - ROWS_AT_ONCE + 1));
    place(first);
    if (first !== top) onTop(first);
  };
  // A channel that goes takes its row: the rows after it come up.
  const first = Math.max(0, Math.min(top, shown.length - ROWS_AT_ONCE));
  useLayoutEffect(() => {
    if (first !== top) onTop(first);
  }, [first, top, onTop]);

  const titleId = scoped('title-evening');
  return (
    <>
      <div class={styles.head}>
        <h2 id={titleId} class={styles.heading}>
          {props.heading}
        </h2>
        <div class={styles.hours} dir="ltr" aria-hidden="true">
          {evening.hours
            // Clear of the hour it is, which is wider than it is near.
            .filter((hour) => Math.abs(hour.at - evening.at) > 110)
            .map((hour) => (
              <span key={hour.time} class={styles.hour} style={{ left: rem(hour.at) }}>
                {format.time(hour.time)}
              </span>
            ))}
          <span class={cx(styles.hour, styles.nowHour)} style={{ left: rem(evening.at) }}>
            {format.time(now)}
          </span>
        </div>
      </div>
      <div class={styles.lines}>
        <div
          class={styles.lineBox}
          dir="ltr"
          aria-hidden="true"
          style={{ '--rows': String(Math.min(ROWS_AT_ONCE, shown.length)) }}
        >
          <span class={styles.nowLine} style={{ left: rem(evening.at) }} />
        </div>
        <div ref={track} class={styles.track}>
          <FocusZone id="row.evening" layout="column" order={props.order} reveal={reveal}>
            {shown.map((each, i) => {
              const off = i < first || i >= first + ROWS_AT_ONCE;
              return (
                <div key={each.asked.key} class={styles.row} data-row data-off={off || undefined}>
                  <FocusZone
                    id={`evening.${each.asked.key}`}
                    layout="row"
                    order={i}
                    rememberLast={false}
                    defaultChild={`evening.${each.asked.key}.now`}
                    class={styles.rowKeys}
                  >
                    <GridRow
                      shown={each}
                      row={evening.rows[i] ?? NOTHING}
                      now={evening.at}
                      order={i}
                      off={off}
                      awake={awake}
                      onSheet={(row) => openChannelSheet(overlays, sheet, row)}
                    />
                  </FocusZone>
                </div>
              );
            })}
          </FocusZone>
        </div>
      </div>
    </>
  );
}

const NOTHING: EveningRow = { now: null, next: null };
