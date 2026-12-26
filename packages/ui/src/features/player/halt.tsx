// Nothing plays (UI-18; 05 §4.14, §4.11.2): a failure, a stop, a film's
// end. The wall is back with its lamp, low, and says what happened, with the name of what failed and of the
// account; the table says what Salon does about it (the accounts tried, as stops on a thread; the offers of
// "Ask me"; one line of words) and what the person can do. The keys of the player stay under it, in their
// places (./table-frame.tsx).
// The TV's and the laptop's words and window are the shell's (`useWall`). On touch they stand here, in the
// picture's own box: the thing they are about small over them, in an arch window beside them on a tablet.
import type { FailedPlay } from '@salon/core/app';
import { appError, type AccountId } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Artwork } from '../../components/artwork.tsx';
import { cx } from '../../components/control.ts';
import type { PanelAction } from '../../components/feedback.tsx';
import { Plate } from '../../components/plate.tsx';
import { Spinner } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { MessageKey } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { Window } from '../../shell/touch/window.tsx';
import type { StageLamp, StageSpec, WallSays, WindowPicture } from '../../shell/stage/types.ts';
import { useStage, useWall } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { useAccountContext, useErrorSays } from '../errors/index.ts';
import { filmWordsOf } from './film-words.ts';
import { useFilmsBeside } from './film-steps.tsx';
import styles from './halt.module.css';
import { useFailure, useStopSays, type FailedView } from './panels.tsx';
import type { PlayerModel, PlayerView } from './player-model.ts';
import { useSheets } from './sheets.ts';
import { nicknameOf, type SourcesRun, type Stop } from './sources-model.ts';
import {
  foundWords,
  listOf,
  offerWords,
  SOURCES_LAST,
  sourceWords,
  useSourceName,
} from './sources.tsx';
import { Key } from './table-keys.tsx';
import { isWide, type TableLayout } from './table-layout.ts';
import { clockOf } from './time.ts';

const NO_RUN = writable({ s: 'idle' } as const);
const NO_STOPS: ReadableStore<readonly Stop[]> = writable([]);
const NO_VIEWS = writable([]);
/** Under a minute in, a film starts again from its start: no place to speak of. */
const KEPT_FROM_SEC = 60;
/** The offers the table has room for: one an account. */
const PLACES = 3;

export interface Halt {
  /** Over the title: "This film has ended". */
  readonly over?: string;
  readonly title: string;
  readonly sentence?: string;
  readonly facts: readonly string[];
  readonly lamp: StageLamp;
  readonly picture: WindowPicture;
  /** Read out at once: a failure. */
  readonly alert: boolean;
  readonly actions: readonly PanelAction[];
  /** The one in the lamp's colours. */
  readonly main: string | undefined;
  /** The policy's run, with two or more accounts: what the table says of the sources. */
  readonly run: SourcesRun | null;
  /** A film's end: its own keys say what the player's would (05 §4.11.2). */
  readonly alone?: boolean;
  /** A line on the table: "The stream was let go for other devices." */
  readonly note?: string;
  /** Behind More: "HTTP 521 · play · 21:40:13". */
  readonly details: string | null;
}

const ICONS: Readonly<Record<string, IconName>> = {
  retry: 'refresh',
  again: 'refresh',
  back: 'back',
  next: 'next-episode',
  'card-play': 'play',
  'card-again': 'refresh',
  'card-back': 'back',
  'open-external': 'external-app',
  replace: 'edit',
};

const STOP_WORDS = {
  starting: 'player.stop.starting',
  silent: 'player.stop.silent',
  busy: 'player.stop.busy',
  removed: 'player.stop.removed',
  expired: 'player.stop.expired',
  disabled: 'player.stop.disabled',
  refused: 'player.stop.refused',
  format: 'player.stop.format',
} as const satisfies Readonly<Record<Stop['state'], MessageKey>>;

/** The conditions that are the stream's: the title names it, and the account that didn't play it. */
const STREAM = ['stream-failed', 'channel-failed', 'provider-unreachable', 'provider-down'];
const STOPPED = ['stream-stopped', 'channel-stopped'];
/** No failure on screen: the hook under it still wants one. */
const NO_ERROR = appError('UNKNOWN', 'play');

