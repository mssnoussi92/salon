// The table of a live channel (UI-18; 05 §4.11.3, §4.11.4): one
// table of the look's matter with the channel's words and its keys. It is v2's passive banner and its
// row of buttons in one: it comes with each zap and with the controls, and takes no focus by itself.
// Its box is the same in every state: the channel's name keeps its line, the programme's line says
// Starting…, Reconnecting…, what is on, or Live, and the rest keeps its room while it isn't known.
// - Touch: the programme by the plate, the thread, the channel and its account with "ends at"; the keys
//   Back to ‹the last channel›, List, Full screen, and the rocker (up, "Channel", down). Upright they
//   stand in two rows with the rocker beside them; sideways everything is on one line each.
// - The TV and the laptop, one drawing. The last channel at the start, the channel between the two that Up
//   and Down lead to, then when it ends, the clock, the thread and what comes next, List and Full screen.
//   The block of the channel opens the options sheet, as Right does. On the TV each part stands where the
//   arrow that leads there points, with what is on on the two channels beside this one, and none is a key:
//   the picture has the focus and the arrows do it all. A pointer on the TV makes them the laptop's keys.
import type { ItemKey } from '@salon/core/domain';
import { writable, type ChannelBanner } from '@salon/core/ports';
import type { ComponentChildren, RefObject } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { EndsAt, minuteOf } from '../../components/ends-at.tsx';
import { Plate } from '../../components/plate.tsx';
import { Spinner } from '../../components/spinner.tsx';
import { Thread } from '../../components/thread.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusItem } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import type { Programmes } from '../live/now-next.ts';
import { nowNextAt, progressAt } from '../live/programmes.ts';
import type { FullscreenControl, MoreMenuControl } from './controls.tsx';
import type { Halt } from './halt.tsx';
import { TableFrame } from './table-frame.tsx';
import { FullKey, Key, MoreKey } from './table-keys.tsx';
import { isTall, isWide, type TableLayout } from './table-layout.ts';
import styles from './table.module.css';
import type { PlayerModel, PlayerView } from './player-model.ts';
import playerStyles from './player.module.css';
import { SourceLine } from './sources.tsx';

const { tabularNums, truncate, visuallyHidden } = UTILITY_CLASSES;
const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

export interface LiveTableProps {
  readonly model: PlayerModel;
  readonly view: PlayerView;
  readonly layout: TableLayout;
  /** On screen: with the controls, or by itself after a zap. */
  readonly on: boolean;
  readonly fullscreen: FullscreenControl;
  /** Its parts are keys: always but on the TV, where only a pointer makes them so. */
  readonly keys: boolean;
  /** The options sheet (J6): the laptop's block opens it; null when it would be empty. */
  readonly more: MoreMenuControl | null;
  /** Nothing plays: what the table says and offers, over the same keys (05 §4.14). */
  readonly halt: Halt | null;
  /** Where its first keys are, for the screen's focus. */
  readonly box: RefObject<HTMLDivElement>;
  /** The Fold's second page: the channel list. */
  readonly children?: ComponentChildren;
}

/** The channel on screen and its programmes now. */
function useOnAir(model: PlayerModel) {
  const { clock } = useApp();
  const channel = useStore(model.channel);
  const at = useStore(minuteOf(clock));
  return { channel, at, ...nowNextAt(channel?.nowNext, at) };
}

/** The programme's line: what the playback does, else what is on, else that it is live. */
function WhatIsOn(props: {
  readonly view: PlayerView;
  readonly title: string | undefined;
  /** The TV says nothing of a programme it doesn't know. */
  readonly tv?: boolean;
}) {
  const { view, title, tv = false } = props;
  const { t, format } = useTranslator();
  if (view.s === 'starting') {
    return (
      <span class={cx(styles.state, playerStyles.delayed)}>
        <Spinner size="inline" delayed={false} />
        <span>{t('player.starting')}</span>
      </span>
    );
  }
  if (view.s === 'recovering') {
    return (
      <span class={styles.state}>
        <Spinner size="inline" delayed={false} />
        <span>{t('player.reconnecting', format.number(view.attempt), format.number(3))}</span>
      </span>
    );
  }
  if (title !== undefined) return <ProviderText as="span" text={title} class={truncate} />;
  return view.s === 'playing' && !tv ? <span class={truncate}>{t('player.live')}</span> : null;
}

