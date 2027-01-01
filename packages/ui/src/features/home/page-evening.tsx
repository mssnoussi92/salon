// The favourite channels' evening on the phone, the Fold and the laptop (UI-14; 05 §2.17, §4.5): the
// grid on the Fold and the laptop, the "On now" pieces on the phone, one row of plates when no channel
// has a programme. Where a programme stands is evening.ts's; what is asked, and when, is
// evening-programmes.ts's: only for the rows on the screen, once Home has drawn them. The rows have
// their height from the start, so nothing moves when programmes arrive. A tap plays the channel.
import type { ItemKey } from '@salon/core/domain';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';
import { EndsAt, minuteOf } from '../../components/ends-at.tsx';
import { Plate } from '../../components/plate.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { ChannelCard, useCardAccount, useHomeModel } from './cards.tsx';
import {
  FOLD_LINE_MS,
  LONG_LINE_MS,
  isTonight,
  layoutEvening,
  onNow,
  type EveningPiece,
  type EveningRow,
} from './evening.ts';
import type { EveningChannel } from './evening-programmes.ts';
import { useInSight } from './in-sight.ts';
import styles from './page.module.css';
import { PageRail } from './page-rail.tsx';
import { rowReveal } from './reveal.ts';
import { eveningChannel } from './rows.ts';
import type { HomeChannel } from './types.ts';

/** The evening has at most 20 rows, 5 of them there at once (05 §2.17). */
const ROWS_MOST = 20;
const ROWS_AT_ONCE = 5;

/** A favourite channel, and as its programmes are asked for. */
interface Shown {
  readonly channel: HomeChannel;
  readonly asked: EveningChannel;
}

const shownOf = (channels: readonly HomeChannel[], most: number): readonly Shown[] =>
  channels.slice(0, most).flatMap((channel) => {
    const asked = eveningChannel(channel);
    return asked === null ? [] : [{ channel, asked }];
  });

/** The channel asked for beside those in sight, never alone: the laptop's last channel (h5a). */
export type Beside = EveningChannel | null;

/**
 * Asks for the programmes of the rows in sight, and again for one whose last known programme has ended.
 * Returns the `ref` of each row.
 */
function useProgrammesInSight(shown: readonly Shown[], beside: Beside, now: number) {
  const { evening } = useHomeModel();
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const rowRef = useInSight(setSeen);
  const inSight = shown.map(({ asked }) => asked).filter(({ key }) => seen.has(key));
  const wanted = beside === null || inSight.length === 0 ? inSight : [beside, ...inSight];
  const latest = useRef(wanted);
  latest.current = wanted;
  const keys = wanted.map(({ key }) => key).join('\n');
  useEffect(() => evening.show(latest.current), [evening, keys]);
  // The minute asks for nothing by itself: only a row with nothing left to show does (05 §2.17).
  useEffect(() => {
    const programmes = evening.programmes.get();
    const over = latest.current.some(
      ({ key }) => programmes.get(key)?.every(({ end }) => end <= now) === true,
    );
    if (over) evening.refresh();
  }, [evening, now]);
  return rowRef;
}

/** What a channel shows, for the name of its row: its name, the programme on now, the next one. */
function spoken(name: string, row: EveningRow | undefined, { t, format }: Translator): string {
  const { now = null, next = null } = row ?? {};
  return [
    name,
    now === null ? null : t('home.evening.on', now.programme.title, format.time(now.programme.end)),
    next === null
      ? null
      : t('home.evening.next', next.programme.title, format.time(next.programme.start)),
  ]
    .filter((part) => part !== null)
    .join(', ');
}

/** A place on the line, from its start: times run left to right in both writing directions. */
const at = (share: number): string => `${String(Math.round(share * 100) / 100)}%`;

function Piece({ piece, now }: { readonly piece: EveningPiece; readonly now: number }) {
  const past = Math.min(1, Math.max(0, (now - piece.start) / piece.size));
  return (
    <span
      class={cx(styles.piece, piece.runsOff && styles.runsOff)}
      style={{ left: at(piece.start), '--piece': at(piece.size), '--past': past.toFixed(4) }}
    >
      {piece.words && (
        <ProviderText
          as="span"
          text={piece.programme.title}
          class={cx(styles.pieceTitle, UTILITY_CLASSES.truncate)}
        />
      )}
    </span>
  );
}

