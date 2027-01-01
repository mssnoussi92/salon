// The sheet of the seasons and the episodes while one plays (US-34b; 05 §4.11.1, §4.11.4, §2.16), which the
// key Episodes opens: another episode without going through the series' page. It opens on the one that plays.
// Choosing another starts it at once, where it was left, as Next episode does: the stream that plays is let
// go first. Choosing the one that plays closes the sheet. The picture and the sound go on under it; it closes
// with Back, and by itself 10 s after the last press.
import type { Episode } from '@salon/core/domain';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import overlays from '../../components/overlays.module.css';
import { Sheet } from '../../components/sheet.tsx';
import side from '../../components/side-sheet.module.css';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { AppContext } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { EpisodeList, listIdOf, listRem } from './episode-list.tsx';
import styles from './episode-list.module.css';
import { useIdleClose } from './options-sheet.tsx';
import type { PlayerModel } from './player-model.ts';

const SHEET_ID = 'player-episodes';
const TITLE_ID = `${SHEET_ID}-title`;

function EpisodesSheet({
  model,
  close,
}: {
  readonly model: PlayerModel;
  readonly close: () => void;
}) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const mode = useUiMode();
  const season = useStore(model.season);
  useIdleClose(close);
  // Each opening starts on the one that plays, not on the row the last one ended on.
  useState(() => {
    for (const { number } of season?.seasons ?? [])
      engine.forget(scoped(listIdOf(SHEET_ID, number)));
    return null;
  });
  // Nothing to choose from any more: never an empty sheet.
  useEffect(() => {
    if (season === null) close();
  }, [season, close]);
  const onChoose = useCallback(
    (episode: Episode) => {
      close();
      model.playEpisode(episode);
    },
    [model, close],
  );
  if (season === null) return null;
  const title = t('player.table.episodes');
  const start = listIdOf(SHEET_ID, season.number);
  const list = <EpisodeList model={model} season={season} id={SHEET_ID} onChoose={onChoose} />;
  if (mode === 'touch') {
    return (
      <Sheet id={SHEET_ID} titleId={TITLE_ID} title={title} defaultChild={start} onClose={close}>
        <div class={styles.sheet} style={{ blockSize: `${String(listRem(season, mode))}rem` }}>
          {list}
        </div>
      </Sheet>
    );
  }
  return (
    <FocusZone
      id={SHEET_ID}
      type="trap"
      layout="column"
      defaultChild={start}
      class={cx(overlays.sheet, side.side)}
    >
      <div class={side.head}>
        <h2 id={TITLE_ID} class={side.title}>
          {title}
        </h2>
        {mode === 'desktop' && (
          <Button
            id={`${SHEET_ID}.close`}
            label={t('components.close')}
            icon="close"
            iconOnly
            variant="ghost"
            onPress={close}
            focus={{ order: -1 }}
          />
        )}
      </div>
      {list}
    </FocusZone>
  );
}

export function openEpisodes(app: AppContext, model: PlayerModel): void {
  app.overlays.openDialog({
    labelledBy: TITLE_ID,
    render: (close) => <EpisodesSheet model={model} close={close} />,
  });
}