/** "11 Channel B · Backup": the name is the one cut, never the account (05 §4.11.4). */
function ChannelLine({ model }: { readonly model: PlayerModel }) {
  const channel = useStore(model.channel);
  const number = channel === null ? model.channelNumber : channel.num;
  return (
    <h1 class={cx(playerStyles.title, styles.channel)}>
      {number !== undefined && <span class={cx(styles.number, tabularNums)}>{number}</span>}
      <ProviderText
        text={channel?.title ?? model.title}
        class={cx(playerStyles.name, styles.name, truncate)}
      />
      <SourceLine model={model} class={styles.source} />
    </h1>
  );
}

function ListKey({ model, words }: { readonly model: PlayerModel; readonly words: boolean }) {
  const { t } = useTranslator();
  return (
    <Key
      id="guide-open"
      icon="list"
      label={t('player.guide.open')}
      {...(words ? { word: t('player.table.list') } : {})}
      order={3}
      onPress={() => model.openGuide()}
    />
  );
}

/** A part of the wide table: a key, or on the TV what an arrow leads to, for the eye. */
function Part(props: {
  readonly id: string;
  readonly order: number;
  readonly label: string;
  readonly keys: boolean;
  readonly class: string | undefined;
  readonly onPress: () => void;
  readonly children: ComponentChildren;
}) {
  return props.keys ? (
    <PartKey {...props} />
  ) : (
    <span class={props.class} aria-hidden="true">
      {props.children}
    </span>
  );
}

function PartKey(props: Parameters<typeof Part>[0]) {
  const ref = useFocusItem(props.id, { order: props.order });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(props.class, ...CONTROL)}
      aria-label={props.label}
      onClick={props.onPress}
    >
      {props.children}
    </button>
  );
}

/** Back to the channel watched before (US-22): its plate, never cut, and its name. */
function LastKey(props: {
  readonly model: PlayerModel;
  readonly last: ChannelBanner;
  /** The wide table's, while a channel plays: a plate with its name under it. */
  readonly plate?: boolean;
  readonly keys?: boolean;
  /** Its place by keys. */
  readonly order?: number;
  /** The plate says it: the TV's line under a failure. */
  readonly bare?: boolean;
}) {
  const { model, last, plate = false, keys = true, order = 1, bare = false } = props;
  const { t } = useTranslator();
  return (
    <Part
      id="last-channel"
      order={order}
      keys={keys}
      class={cx(plate ? styles.lastPlate : styles.key, styles.last)}
      label={t('player.table.back.to', last.title)}
      onPress={() => model.zapBack('button')}
    >
      {plate && <Icon name="chevron-start" />}
      {bare && <Icon name="last-channel" />}
      <span class={styles.lastArt}>
        <Plate name={last.title} logo={last.image} />
      </span>
      {!bare && (
        <span class={styles.lastWords}>
          {!plate && <span class={styles.backTo}>{t('player.table.back')} </span>}
          <ProviderText as="span" text={last.title} class={cx(styles.lastName, truncate)} />
        </span>
      )}
    </Part>
  );
}

/** One half of the rocker. */
function RockerKey(props: {
  readonly model: PlayerModel;
  readonly step: 1 | -1;
  readonly order: number;
}) {
  const { model, step, order } = props;
  const { t } = useTranslator();
  const up = step === 1;
  const ref = useFocusItem(up ? 'channel-up' : 'channel-down', { order });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.half, ...CONTROL)}
      aria-label={t(up ? 'player.channel.up' : 'player.channel.down')}
      onClick={() => model.zap(step, 'button')}
    >
      <Icon name={up ? 'chevron-up' : 'chevron-down'} />
    </button>
  );
}

/** The rocker (05 §2.16): one linen key, up at its top; lying down, up at its end. */
function Rocker({ model, lying }: { readonly model: PlayerModel; readonly lying: boolean }) {
  const { t } = useTranslator();
  return (
    <span class={styles.rocker}>
      <RockerKey model={model} step={lying ? -1 : 1} order={5} />
      <span class={styles.rockerWord} aria-hidden="true">
        {t('player.table.channel')}
      </span>
      <RockerKey model={model} step={lying ? 1 : -1} order={6} />
    </span>
  );
}