function GridRow(props: {
  readonly shown: Shown;
  readonly row: EveningRow | undefined;
  readonly now: number;
  readonly order: number;
  readonly rowRef: (element: HTMLElement | null) => void;
}) {
  const { shown, row, rowRef } = props;
  const { channel, asked } = shown;
  const model = useHomeModel();
  const translator = useTranslator();
  const { from = '' } = useCardAccount(channel);
  const ref = useControl(`evening.${asked.key}`, { order: props.order });
  const { title, image } = asked.item;
  const next = row?.next ?? null;
  return (
    <div ref={rowRef} class={styles.channelRow}>
      <button
        ref={ref}
        type="button"
        class={cx(styles.channelKey, FOCUS_RING_CLASSES.ring)}
        aria-label={spoken(title, row, translator) + from}
        onClick={() => model.open(channel)}
      >
        <Plate name={title} logo={image} class={styles.rowPlate} />
        <span class={styles.rowLine} dir="ltr">
          {row?.now && <Piece piece={row.now} now={props.now} />}
          {next?.words === true && (
            <span class={styles.nextWords} style={{ left: at(next.start) }}>
              <span class={styles.nextTime}>{translator.format.time(next.programme.start)}</span>
              <ProviderText
                as="span"
                text={next.programme.title}
                class={cx(styles.nextTitle, UTILITY_CLASSES.truncate)}
              />
            </span>
          )}
          {!row?.now && next === null && (
            <span class={styles.channelName} style={{ left: at(props.now) }}>
              <ProviderText as="span" text={title} class={UTILITY_CLASSES.truncate} />
            </span>
          )}
        </span>
      </button>
    </div>
  );
}

/** The heading: "On now", from 18:00 "Tonight"; the channels' own when nobody says what they show. */
function useHeading(now: number, silent: boolean): string {
  const { t } = useTranslator();
  if (silent) return t('home.row.channels');
  return t(isTonight(now) ? 'home.tonight' : 'home.now');
}

interface EveningProps {
  readonly channels: readonly HomeChannel[];
  readonly order: number;
}

/** The grid: the Fold's across its two pages (1 h 30), the laptop's on the table (1 h 45). */
export function EveningGrid(
  props: EveningProps & { readonly line: 'fold' | 'laptop'; readonly beside: Beside },
) {
  const { channels, line } = props;
  const model = useHomeModel();
  const { t, format } = useTranslator();
  const { scoped } = useFocusEngine();
  const now = useStore(minuteOf(useApp().clock));
  const programmes = useStore(model.evening.programmes);
  const silent = useStore(model.evening.silent);
  const [all, setAll] = useState(false);
  const shown = useMemo(() => shownOf(channels, all ? ROWS_MOST : ROWS_AT_ONCE), [channels, all]);
  const mute = shown.every(({ asked }) => silent.has(asked.key));
  // Once for this visit: a programme that comes back later finds the plates, and the next visit its grid.
  const [plates, setPlates] = useState(mute);
  useEffect(() => {
    if (mute) setPlates(true);
  }, [mute]);
  const rowRef = useProgrammesInSight(plates ? [] : shown, props.beside, now);
  useEffect(() => {
    if (plates) model.evening.show(shownOf(channels, ROWS_AT_ONCE).map(({ asked }) => asked));
  }, [plates, channels, model]);
  const evening = useMemo(
    () =>
      layoutEvening(
        shown.map(({ asked }) => programmes.get(asked.key)),
        now,
        { ms: line === 'fold' ? FOLD_LINE_MS : LONG_LINE_MS, size: 100 },
      ),
    [shown, programmes, now, line],
  );
  const titleId = scoped('title-evening');
  const heading = useHeading(now, plates);
  if (plates) {
    return (
      <PageRail
        id="channels"
        title={heading}
        order={props.order}
        kind="plate"
        items={channels}
        Tile={ChannelCard}
      />
    );
  }
  return (
    <section class={styles.section} aria-labelledby={titleId}>
      <div class={styles.eveningHead}>
        <h2 id={titleId} class={styles.heading}>
          {heading}
        </h2>
        <div class={styles.hours} dir="ltr" aria-hidden="true">
          {evening.hours.map((hour) => (
            <span key={hour.time} class={styles.hour} style={{ left: at(hour.at) }}>
              {format.time(hour.time)}
            </span>
          ))}
          <span class={cx(styles.hour, styles.nowHour)} style={{ '--now': at(evening.at) }}>
            {format.time(now)}
          </span>
        </div>
      </div>
      <div class={styles.lines} style={{ '--rows': String(shown.length) }}>
        <div class={styles.lineBox} dir="ltr" aria-hidden="true">
          <span class={styles.nowLine} style={{ left: at(evening.at) }} />
        </div>
        <FocusZone id="row.evening" layout="column" order={props.order} reveal={rowReveal}>
          {shown.map((each, i) => (
            <GridRow
              key={each.asked.key}
              shown={each}
              row={evening.rows[i]}
              now={evening.at}
              order={i}
              rowRef={rowRef(each.asked.key)}
            />
          ))}
          {channels.length > ROWS_AT_ONCE && !all && (
            <div class={styles.allChannels}>
              <Button
                id="evening.all"
                variant="ghost"
                icon="chevron-down"
                label={t('home.evening.all')}
                focus={{ order: ROWS_MOST }}
                onPress={() => setAll(true)}
              />
            </div>
          )}
        </FocusZone>
      </div>
    </section>
  );
}

