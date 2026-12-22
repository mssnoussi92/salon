// The `<img>` of the kit (UI-02b, US-30; split out of artwork.tsx in UI-13a; 05 §2.11): it waits in
// the image pipeline's queue and appears once loaded. Artwork and Plate show it over the slot's flat
// colour, and draw the ornament or the initials instead when there is nothing to show.
import type { ImageUse } from '@salon/core/domain';
import { useCallback, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useImagePipeline } from '../shell/context.ts';
import type { ImagePipeline } from './image-pipeline.ts';
import styles from './picture.module.css';

/** What a slot shows: the URL to request, or nothing to show. */
export interface PictureState {
  /** The provider's URL at the size of its use on this screen (05 §3.4); empty: none was given. */
  readonly url: string;
  /** No URL, or its request failed this session: the ornament or the initials stand there. */
  readonly missing: boolean;
  /** Its request failed just now. */
  readonly failed: () => void;
  readonly images: ImagePipeline;
}

/** The picture of a slot. A failure renders the slot once more; nothing else does. */
export function usePicture(src: string | undefined, use: ImageUse): PictureState {
  const images = useImagePipeline();
  const url = src === undefined || src === '' ? '' : images.urlFor(src, use);
  const [failure, setFailure] = useState('');
  const failed = useCallback(() => setFailure(url), [url]);
  return { url, missing: url === '' || failure === url || images.failed(url), failed, images };
}

export interface QueuedImageProps {
  readonly picture: PictureState;
  /** The image's width and height in CSS px, written on the `<img>` (05 §2.11). */
  readonly width: number;
  readonly height: number;
  readonly class?: string | undefined;
}

/**
 * The `<img>`, without `src`: the pipeline sets it when the load's turn comes, and the cleanup
 * cancels the load when the element goes (the tile left the window, or its URL changed). Give it
 * `key={picture.url}`: a recycled tile never keeps an old image, load or failure.
 */
export function QueuedImage({ picture, width, height, class: className = '' }: QueuedImageProps) {
  const { url, images, failed } = picture;
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const img = ref.current;
    return img === null ? undefined : images.load(img, url, failed);
  }, [images, url, failed]);
  return (
    <img
      ref={ref}
      class={`${styles.image} ${className}`.trim()}
      width={width}
      height={height}
      alt=""
      decoding="async"
    />
  );
}