function TouchKeys(props: LiveTableProps) {
  const { model, layout, fullscreen } = props;
  const last = useStore(model.lastWatched);
  const lying = !isTall(layout);
  const rocker = model.canZap && <Rocker model={model} lying={lying} />;
  const list = model.guide !== null && layout !== 'fold' && <ListKey model={model} words />;
  const back = last !== null && <LastKey model={model} last={last} />;
  if (lying) {
    return (
      <>
        {rocker}
        {list}
        {back}
        <span class={styles.gap} />
        {fullscreen.enabled && <FullKey fullscreen={fullscreen} words={false} />}
      </>
    );
  }
  const full = fullscreen.enabled && <FullKey fullscreen={fullscreen} words />;
  return (
    <>
      <span class={styles.rows}>
        {back !== false ? (
          <span class={styles.row}>{back}</span>
        ) : (
          list && full && <span class={styles.row}>{list}</span>
        )}
        <span class={styles.row}>
          {(back !== false || full === false) && list}
          {full}
        </span>
      </span>
      {rocker}
    </>
  );
}

function TouchWords({ model, view, layout }: LiveTableProps) {
  const { channel, at, now } = useOnAir(model);
  const plate = isTall(layout);
  return (
    <div class={styles.words}>
      {plate && (
        <span class={styles.art}>
          <Plate name={channel?.title ?? model.title} logo={channel?.image} />
        </span>
      )}
      <p class={styles.what}>
        <WhatIsOn view={view} title={now?.title} />
      </p>
      <span class={cx(styles.threadBox, now === undefined && styles.unknown)}>
        <Thread at={now === undefined ? 0 : progressAt(now, at)} size="player" />
      </span>
      <ChannelLine model={model} />
      <p class={styles.ends}>{now !== undefined && <EndsAt endsAt={now.end} />}</p>
    </div>
  );
}

/** A channel that Up or Down leads to, by its number and its name; on the TV with what is on there. */
function Neighbour(props: {
  readonly model: PlayerModel;
  readonly step: 1 | -1;
  readonly to: ChannelBanner | null;
  readonly on: string | undefined;
  readonly keys: boolean;
}) {
  const { model, step, to, on, keys } = props;
  const { t } = useTranslator();
  const up = step === 1;
  const words =
    to === null ? '' : [to.num, to.title].filter((part) => part !== undefined).join(' ');
  return (
    <Part
      id={up ? 'channel-up' : 'channel-down'}
      order={up ? 0 : 2}
      keys={keys}
      class={styles.neighbour}
      label={t(up ? 'player.table.up' : 'player.table.down', words)}
      onPress={() => model.zap(step, 'button')}
    >
      <Icon name={up ? 'chevron-up' : 'chevron-down'} />
      {to?.num !== undefined && <span class={cx(styles.number, tabularNums)}>{to.num}</span>}
      {to !== null && <ProviderText as="span" text={to.title} class={truncate} />}
      {on !== undefined && <ProviderText as="span" text={on} class={cx(styles.airs, truncate)} />}
    </Part>
  );
}

const NO_PROGRAMMES = writable<Programmes>(new Map());

/**
 * What is on on the two channels beside this one, for as long as the TV's table shows: asked for as the
 * list's rows are, once the zaps have rested (./guide-model.ts).
 */
function useBeside({ model, layout, on }: LiveTableProps, at: number) {
  const beside = useStore(model.beside);
  const { guide } = model;
  const programmes = useStore(guide?.programmes ?? NO_PROGRAMMES);
  const asks = on && layout === 'tv';
  const [up, down] = [beside.up?.itemKey, beside.down?.itemKey];
  useLayoutEffect(() => {
    if (!asks) return undefined;
    guide?.besides([up, down].filter((key) => key !== undefined));
    return () => guide?.besides([]);
  }, [guide, asks, up, down]);
  const airs = (key: ItemKey | undefined): string | undefined =>
    layout !== 'tv' || key === undefined
      ? undefined
      : nowNextAt(programmes.get(key), at).now?.title;
  return { beside, airs: { up: airs(up), down: airs(down) } };
}

function MoreBlock({ more }: { readonly more: MoreMenuControl }) {
  const { t } = useTranslator();
  const ref = useFocusItem('more', { order: 1 });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.cover, ...CONTROL)}
      aria-label={t('player.more')}
      aria-haspopup="dialog"
      aria-expanded={more.expanded ? 'true' : 'false'}
      onClick={() => more.open()}
    >
      <Icon name="chevron-end" />
    </button>
  );
}

