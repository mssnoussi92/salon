// The laptop's frame (UI-13b; docs/briefs/UI-13b.md b1 to b3; 05 §2.12 to §2.14, §3.2, §3.6): the wall
// with its lamp, the top line, the words and the window that the screen gives (`useWall`), and the
// table's place, which is the screen's own `<main>`: the stylesheet makes it the table, so that no
// screen moves in the tree when the mode changes (US-15 AC4). The page scrolls: the wall's words, the
// window and the table with it; the lamp and the top line stay. A lazy chunk (entry.ts). In the player
// (`light: 'off'`) there is no frame, until its screen says that nothing plays.
import { useEffect, useLayoutEffect, useMemo } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { useApp } from '../context.ts';
import { lazyPart } from '../lazy-part.ts';
import { screenScope, type NavigationController } from '../navigation.ts';
import type { HeaderModel } from '../header/header-model.ts';
import type { StageControl, WallSays } from '../stage/types.ts';
import { useLight } from '../stage/use-light.ts';
import { Wall } from '../stage/wall.tsx';
import { useStore } from '../use-store.ts';
import styles from './desktop.module.css';
import { TopLine } from './top-line.tsx';

/**
 * What stands in the window comes last, in a chunk of its own (stage/DESIGN.md §10): the wall, the
 * words, the window's place and the table never wait for it.
 */
const windowPart = lazyPart(() => import('../stage/window.tsx'));

/** The arch window: its place is there with the words, its picture when it is decoded (05 §2.14). */
function ArchWindow({
  stage,
  says,
}: {
  readonly stage: StageControl;
  readonly says: WallSays | null;
}) {
  const { clock } = useApp();
  const parts = useStore(windowPart.views);
  // Kept from one screen to the next: the same film on the next page is still there.
  const model = useMemo(
    () =>
      parts?.createWindowModel({
        wall: stage.parts.wall,
        clock,
        repeating: () => document.documentElement.dataset.keyRepeat !== undefined,
      }),
    [parts, stage, clock],
  );
  useLayoutEffect(() => () => model?.dispose(), [model]);
  const picture = says?.window;
  const shown = picture !== undefined;
  useEffect(() => {
    // One that doesn't come leaves the window its flat ground; the next screen with one asks again.
    if (shown) windowPart.load().catch(() => undefined);
  }, [shown]);
  if (!shown) return null;
  return (
    <div class={styles.window} aria-hidden={picture.kind === 'qr' ? undefined : true}>
      <div class={styles.pane}>
        {parts !== null && model !== undefined && <parts.WindowPictures model={model} />}
        {picture.veiled === true && <div class={styles.veil} />}
      </div>
    </div>
  );
}

export interface DesktopStageProps {
  readonly model: HeaderModel;
  readonly stage: StageControl;
  readonly navigation: NavigationController;
}

export function DesktopStage({ model, stage, navigation }: DesktopStageProps) {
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
      <ArchWindow stage={stage} says={says} />
      {says !== null && (
        <Wall says={says} top={now.tableTop} scope={screenScope(key)} covered={covered} />
      )}
    </div>
  );
}