/** A favourite channel as one piece (05 §4.5, the phone): its plate, what is on, and when it ends. */
function NowPiece(props: {
  readonly shown: Shown;
  readonly now: number;
  readonly order: number;
  readonly rowRef: (element: HTMLElement | null) => void;
}) {
  const { shown, now } = props;
  const { channel, asked } = shown;
  const model = useHomeModel();
  const programmes = useStore(model.evening.programmes);
  const { from } = useCardAccount(channel);
  const ref = useControl(`now.${asked.key}`, { order: props.order });
  const { title, image } = asked.item;
  const on = onNow(programmes.get(asked.key), now);
  return (
    <div ref={props.rowRef} class={styles.nowPiece}>
      <button
        ref={ref}
        type="button"
        class={cx(styles.nowKey, FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control)}
        onClick={() => model.open(channel)}
      >
        <Plate name={title} logo={image} class={styles.nowPlate} />
        <span class={styles.nowWords}>
          {on !== undefined && <span class={UTILITY_CLASSES.visuallyHidden}>{title}, </span>}
          <ProviderText
            as="span"
            text={on?.title ?? title}
            class={cx(styles.nowTitle, UTILITY_CLASSES.truncate)}
          />
          {on !== undefined && (
            <span class={cx(styles.nowEnd, UTILITY_CLASSES.secondary)}>
              <EndsAt endsAt={on.end} />
            </span>
          )}
          {from !== undefined && <span class={UTILITY_CLASSES.visuallyHidden}>{from}</span>}
        </span>
      </button>
    </div>
  );
}

/**
 * The favourite channels one beside the other, on the phone; `stacked`: one over the other, on the Fold's
 * second page when they are all Home has.
 */
export function NowPieces(props: EveningProps & { readonly stacked?: boolean }) {
  const { channels, stacked = false } = props;
  const model = useHomeModel();
  const { scoped } = useFocusEngine();
  const now = useStore(minuteOf(useApp().clock));
  const silent = useStore(model.evening.silent);
  const programmes = useStore(model.evening.programmes);
  const shown = useMemo(
    () => shownOf(channels, stacked ? ROWS_AT_ONCE : ROWS_MOST),
    [channels, stacked],
  );
  const rowRef = useProgrammesInSight(shown, null, now);
  const known = (key: ItemKey): boolean => programmes.has(key);
  const mute =
    shown.some(({ asked }) => silent.has(asked.key)) &&
    !shown.some(({ asked }) => known(asked.key));
  const titleId = scoped('title-now');
  const heading = useHeading(now, mute);
  const pieces: ComponentChildren = shown.map((each, i) => (
    <NowPiece
      key={each.asked.key}
      shown={each}
      now={now}
      order={i}
      rowRef={rowRef(each.asked.key)}
    />
  ));
  return (
    <section class={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} class={styles.heading}>
        {heading}
      </h2>
      <FocusZone
        id="row.now"
        layout={stacked ? 'column' : 'row'}
        order={props.order}
        reveal={rowReveal}
        class={stacked ? styles.stack : styles.strip}
      >
        {pieces}
      </FocusZone>
    </section>
  );
}
