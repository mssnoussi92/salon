// The arch window on the wall, of the TV's frame and of the laptop's (UI-13b; 05 §2.14): its place is
// there with the words, its picture when it is decoded. The place, the rim and the veil are each frame's.
import { useEffect, useLayoutEffect, useMemo } from 'preact/hooks';
import { useApp } from '../context.ts';
import { lazyPart } from '../lazy-part.ts';
import { useStore } from '../use-store.ts';
import type { StageControl, WallSays } from './types.ts';

/**
 * What stands in the window comes last, in a chunk of its own (DESIGN.md §10): the wall, the words, the
 * window's place and the table never wait for it.
 */
const windowPart = lazyPart(() => import('./window.tsx'));

export interface WindowLook {
  readonly window: string | undefined;
  readonly pane: string | undefined;
  readonly veil: string | undefined;
}

export function ArchWindow(props: {
  readonly stage: StageControl;
  readonly says: WallSays | null;
  readonly look: WindowLook;
}) {
  const { stage, look } = props;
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
  const picture = props.says?.window;
  const shown = picture !== undefined;
  useEffect(() => {
    // One that doesn't come leaves the window its flat ground; the next screen with one asks again.
    if (shown) windowPart.load().catch(() => undefined);
  }, [shown]);
  if (!shown) return null;
  return (
    <div
      class={look.window}
      aria-hidden={picture.kind === 'qr' ? undefined : true}
      data-stage="window"
    >
      <div class={look.pane}>
        {parts !== null && model !== undefined && <parts.WindowPictures model={model} />}
        {picture.veiled === true && <div class={look.veil} />}
      </div>
    </div>
  );
}
