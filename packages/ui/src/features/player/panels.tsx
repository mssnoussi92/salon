// What the player says when nothing plays (05 §4.14, §4.11.2; US-36, US-51a, US-51c): the words and the
// actions of a failure and of a stop, for the TV's panels here and for the wall and the table of the
// phone, the Fold and the laptop (./halt.tsx).
import { writable, type ReadableStore } from '@salon/core/ports';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { ErrorPanel, type PanelAction } from '../../components/feedback.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { AboutAccount, AppErrorPanel, type AppErrorPanelProps } from '../errors/index.ts';
import { codeOf } from '../series-detail/episodes.ts';
import { appKindOf } from '../stream-link/kinds.ts';
import { useEpisodeName } from './episode-name.ts';
import type { NextElsewhere } from './next-elsewhere.ts';
import type { PlayerModel, PlayerView } from './player-model.ts';
import { useSheets } from './sheets.ts';

/** One saved account: no next episode in another. */
const NOT_ELSEWHERE: ReadableStore<NextElsewhere | null> = writable(null);

export interface StopSays {
  /** The offer of another account came with the panel: a panel of its own (the focus enters it again). */
  readonly soon: boolean;
  readonly title: string;
  readonly sentence: string;
  readonly actions: readonly PanelAction[];
}

/**
 * The words when nothing plays any more (05 §4.14.1, §4.11.6). An episode with a next one offers it
 * (US-36): first, and named, once the episode ended; after Play again when it was stopped from
 * elsewhere (the page hidden), so OK never skips what is left. A film, or the last episode, that
 * played to its end says so (CHORE-UI-9), Back first: OK goes back to its page, never starts it all
 * again; Play again plays it from its start. Stopped from elsewhere: "Playback stopped". The next
 * episode's or film's card comes in its place while there is one (./next-card.tsx).
 * After the last episode of the account that plays, the next one that only another account has is
 * offered, with that account's name (CORE-20, ./next-elsewhere.ts): first, with the focus, when it
 * is known as the panel comes; last, the focus where it is, when it comes later, so OK never starts
 * what nobody has read.
 */
export function useStopSays(model: PlayerModel, stopped: boolean, ended: boolean): StopSays {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const { dialogOpen } = useApp().overlays;
  const nameOf = useEpisodeName(model);
  const next = useStore(model.next);
  const there = useStore(model.sources?.next ?? NOT_ELSEWHERE);
  const soon = stopped && next === null && there?.soon === true;
  const wasSoon = useRef(false);
  // The panel is a new one then, and again when that offer goes (the account has its own next one
  // after all): what had the focus went with the old one. It is entered on its first action, as the
  // screen enters every panel.
  useLayoutEffect(() => {
    if (stopped && (soon || wasSoon.current) && !dialogOpen.get()) engine.focus(scoped('panel'));
    wasSoon.current = soon;
  }, [soon, stopped, dialogOpen, engine, scoped]);
  const back = { id: 'back', label: t('player.back'), onPress: () => model.leave() };
  const again = { id: 'again', label: t('player.again'), onPress: () => model.retry() };
  const onward = { id: 'next', label: t('player.next'), onPress: () => model.playNext() };
  if (ended && next !== null) {
    const { name } = next.ctx.item;
    return {
      soon,
      title: t(
        'player.next.title',
        nameOf(next.episode),
        name === codeOf(next.episode) ? '' : name,
      ),
      sentence: t('player.ended.sentence'),
      actions: [onward, again, back],
    };
  }
  if (there !== null) {
    const onwardThere = { ...onward, onPress: () => model.sources?.playNext() };
    return {
      soon,
      title: t('player.next.elsewhere', nameOf(there.episode), there.nickname),
      sentence: t('player.ended.sentence'),
      actions: soon ? [onwardThere, again, back] : [back, again, onwardThere],
    };
  }
  if (ended) {
    return {
      soon,
      title: t(model.episode ? 'player.ended.episode' : 'player.ended.film'),
      sentence: t('player.ended.released'),
      actions: [back, again],
    };
  }
  return {
    soon,
    title: t('player.stopped'),
    sentence: t('player.stopped.sentence'),
    actions: next === null ? [again, back] : [again, onward, back],
  };
}

/** The panel of a stop on the TV. */
export function StoppedPanel(props: { readonly model: PlayerModel; readonly ended: boolean }) {
  const { model, ended } = props;
  const says = useStopSays(model, true, ended);
  return (
    <ErrorPanel
      key={says.soon ? 'offer' : 'stop'}
      id="panel"
      icon="info"
      alert={false}
      title={says.title}
      sentence={says.sentence}
      actions={says.actions}
      // A channel's sits over its row, as a failure's does (BUG-PLY-13).
      compact={model.live}
    />
  );
}

export type FailedView = Extract<PlayerView, { readonly s: 'failed' }>;

/**
 * What the error table (US-51a) gets of a failure here: Try again when there is something to play, Back
 * always. "This video stopped" after a first frame (BUG-SEEK-1). Copy stream link where the
 * table offers another app (a format this device can't play) and the device has it (US-45a);
 * there, Try again reads "Try here anyway" (US-28 AC4) and the words name the container
 * (US-51b). The account's facts and the offline wait are the panel's (../errors). Next channel
 * (US-24 AC2; 05 §4.14.2 "Try again · Next channel · Back"): a channel opened from a list zaps on
 * from its panel on the TV, as ▲ in the row under it does. Open in another app in Copy stream link's
 * place on an Android phone or tablet (US-45d). VLC and the CHiQ's bridge (US-45b, c) and Switch
 * account (US-07) show once their items pass them here.
 */
export function useFailure(
  model: PlayerModel,
  view: FailedView | null,
): Pick<AppErrorPanelProps, 'context' | 'on' | 'labels'> {
  const { t } = useTranslator();
  const app = useApp();
  const sheets = useSheets();
  const container = useStore(model.container);
  const copyLink = view?.external?.includes('copy-link') === true;
  const external = appKindOf(view?.external) ?? (copyLink ? 'copy-link' : undefined);
  const zaps = model.uiMode === 'tv' && model.canZap;
  return {
    context: {
      live: model.live,
      afterPlay: view?.afterPlay === true,
      ...(container === undefined ? {} : { container }),
    },
    on: {
      ...(model.playable ? { retry: () => model.retry() } : {}),
      ...(model.playable && zaps ? { 'next-channel': () => model.zap(1, 'button') } : {}),
      back: () => model.leave(),
      ...(external === undefined
        ? {}
        : {
            'open-external': () => sheets.open((part) => part.openExternal(model, app, external)),
          }),
    },
    labels: { 'open-external': t(external === 'copy-link' ? 'link.copy' : 'link.app') },
  };
}

/**
 * A failure's panel on the TV, above the controls' bottom row (US-51c; 05 §4.14.1, §4.14.2): the kit's
 * compact panel.
 */
export function FailurePanel({ model, view }: { readonly model: PlayerModel; view: FailedView }) {
  const failure = useFailure(model, view);
  return (
    <AboutAccount id={model.elsewhere()}>
      <AppErrorPanel id="panel" compact error={view.error} {...failure} />
    </AboutAccount>
  );
}