/** What the screen is about: a channel's plate, a film's or an episode's picture. */
function usePicture(model: PlayerModel): WindowPicture {
  const channel = useStore(model.channel);
  const { item } = useStore(model.onScreen);
  if (model.live) {
    const name = channel?.title ?? model.title;
    const url = channel === null ? item.image : channel.image;
    return { kind: 'plate', name, veiled: true, ...(url === undefined ? {} : { url }) };
  }
  return { kind: 'poster', url: item.image ?? '', seed: item.title, veiled: true };
}

/** The words of a failure (05 §4.14.2): which thing, on which account, and what Salon does about it. */
function useFailedHalt(model: PlayerModel, view: FailedView | null): Halt {
  const { t, format } = useTranslator();
  const failure = useFailure(model, view);
  const says = useErrorSays(
    { error: view?.error ?? NO_ERROR, ...failure, on: view === null ? {} : failure.on },
    useAccountContext(model.elsewhere()),
  );
  const heading = useStore(model.heading);
  const channel = useStore(model.channel);
  const picture = usePicture(model);
  const state = useStore(model.sources?.run ?? NO_RUN);
  const stops = useStore(model.sources?.stops ?? NO_STOPS);
  const accounts = useStore(model.sources?.accounts ?? NO_VIEWS);
  const source = useSourceName(model);
  const run = state.s === 'idle' ? null : state;
  const { live } = model;
  const { title: film, code } = filmWordsOf(heading, model.episode, t);
  const name = live ? (channel?.title ?? model.title) : film;
  const nick = (id: AccountId): string => nicknameOf(accounts, id);
  const failed = run === null ? (source ?? '') : nick(run.failure.ctx.accountId);
  const kept = model.keptAt();
  const facts = [
    ...(code === null ? [] : [code]),
    ...(live || kept < KEPT_FROM_SEC ? [] : [t('player.fail.kept', format.duration(kept * 1000))]),
  ];
  const stream = STREAM.includes(says.condition) && name !== '';
  const ended = STOPPED.includes(says.condition) && name !== '';
  const base = {
    lamp: 'low',
    picture,
    alert: true,
    actions: says.actions,
    main: 'retry',
    run,
    details: says.details,
  } as const;
  const on = (nickname: string): string =>
    t(live ? 'player.fail.live.on' : 'player.fail.film.on', name, nickname);
  if (run?.s === 'trying') {
    return run.version === true
      ? {
          ...base,
          title: t('player.sources.version.next'),
          sentence: t('player.fail.first.on', nick(run.accountId)),
          facts,
        }
      : {
          ...base,
          title: t('player.fail.takes', nick(run.accountId)),
          sentence: on(failed),
          facts,
        };
  }
  const plain = t(live ? 'player.fail.live' : 'player.fail.film', name);
  if (run?.s === 'none' && stops.length > 1 && name !== '') {
    return {
      ...base,
      lamp: 'faint',
      title: plain,
      sentence: t(
        'player.fail.tried',
        listOf(
          stops.map((stop) => isolate(nick(stop.accountId))),
          t,
        ),
      ),
      facts,
    };
  }
  // One account can't be meant: it isn't named.
  const several = failed !== '';
  let { title } = says;
  if (ended) title = t('player.fail.stopped', name);
  else if (stream) title = several ? on(failed) : plain;
  // What is about the account says which one, and what it was to play.
  const about = !stream && several ? [[name, failed].filter(Boolean).map(isolate).join(' · ')] : [];
  return {
    ...base,
    lamp: run?.s === 'none' ? 'faint' : 'low',
    title,
    sentence: says.sentence,
    facts: [...about, ...facts],
  };
}

