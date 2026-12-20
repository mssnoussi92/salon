// "Still watching?" (US-47 AC2; 05 §4.11.2, §4.16; DESIGN.md §9 in core/app/playback): after 4 h
// of live TV with no input the controller asks, and with no answer in 60 s it lets the stream go
// for the household's other devices. This puts its question on screen while the player is open:
// the shell's Dialog, with Continue focused (the safe default) and Stop, and the sentence with the
// seconds left when it opened. Continue, and Back (someone pressed a key, so someone is there),
// answer it: the count starts again. Stop leaves the player, which lets the stream go (the Stop
// key's way, 05 §6.2). With no answer the controller stops by itself and the question closes; the
// player then shows "Playback stopped". A tap on the picture can't answer it: the dialog's scrim
// covers the picture. Nothing is logged. US-35's question after three autoplayed episodes will
// reuse the words.
import type { PlaybackController, Unsubscribe } from '@salon/core/ports';
import { useEffect } from 'preact/hooks';
import { Dialog } from '../../components/overlays.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import type { Overlays } from '../../shell/types.ts';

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

interface StillWatchingDeps {
  readonly overlays: Overlays;
  readonly playback: Pick<PlaybackController, 'stillWatching' | 'confirmStillWatching'>;
  /** `Clock.monotonic()`: the deadline is on that clock. */
  readonly now: () => number;
  /** Stop: leaves the player, which stops the playback. */
  readonly leave: () => void;
}

/** Opens the question each time the controller asks, and closes it when it no longer does. */
function watchStillWatching(deps: StillWatchingDeps): Unsubscribe {
  const { overlays, playback } = deps;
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
            playback.confirmStillWatching();
          }}
          stop={() => {
            done();
            deps.leave();
          }}
        />
      ),
      onClose: (reason) => {
        close = null;
        // Back answers it as Continue does: a key was pressed, someone is there (05 §4.16).
        if (reason === 'back') playback.confirmStillWatching();
      },
    });
  }

  function follow(): void {
    const asked = playback.stillWatching.get();
    if (asked !== null && close === null) open(asked.deadline);
    else if (asked === null && close !== null) close();
  }

  const off = playback.stillWatching.subscribe(follow);
  follow();
  return () => {
    off();
    close?.();
  };
}

/** The player screen's question (US-47 AC2), for as long as the screen is open. */
export function useStillWatching(leave: () => void): void {
  const { overlays, clock, services } = useApp();
  const { playback } = services;
  useEffect(() => {
    if (playback === undefined) return undefined;
    return watchStillWatching({ overlays, playback, now: () => clock.monotonic(), leave });
  }, [overlays, clock, playback, leave]);
}
