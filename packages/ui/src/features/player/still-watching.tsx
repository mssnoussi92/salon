// "Still watching?" (US-47 AC2; 05 §4.11.2, §4.16; DESIGN.md §9 in core/app/playback): after 4 h
// of live TV with no input the controller asks, and with no answer in 60 s it lets the stream go
// for the household's other devices. This puts its question on screen while the player is open:
// the shell's Dialog, with Continue focused (the safe default) and Stop, and the sentence with the
// seconds left when it opened. Continue, and Back (someone pressed a key, so someone is there),
// answer it: the count starts again. Stop leaves the player, which lets the stream go (the Stop
// key's way, 05 §6.2). With no answer the controller stops by itself and the question closes; the
// player then shows "Playback stopped". A tap on the picture can't answer it: the dialog's scrim
// covers the picture. Nothing is logged. US-35's question after three episodes that started by
// themselves is the same dialog (./autoplay.ts): there Continue plays the next one, and Back stays on
// the episode that ended.
import type { ReadableStore, StillWatching, Unsubscribe } from '@salon/core/ports';
import { useEffect } from 'preact/hooks';
import { Dialog } from '../../components/overlays.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import type { Overlays } from '../../shell/types.ts';
import type { Autoplay } from './autoplay.ts';

const ID = 'still-watching';
const TITLE_ID = `${ID}-title`;

function StillWatchingDialog(props: {
  readonly seconds: number;
  readonly answer: () => void;
  readonly stop: () => void;
}) {
  const { t } = useTranslator();
  return (
    <Dialog
      id={ID}
      titleId={TITLE_ID}
      title={t('player.still.title')}
      actions={[
        {
          id: `${ID}.continue`,
          label: t('player.still.continue'),
          variant: 'primary',
          onPress: props.answer,
        },
        { id: `${ID}.stop`, label: t('player.still.stop'), onPress: props.stop },
      ]}
    >
      <p>{t('player.still.sentence', String(props.seconds))}</p>
    </Dialog>
  );
}

/** Who asks, and what each answer does. */
interface Question {
  /** Set while it is on screen; null closes it. */
  readonly asked: ReadableStore<StillWatching | null>;
  /** Continue. */
  goOn(): void;
  /** Back: a key was pressed, so someone is there (05 §4.16). */
  back(): void;
}

interface StillWatchingDeps {
  readonly overlays: Overlays;
  readonly question: Question;
  /** `Clock.monotonic()`: the deadline is on that clock. */
  readonly now: () => number;
  /** Stop: leaves the player, which stops the playback. */
  readonly leave: () => void;
}

/** Opens the question each time it is asked, and closes it when it no longer is. */
function watchStillWatching(deps: StillWatchingDeps): Unsubscribe {
  const { overlays, question } = deps;
  let close: (() => void) | null = null;

  function open(deadline: number): void {
    const seconds = Math.max(1, Math.round((deadline - deps.now()) / 1_000));
    close = overlays.openDialog({
      labelledBy: TITLE_ID,
      render: (done) => (
        <StillWatchingDialog
          seconds={seconds}
          answer={() => {
            done();
            question.goOn();
          }}
          stop={() => {
            done();
            deps.leave();
          }}
        />
      ),
      onClose: (reason) => {
        close = null;
        if (reason === 'back') question.back();
      },
    });
  }

  function follow(): void {
    const asked = question.asked.get();
    if (asked !== null && close === null) open(asked.deadline);
    else if (asked === null && close !== null) close();
  }

  const off = question.asked.subscribe(follow);
  follow();
  return () => {
    off();
    close?.();
  };
}

/**
 * The player screen's question, for as long as the screen is open: the controller's on live TV
 * (US-47 AC2), and the episodes' (US-35 AC3; `autoplay`, null for a film or a channel).
 */
export function useStillWatching(autoplay: Autoplay | null, leave: () => void): void {
  const { overlays, clock, services } = useApp();
  const { playback } = services;
  useEffect(() => {
    let question: Question | null = null;
    if (autoplay !== null) {
      question = {
        asked: autoplay.asked,
        goOn: () => autoplay.answer(true),
        back: () => autoplay.answer(false),
      };
    } else if (playback !== undefined) {
      // Back answers it as Continue does: the count starts again.
      const confirm = (): void => playback.confirmStillWatching();
      question = { asked: playback.stillWatching, goOn: confirm, back: confirm };
    }
    if (question === null) return undefined;
    return watchStillWatching({ overlays, question, now: () => clock.monotonic(), leave });
  }, [overlays, clock, playback, autoplay, leave]);
}