/** The words of a stop, of an episode's end, and of a film's with the next one to play. */
function useStoppedHalt(model: PlayerModel, view: PlayerView): Halt {
  const { t, format } = useTranslator();
  const ended = view.s === 'stopped' && view.ended === true;
  const says = useStopSays(model, view.s === 'stopped', ended);
  const { next } = useFilmsBeside(model);
  const picture = usePicture(model);
  const base = { lamp: 'low', alert: false, run: null, details: null, facts: [], picture } as const;
  if (ended && next !== null && model.films !== null) {
    const { title, year, image } = next.item;
    const { atSec, durationSec } = model.films.factsOf(next);
    const facts = [
      ...(year === undefined || title.includes(String(year)) ? [] : [String(year)]),
      // Under a minute reads as nothing, as on its page.
      ...(durationSec === undefined || durationSec < 60
        ? []
        : [format.duration(durationSec * 1000)]),
      ...(atSec === undefined ? [] : [t('movie.resume', clockOf(atSec))]),
    ];
    return {
      ...base,
      lamp: 'full',
      alone: true,
      over: t('player.ended.film'),
      title: t('player.film.next.to', title),
      facts: facts.length === 0 ? [] : [facts.join(' · ')],
      picture: { kind: 'poster', url: image ?? '', seed: title },
      note: t('player.ended.released'),
      main: 'card-play',
      actions: [
        { id: 'card-play', label: t('player.card.film'), onPress: () => void model.stepFilm(1) },
        { id: 'card-again', label: t('player.again'), onPress: () => model.retry() },
        { id: 'card-back', label: t('player.back'), onPress: () => model.leave() },
      ],
    };
  }
  return {
    ...base,
    title: says.title,
    sentence: says.sentence,
    actions: says.actions,
    main: says.actions[0]?.id,
    // The last film's end and an episode's, too, have their own keys alone on the TV: Next episode is one of
    // them, and Previous film goes with More.
    alone: ended && model.uiMode === 'tv',
  };
}

/**
 * What stands while nothing plays, else null: said to the shell too, for its lamp and, on the TV and the laptop, its wall.
 * Called for as long as the player is there, so that its table and its keys never leave.
 */
export function useHalt(model: PlayerModel, view: PlayerView, on: boolean): Halt | null {
  const failed = useFailedHalt(model, on && view.s === 'failed' ? view : null);
  const stopped = useStoppedHalt(model, view);
  const halt = !on ? null : view.s === 'failed' ? failed : stopped;
  const light = model.live ? 'live' : model.episode ? 'series' : 'films';
  const spec: StageSpec | null =
    halt === null
      ? null
      : {
          tableTop: model.uiMode === 'tv' && halt.alone === true ? 768 : 658,
          light,
          lamp: halt.lamp,
        };
  const { over, title, sentence, facts = [], picture } = halt ?? {};
  const words = sentence ?? over;
  const wall: WallSays | null =
    title === undefined || picture === undefined
      ? null
      : {
          size: 1,
          title,
          ...(words === undefined ? {} : { sentence: words }),
          ...(facts.length === 0 ? {} : { facts: facts.join(' · ') }),
          window: picture,
        };
  useStage(spec);
  useWall(wall);
  return halt;
}

/** What the words are about, small and veiled over them: a phone's. */
function SmallPicture({ picture }: { readonly picture: WindowPicture }) {
  const plate = picture.kind === 'plate';
  return (
    <span class={cx(styles.art, plate && styles.artPlate)} data-veiled={picture.veiled}>
      {plate ? (
        <Plate name={picture.name} logo={picture.url} />
      ) : (
        picture.kind === 'poster' && (
          <Artwork
            name={picture.seed}
            src={picture.url}
            shape="wide"
            use="poster"
            width={106}
            height={60}
          />
        )
      )}
    </span>
  );
}

