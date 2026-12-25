// The table of a live channel on the phone, the Fold and the laptop (UI-18; 05 §4.11.3, §4.11.4): one
// table of the look's matter with the channel's words and its keys. It is v2's passive banner and its
// row of buttons in one: it comes with each zap and with the controls, and takes no focus by itself.
// Its box is the same in every state: the channel's name keeps its line, the programme's line says
// Starting…, Reconnecting…, what is on, or Live, and the rest keeps its room while it isn't known.
// - Touch: the programme by the plate, the thread, the channel and its account with "ends at"; the keys
//   Back to ‹the last channel›, List, Full screen, and the rocker (up, "Channel", down). Upright they
//   stand in two rows with the rocker beside them; sideways everything is on one line each.
// - The laptop: as the TV's drawing. The last channel at the start, the channel between the two that Up
//   and Down lead to, then when it ends, the clock, the thread and what comes next, List and Full screen.
//   The block of the channel opens the options sheet, as Right does.
// The TV has its own row and banner still (./controls.tsx, ./banner.tsx).
import type { ChannelBanner } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { cx } from '../../components/control.ts';
import { EndsAt, minuteOf } from '../../components/ends-at.tsx';
import { Plate } from '../../components/plate.tsx';
import { Spinner } from '../../components/spinner.tsx';
import { Thread } from '../../components/thread.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { nowNextAt, progressAt } from '../live/programmes.ts';
import type { FullscreenControl, MoreMenuControl } from './controls.tsx';
import type { LiveLayout } from './live-layout.ts';
import styles from './live-table.module.css';
import { panelUp, type PlayerModel, type PlayerView } from './player-model.ts';
import playerStyles from './player.module.css';
import { useSheets } from './sheets.ts';
import { SourceLine } from './sources.tsx';

const { tabularNums, truncate, visuallyHidden } = UTILITY_CLASSES;
const CONTROL = [FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control];

export interface LiveTableProps {
  readonly model: PlayerModel;
  readonly view: PlayerView;
  readonly layout: LiveLayout;
  /** On screen: with the controls, or by itself after a zap. */
  readonly on: boolean;
  readonly fullscreen: FullscreenControl;
  /** The options sheet (J6): the laptop's block opens it; null when it would be empty. */
  readonly more: MoreMenuControl | null;
  /** The Fold's second page: the channel list. */
  readonly children?: ComponentChildren;
}

/** The table with the plate and the keys under one another; else one low line (`.tall`, `.low`). */
const isTall = (layout: LiveLayout): boolean => layout === 'upright' || layout === 'fold';

/** The channel on screen and its programmes now. */
function useOnAir(model: PlayerModel) {
  const { clock } = useApp();
  const channel = useStore(model.channel);
  const at = useStore(minuteOf(clock));
  return { channel, at, ...nowNextAt(channel?.nowNext, at) };
}

/** The programme's line: what the playback does, else what is on, else that it is live. */
function WhatIsOn(props: { readonly view: PlayerView; readonly title: string | undefined }) {
  const { view, title } = props;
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
  return view.s === 'playing' ? <span class={truncate}>{t('player.live')}</span> : null;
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
      <SourceLine model={model} class={cx(playerStyles.titleSource, styles.source)} />
    </h1>
  );
}

interface KeyProps {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
  /** The word on the key; without it, a round key. */
  readonly word?: string;
  readonly order?: number;
  readonly onPress: () => void;
}

/** A key of the table: its icon, and its word where there is room for one. */
function Key({ id, icon, label, word, order, onPress }: KeyProps) {
  const ref = useFocusItem(id, order === undefined ? {} : { order });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.key, word === undefined && styles.round, ...CONTROL)}
      aria-label={label}
      onClick={onPress}
    >
      <Icon name={icon} />
      {word !== undefined && <span class={cx(styles.word, truncate)}>{word}</span>}
    </button>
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

function FullKey(props: { readonly fullscreen: FullscreenControl; readonly words: boolean }) {
  const { fullscreen, words } = props;
  const { t } = useTranslator();
  return (
    <Key
      id="fullscreen"
      icon={fullscreen.on ? 'fullscreen-exit' : 'fullscreen'}
      label={t(fullscreen.on ? 'player.fullscreen.exit' : 'player.fullscreen')}
      {...(words ? { word: t('player.fullscreen') } : {})}
      order={4}
      onPress={() => fullscreen.toggle()}
    />
  );
}

/** Back to the channel watched before (US-22): its plate, never cut, and its name. */
function LastKey(props: { readonly model: PlayerModel; readonly last: ChannelBanner }) {
  const { model, last } = props;
  const { t } = useTranslator();
  const ref = useFocusItem('last-channel', { order: 1 });
  const laptop = model.uiMode === 'desktop';
  return (
    <button
      ref={ref}
      type="button"
      class={cx(laptop ? styles.lastPlate : styles.key, styles.last, ...CONTROL)}
      aria-label={t('player.table.back.to', last.title)}
      onClick={() => model.zapBack('button')}
    >
      {laptop && <Icon name="chevron-start" />}
      <span class={styles.lastArt}>
        <Plate name={last.title} logo={last.image} />
      </span>
      <span class={styles.lastWords}>
        {!laptop && <span class={styles.backTo}>{t('player.table.back')} </span>}
        <ProviderText as="span" text={last.title} class={cx(styles.lastName, truncate)} />
      </span>
    </button>
  );
}

