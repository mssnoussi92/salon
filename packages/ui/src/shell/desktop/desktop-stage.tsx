// The laptop's frame (UI-13b; docs/briefs/UI-13b.md b1 to b3; 05 §2.12 to §2.14, §3.2, §3.6): the wall
// with its lamp, the top line, the words and the window that the screen gives (`useWall`), and the
// table's place, which is the screen's own `<main>`: the stylesheet makes it the table, so that no
// screen moves in the tree when the mode changes (US-15 AC4). The page scrolls: the wall's words, the
// window and the table with it; the lamp and the top line stay. A lazy chunk (entry.ts). In the player
// (`light: 'off'`) there is no frame, until its screen says that nothing plays.
import { useLayoutEffect } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { useApp } from '../context.ts';
import { screenScope, type NavigationController } from '../navigation.ts';
import type { HeaderModel } from '../header/header-model.ts';
import { ArchWindow } from '../stage/arch-window.tsx';
import { WallNotice } from '../stage/notice.tsx';
import type { NoticeLine, StageControl } from '../stage/types.ts';
import { useLight } from '../stage/use-light.ts';
import { Wall } from '../stage/wall.tsx';
import { useStore } from '../use-store.ts';
import styles from './desktop.module.css';
import { TopLine } from './top-line.tsx';

const WINDOW = { window: styles.window, pane: styles.pane, veil: styles.veil };

export interface DesktopStageProps {
  readonly model: HeaderModel;
  readonly stage: StageControl;
  readonly navigation: NavigationController;
  /** An account that ends, or an update (05 §4.5). */
  readonly notice: NoticeLine | null;
}

export function DesktopStage({ model, stage, navigation, notice }: DesktopStageProps) {
  const now = useStore(stage.now);
  const says = useStore(stage.parts.wall);
  const { key } = useStore(navigation.screen);
  const deep = useStore(model.section) === null && now.tableTop === 134;
  const covered = useStore(useApp().overlays.dialogOpen);
  const lit = now.light !== 'off';
  useLight(lit, now);
  // The page is the browser's: a new screen starts at its top. Before the screen's own effects, so that
  // Back's focus then brings its card into view.
  useLayoutEffect(() => window.scrollTo(0, 0), [key]);
  if (!lit) return null;
  return (
    <div
      class={cx(styles.wall, deep && styles.deep)}
      data-top={now.tableTop}
      data-window={says?.window?.kind}
    >
      <div class={styles.lamp} />
      <TopLine model={model} />
      {notice !== null && <WallNotice line={notice} />}
      <ArchWindow stage={stage} says={says} look={WINDOW} />
      {says !== null && (
        <Wall says={says} top={now.tableTop} scope={screenScope(key)} covered={covered} />
      )}
    </div>
  );
}
