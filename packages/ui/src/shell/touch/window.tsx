// The arch window on the phone and the Fold (UI-13c; 05 §2.14): the thing the screen is about, in the
// screen's own page: the picture, a rim of the lamp's light around it, the words at its foot over the
// veil. It gives itself its size. What the entry has of it is this: its place at its size, and the
// words, which never wait for the picture; the picture's own code is a chunk (window-picture.tsx).
import type { ComponentChildren, ComponentType, JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { useUiMode } from '../context.ts';
import type { WindowPicture } from '../stage/types.ts';
import { useTouchLayout } from '../touch-layout.ts';
import styles from './window.module.css';

/** @public UI-14, UI-16 and UI-18 are the first screens with a window. */
export interface WindowProps {
  readonly picture: WindowPicture;
  /** 05 §2.14's table; `failure` is the Fold's only (05 §4.14). */
  readonly size: 'home' | 'film' | 'series' | 'failure';
  /** The words at its foot: the title, the thread, the hour it ends. */
  readonly children?: ComponentChildren;
}

type PictureView = ComponentType<{ readonly picture: WindowPicture }>;

/** The chunk once it is there: the next window draws its picture in its first render. */
let ready: PictureView | null = null;

const fetched = async (): Promise<PictureView> =>
  (ready = (await import('./window-picture.tsx')).WindowPictureView);

function usePictureView(wanted: boolean): PictureView | null {
  const [view, setView] = useState<PictureView | null>(() => ready);
  useEffect(() => {
    if (!wanted || view !== null) return undefined;
    let here = true;
    fetched().then(
      (found) => {
        if (here) setView(() => found);
      },
      // The window stays a flat place, with its words; the next one asks again. Not on the import
      // itself: a stylesheet that fails goes past a handler there (entry.ts).
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [wanted, view]);
  return view;
}

/**
 * The window. Nothing on a phone held sideways, its words included: the screen's words start at the top
 * there; nothing for a failure on a phone; nothing on TV and the desktop, whose shell draws its own.
 *
 * @public UI-14, UI-16 and UI-18 are the first screens with a window.
 */
export function Window({ picture, size, children }: WindowProps): JSX.Element | null {
  const layout = useTouchLayout(useUiMode());
  const shown = layout === 'tablet' || (layout === 'phone' && size !== 'failure');
  const View = usePictureView(shown);
  if (!shown) return null;
  return (
    <div class={cx(styles.window, styles[`${size}Window`])}>
      <div class={styles.pane}>
        {View !== null && <View picture={picture} />}
        {picture.veiled === true && <div class={styles.veil} />}
        {children !== undefined && children !== null && (
          <div class={styles.windowWords}>{children}</div>
        )}
      </div>
    </div>
  );
}