function Wide(props: LiveTableProps) {
  const { model, view, layout, fullscreen, more, keys } = props;
  const { t, format } = useTranslator();
  const { channel, at, now, next } = useOnAir(model);
  const last = useStore(model.lastWatched);
  const { beside, airs } = useBeside(props, at);
  return (
    <>
      <div class={styles.start}>
        {last !== null && <LastKey model={model} last={last} plate keys={keys} />}
      </div>
      <FocusZone id="middle" layout="column" order={2} class={styles.middle} defaultChild="more">
        <div class={styles.beside}>
          {model.canZap && (
            <Neighbour model={model} step={1} to={beside.up} on={airs.up} keys={keys} />
          )}
        </div>
        <div class={styles.block}>
          <span class={styles.art}>
            <Plate name={channel?.title ?? model.title} logo={channel?.image} />
          </span>
          <div class={styles.blockWords}>
            <ChannelLine model={model} />
            <p class={styles.what}>
              <WhatIsOn view={view} title={now?.title} tv={layout === 'tv'} />
            </p>
          </div>
          {more !== null &&
            (keys ? (
              <MoreBlock more={more} />
            ) : (
              <span class={styles.cover}>
                <Icon name="chevron-end" />
              </span>
            ))}
        </div>
        <div class={styles.beside}>
          {model.canZap && (
            <Neighbour model={model} step={-1} to={beside.down} on={airs.down} keys={keys} />
          )}
        </div>
      </FocusZone>
      <div class={styles.end}>
        <div class={styles.times}>
          <p class={styles.ends}>{now !== undefined && <EndsAt endsAt={now.end} />}</p>
          <span class={cx(styles.clock, tabularNums)} aria-hidden="true">
            {format.time(at)}
          </span>
        </div>
        <span class={cx(styles.threadBox, now === undefined && styles.unknown)}>
          <Thread at={now === undefined ? 0 : progressAt(now, at)} size="player" />
        </span>
        <p class={cx(styles.next, truncate)}>
          {next !== undefined && t('player.table.next', next.title)}
        </p>
        {(keys || layout === 'laptop') && (
          <div class={styles.tools}>
            {model.guide !== null && <ListKey model={model} words />}
            {fullscreen.enabled && <FullKey fullscreen={fullscreen} words={false} />}
          </div>
        )}
      </div>
    </>
  );
}

/** Read out as each channel comes, for as long as the table comes by itself (05 §7.3). */
function Said({ model, on }: { readonly model: PlayerModel; readonly on: boolean }) {
  const banner = useStore(model.banner);
  return (
    <p class={visuallyHidden} role="status">
      {on && banner !== null && (
        <span data-part="said">
          {banner.num !== undefined && `${String(banner.num)} `}
          <ProviderText as="span" text={banner.title} />
          <SourceLine model={model} />
        </span>
      )}
    </p>
  );
}

/** The channel's keys while nothing plays (05 §4.14): in the places they have on touch, and here with ⋯ More. */
function HaltedKeys({ model, layout, fullscreen, more }: LiveTableProps) {
  const tv = layout === 'tv';
  const last = useStore(model.lastWatched);
  return (
    <>
      {model.guide !== null && <ListKey model={model} words />}
      {model.canZap && <Rocker model={model} lying />}
      {last !== null && <LastKey model={model} last={last} order={7} bare={tv} />}
      {more !== null && <MoreKey more={more} order={8} words={tv} />}
      {fullscreen.enabled && <FullKey fullscreen={fullscreen} words={false} order={9} />}
    </>
  );
}

export function LiveTable(props: LiveTableProps) {
  const { model, view, layout, on, halt } = props;
  const wide = isWide(layout);
  const plays = wide && halt === null;
  return (
    <TableFrame
      id="live-row"
      model={model}
      view={view}
      layout={layout}
      on={on}
      halt={halt}
      box={props.box}
      pointer={wide && props.keys}
      words={!wide && <TouchWords {...props} />}
      keysClass={cx(playerStyles.liveRow, plays && styles.block3)}
      {...(plays ? { entry: 'middle' } : {})}
      keys={
        plays ? <Wide {...props} /> : wide ? <HaltedKeys {...props} /> : <TouchKeys {...props} />
      }
      after={<Said model={model} on={on && halt === null} />}
    >
      {props.children}
    </TableFrame>
  );
}