/** One half of the rocker. */
function RockerKey({ model, step }: { readonly model: PlayerModel; readonly step: 1 | -1 }) {
  const { t } = useTranslator();
  const up = step === 1;
  const ref = useFocusItem(up ? 'channel-up' : 'channel-down', { order: up ? 5 : 6 });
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
      <RockerKey model={model} step={lying ? -1 : 1} />
      <span class={styles.rockerWord} aria-hidden="true">
        {t('player.table.channel')}
      </span>
      <RockerKey model={model} step={lying ? 1 : -1} />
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

/** A channel that Up or Down leads to, by its number and its name. */
function Neighbour(props: {
  readonly model: PlayerModel;
  readonly step: 1 | -1;
  readonly to: ChannelBanner | null;
}) {
  const { model, step, to } = props;
  const { t } = useTranslator();
  const up = step === 1;
  const ref = useFocusItem(up ? 'channel-up' : 'channel-down', { order: up ? 0 : 2 });
  const words =
    to === null ? '' : [to.num, to.title].filter((part) => part !== undefined).join(' ');
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.neighbour, ...CONTROL)}
      aria-label={t(up ? 'player.table.up' : 'player.table.down', words)}
      onClick={() => model.zap(step, 'button')}
    >
      <Icon name={up ? 'chevron-up' : 'chevron-down'} />
      {to?.num !== undefined && <span class={cx(styles.number, tabularNums)}>{to.num}</span>}
      {to !== null && <ProviderText as="span" text={to.title} class={truncate} />}
    </button>
  );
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

function Laptop({ model, view, fullscreen, more }: LiveTableProps) {
  const { t, format } = useTranslator();
  const { channel, at, now, next } = useOnAir(model);
  const last = useStore(model.lastWatched);
  const beside = useStore(model.beside);
  return (
    <>
      <div class={styles.start}>{last !== null && <LastKey model={model} last={last} />}</div>
      <FocusZone id="middle" layout="column" order={2} class={styles.middle} defaultChild="more">
        <div class={styles.beside}>
          {model.canZap && <Neighbour model={model} step={1} to={beside.up} />}
        </div>
        <div class={styles.block}>
          <span class={styles.art}>
            <Plate name={channel?.title ?? model.title} logo={channel?.image} />
          </span>
          <div class={styles.blockWords}>
            <ChannelLine model={model} />
            <p class={styles.what}>
              <WhatIsOn view={view} title={now?.title} />
            </p>
          </div>
          {more !== null && <MoreBlock more={more} />}
        </div>
        <div class={styles.beside}>
          {model.canZap && <Neighbour model={model} step={-1} to={beside.down} />}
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
        <div class={styles.tools}>
          {model.guide !== null && <ListKey model={model} words />}
          {fullscreen.enabled && <FullKey fullscreen={fullscreen} words={false} />}
        </div>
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
        <span class={playerStyles.banner}>
          {banner.num !== undefined && `${String(banner.num)} `}
          <ProviderText as="span" text={banner.title} />
          <SourceLine model={model} />
        </span>
      )}
    </p>
  );
}

export function LiveTable(props: LiveTableProps) {
  const { model, layout, on } = props;
  const { engine, scoped } = useFocusEngine();
  const sheets = useSheets();
  const laptop = layout === 'laptop';
  return (
    <div
      class={cx(
        playerStyles.slot,
        styles.table,
        styles[layout],
        !laptop && (isTall(layout) ? styles.tall : styles.low),
      )}
      data-on={on ? '' : undefined}
      // It covers the foot of the picture: the subtitles rise above it (player-screen.tsx).
      data-covers={laptop || layout === 'side' ? '' : undefined}
    >
      <div class={styles.page}>
        {!laptop && <TouchWords {...props} />}
        <FocusZone
          id="live-row"
          layout="row"
          class={cx(playerStyles.liveRow, styles.keys)}
          order={2}
          {...(laptop ? { defaultChild: 'middle' } : {})}
          onAction={(event) =>
            // Under a panel the focus stays in the last part of the controls (US-51c).
            event.action === 'down' && !laptop && panelUp(model.view.get()) ? true : undefined
          }
          onBack={() => {
            if (!sheets.cancel()) {
              engine.focus(scoped(panelUp(model.view.get()) ? 'panel' : 'picture'));
            }
            return true;
          }}
        >
          {laptop ? <Laptop {...props} /> : <TouchKeys {...props} />}
        </FocusZone>
      </div>
      {props.children}
      <Said model={model} on={on} />
    </div>
  );
}
