// What stands in the shell's arch window, on the laptop now and on the TV with its frame (UI-13b; 05
// §2.14; DESIGN.md §4): the pictures of the window's model, two at most, the new one fading in over the
// last. The window's place, its rim and the veil are the frame's. One chunk with the model: the picture
// is the last thing to come.
import type { ImageUse } from '@salon/core/domain';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { useImagePipeline } from '../context.ts';
import { WindowDrawing } from '../touch/window-picture.tsx';
import { useStore } from '../use-store.ts';
import type { WindowPicture } from './types.ts';
import { pictureKey, pictureUrl, type WindowModel, type WindowPictures } from './window-model.ts';
import styles from './window.module.css';

export { createWindowModel } from './window-model.ts';

const USE: Readonly<Partial<Record<WindowPicture['kind'], ImageUse>>> = {
  backdrop: 'backdrop',
  poster: 'detail-poster',
  plate: 'logo',
};

/**
 * A picture that has a URL. The `<img>` that loads is the one that is shown (window-model.ts): its turn
 * in the image queue, its own `load`, then its own `decode()`.
 */
function QueuedPicture(props: {
  readonly picture: WindowPicture;
  readonly url: string;
  readonly model: WindowModel;
}) {
  const { model, picture } = props;
  const images = useImagePipeline();
  const key = pictureKey(picture);
  const src = images.urlFor(props.url, USE[picture.kind] ?? 'backdrop');
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const img = ref.current;
    if (img === null) return undefined;
    const failed = (): void => model.failed(key);
    if (images.failed(src)) {
      failed();
      return undefined;
    }
    const loaded = (): void => {
      img.decode().then(() => model.arrived(key), failed);
    };
    img.addEventListener('load', loaded);
    img.addEventListener('error', failed);
    const cancel = images.load(img, src);
    return () => {
      img.removeEventListener('load', loaded);
      img.removeEventListener('error', failed);
      cancel();
    };
  }, [images, model, key, src]);
  return <img ref={ref} class={styles[picture.kind]} alt="" decoding="async" />;
}

const PLACES = ['under', 'on', 'coming'] as const satisfies readonly (keyof WindowPictures)[];

/** The model's pictures, each keyed by what it is, so that it keeps its element from place to place. */
export function WindowPictures({ model }: { readonly model: WindowModel }) {
  const pictures = useStore(model.pictures);
  return (
    <>
      {PLACES.map((place) => {
        const picture = pictures[place];
        if (picture === null) return null;
        const url = pictureUrl(picture);
        return (
          <div
            key={pictureKey(picture)}
            class={cx(styles.layer, place === 'coming' ? styles.coming : styles.shown)}
            data-kind={picture.kind}
          >
            {url === undefined ? (
              <WindowDrawing picture={picture} />
            ) : (
              <QueuedPicture picture={picture} url={url} model={model} />
            )}
          </div>
        );
      })}
    </>
  );
}