/** The wall's words: in the picture's place on touch; elsewhere the shell draws them, and this reads them out. */
export function HaltWords({ halt, layout }: { readonly halt: Halt; readonly layout: TableLayout }) {
  const { title, sentence, facts, over } = halt;
  const role = halt.alert ? 'alert' : 'status';
  if (isWide(layout)) {
    return (
      <p class={UTILITY_CLASSES.visuallyHidden} role={role}>
        {[over, title, sentence, ...facts].filter(Boolean).join('. ')}
      </p>
    );
  }
  const wide = layout === 'fold' || layout === 'turned';
  return (
    <div class={cx(styles.wall, wide && styles.wide, layout === 'side' && styles.beside)}>
      <div class={styles.says} role={role}>
        {layout === 'upright' && <SmallPicture picture={halt.picture} />}
        {over !== undefined && <p class={styles.soft}>{over}</p>}
        <h1 class={styles.title}>{title}</h1>
        {sentence !== undefined && <p class={styles.soft}>{sentence}</p>}
        {(layout === 'side' && facts.length > 0 ? [facts.join(' · ')] : facts).map((fact) => (
          <p key={fact} class={styles.soft}>
            {fact}
          </p>
        ))}
      </div>
      {wide && (
        <div class={styles.window}>
          <Window size="failure" picture={halt.picture} />
        </div>
      )}
    </div>
  );
}

/** The accounts tried, as stops on a thread (05 §4.14): never focusable. */
function Stops(props: {
  readonly model: PlayerModel;
  readonly stops: readonly Stop[];
  readonly lying: boolean;
}) {
  const { t } = useTranslator();
  const accounts = useStore(props.model.sources?.accounts ?? NO_VIEWS);
  return (
    <ol class={cx(styles.stops, props.lying && styles.lying)}>
      {props.stops.map(({ accountId, state }) => {
        const starting = state === 'starting';
        return (
          <li key={accountId} class={cx(styles.stop, starting && styles.starting)}>
            <span class={styles.dot} aria-hidden="true">
              {!starting && <Icon name="close" size="inline" />}
            </span>
            <bdi class={cx(styles.stopName, UTILITY_CLASSES.truncate)}>
              {nicknameOf(accounts, accountId)}
            </bdi>
            <span class={styles.why}>{t(STOP_WORDS[state])}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** What Salon does about the source, with two or more accounts (05 §4.11.7), or the note of an end. */
export function HaltBlock(props: {
  readonly halt: Halt;
  readonly model: PlayerModel;
  /** The table is wider than tall. */
  readonly lying: boolean;
  readonly layout: TableLayout;
}) {
  const { halt, model, lying, layout } = props;
  const { run, note } = halt;
  if (run === null || model.sources === null) {
    return (
      <div class={cx(styles.block, layout === 'tv' && styles.tv)}>
        {note !== undefined && <p class={styles.line}>{note}</p>}
      </div>
    );
  }
  return <Sources run={run} model={model} lying={lying} layout={layout} />;
}

interface SourcesProps {
  readonly run: SourcesRun;
  readonly model: PlayerModel;
  readonly lying: boolean;
  readonly layout: TableLayout;
}

function Sources({ run, model, lying, layout }: SourcesProps) {
  const { t } = useTranslator();
  const { sources } = model;
  const stops = useStore(sources?.stops ?? NO_STOPS);
  const accounts = useStore(sources?.accounts ?? NO_VIEWS);
  // Offers come, or may: they have their room from the start, so that nothing moves under a finger.
  const offering = useRef<FailedPlay | null>(null);
  if ((run.s === 'looking' && run.offering) || (run.s === 'offers' && run.looking)) {
    offering.current = run.failure;
  }
  const line = sources?.lineOf(run) ?? null;
  if (sources === null || line === null) return null;
  // A phone held sideways: the offers have a third of a narrow line.
  const side = layout === 'side';
  // The TV says where they are: Up and Down change channel there, so nothing stands over its keys.
  const tv = layout === 'tv';
  const offers = run.s === 'offers' && !tv ? run.offers.slice(0, PLACES) : [];
  const roomy = !tv && offering.current === run.failure && run.s !== 'none';
  const asks = run.s === 'looking' && run.offering === true;
  const thread = stops.length > 1 || (run.s !== 'offers' && !asks);
  const words = sourceWords(run, line, accounts, t);
  const doubt = run.s === 'none' ? run.doubt : undefined;
  // The wall and the thread say these already: for a screen reader alone.
  const said = thread && (line.line === 'trying' || line.line === 'also-tried');
  let shown = tv && run.s === 'offers' ? foundWords(run, accounts, t) : words;
  if (said) {
    shown = null;
    if (doubt !== undefined) {
      shown = t(doubt === 'unsure' ? 'player.sources.unsure' : 'player.sources.partly');
    }
  }
  const busy = line.line === 'looking' || (tv && run.s === 'offers' && run.looking === true);
  return (
    <div class={cx(styles.block, tv && styles.tv)}>
      {thread && <Stops model={model} stops={stops} lying={lying} />}
      {(offers.length > 0 || roomy) && (
        <div
          class={cx(styles.places, lying && styles.inLine, side && styles.narrow)}
          data-places={Math.min(PLACES, accounts.length)}
        >
          <FocusZone id="sources" layout="row" class={styles.offers} rememberLast={false}>
            {offers.map((offer, i) => {
              const { words: long, short, note, full } = offerWords(run, offer, accounts, t);
              return (
                <Key
                  key={`${offer.accountId}-${offer.itemKey}`}
                  id={`offer-${String(i)}`}
                  icon="play"
                  label={full}
                  word={side ? short : long}
                  note={note}
                  offer
                  onPress={() => sources.choose(offer)}
                />
              );
            })}
          </FocusZone>
        </div>
      )}
      <p class={styles.line} role="status">
        {busy && <Spinner size="inline" delayed={false} />}
        {said && <span class={UTILITY_CLASSES.visuallyHidden}>{words}</span>}
        {shown !== null && <span>{shown}</span>}
      </p>
    </div>
  );
}

/**
 * What the person can do (05 §4.14): Choose the source while other accounts are asked, Try again, and what
 * the condition offers. Back is the round key at the top on touch and the remote's own key on the TV, so it
 * stands here for a mouse or a pointer, or when there is nothing else to do.
 */
export function HaltKeys(props: {
  readonly halt: Halt;
  readonly model: PlayerModel;
  readonly lying: boolean;
  readonly pointer: boolean;
  readonly box: RefObject<HTMLDivElement>;
}) {
  const { halt, model } = props;
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const { overlays } = useApp();
  const sheets = useSheets();
  const { run, main } = halt;
  const tv = model.uiMode === 'tv';
  const failed = halt.details !== null;
  const shown =
    failed && !props.pointer && halt.actions.length > 1
      ? halt.actions.filter(({ id }) => id !== 'back')
      : halt.actions;
  const choose = run !== null;
  // The focus stands on Choose the source, and on Try again once there is no source left; whoever has
  // moved it since the failure keeps it (05 §4.14).
  const wanted = choose && run.s !== 'none' ? SOURCES_LAST : (shown[0]?.id ?? null);
  const put = useRef<string | null>(null);
  const failure = run?.failure ?? null;
  useEffect(() => {
    put.current = null;
  }, [failure]);
  useLayoutEffect(() => {
    if (wanted === null || !failed || overlays.dialogOpen.get()) return;
    const at = engine.focused.get()?.id;
    const own = [SOURCES_LAST, ...shown.map(({ id }) => id)].map(scoped);
    if (at === undefined || !own.includes(at)) return;
    if (put.current !== null && at !== put.current) return;
    put.current = scoped(wanted);
    if (at !== put.current) engine.focus(put.current);
    // The keys change with the condition, which comes with the wanted one.
  }, [wanted, failed, engine, scoped, overlays]);
  return (
    <div ref={props.box}>
      <FocusZone
        id="panel"
        layout="row"
        class={cx(styles.row, !props.lying && styles.stacked, tv && styles.tvRow)}
        order={1}
        rememberLast={false}
      >
        {choose && (
          <Key
            id={SOURCES_LAST}
            icon="sources"
            label={t('player.sources.choose')}
            word={t('player.sources.choose')}
            order={0}
            sheet={{}}
            onPress={() => sheets.open((part) => part.openSourcesSheet(overlays, model))}
          />
        )}
        {shown.map(({ id, label, onPress }, i) => (
          <Key
            key={id}
            id={id}
            icon={ICONS[id] ?? 'info'}
            label={label}
            word={label}
            // On the TV the linen is where the remote is: no second key stands out.
            main={id === main && !tv}
            order={i + 1}
            onPress={onPress}
          />
        ))}
      </FocusZone>
    </div>
  );
}
