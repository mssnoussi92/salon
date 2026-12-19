// Artwork and InitialsTile (UI-02b; 05 §2.2 placeholder colours, §2.11, §3.4, §8.2). Every image
// slot has its initials tile underneath: a missing, loading or failed image leaves it, with no
// layout shift and no broken-image icon (US-19 AC3, US-30 AC2). Images are decorative (`alt=""`):
// the card or row they sit in is named by its words (05 §7.3). The image itself comes through the
// image pipeline (US-30, image-pipeline.ts): its size for the use on this screen, 6 at a time, and
// cancelled when the `<img>` goes.
//
// Using it (US-19, US-26, US-27, US-32, US-33, US-16): pass the provider's URL as it is, and say
// what the image is for when the shape doesn't (a detail page's poster or backdrop):
//   <Artwork name={title} src={item.image} shape="poster" width={185} height={278} />
//   <Artwork name={title} src={movie.image} shape="poster" use="detail-poster" … />
//   <Artwork name={title} src={movie.backdrop} shape="wide" use="backdrop" … />
//   <Artwork name={channel.name} src={channel.image} shape="logo" width={96} height={54} />
// `PosterCard`, `ContinueCard`, `ChannelTile`, `ChannelRow` and `EpisodeRow` already do. A tile in
// a VirtualGrid or VirtualList needs nothing more: a recycled tile's new URL is a new `<img>`, and
// the old one's load is cancelled. Nothing loads an image outside this component.
import type { ImageUse } from '@salon/core/domain';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useImagePipeline } from '../shell/context.ts';
import styles from './artwork.module.css';
import { cx } from './control.ts';
import type { ImagePipeline } from './image-pipeline.ts';

/** The eight placeholder hues of 05 §2.2, `--color-tile-1` to `--color-tile-8`. */
export const TILE_COLOURS = 8;

/**
 * Two letters from a clean title or a channel name (05 §2.11): the first letters of its first two
 * words, or the first two of a single word. Letters and digits only; Latin letters upper-cased.
 */
export function initialsOf(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
  const [first, second] = words;
  if (first === undefined) return '';
  const letters =
    second === undefined
      ? Array.from(first).slice(0, 2)
      : [Array.from(first)[0] ?? '', Array.from(second)[0] ?? ''];
  return letters.join('').toUpperCase();
}

/** The tile colour of a name, 1 to 8, the same every time (FNV-1a over the UTF-16 code units). */
export function tileColourOf(name: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i += 1) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash % TILE_COLOURS) + 1;
}

export interface InitialsTileProps {
  /** Provider text: the clean title or the channel name. */
  readonly name: string;
}

/** Two letters on a muted hue picked from the name (LIVE-13). Hidden from screen readers. */
export function InitialsTile({ name }: InitialsTileProps) {
  return (
    <span class={cx(styles.initials, styles[`tile${tileColourOf(name)}`])} aria-hidden="true">
      <bdi dir="auto">{initialsOf(name)}</bdi>
    </span>
  );
}

/** Posters 2:3; backdrops, stills and channel tiles 16:9; logos fit, never cropped (05 §2.11). */
export type ArtworkShape = 'poster' | 'wide' | 'logo';

/** What an image is for when `use` isn't given: a grid or rail poster, an episode still, a logo. */
const USE_OF_SHAPE: Readonly<Record<ArtworkShape, ImageUse>> = {
  poster: 'poster',
  wide: 'still',
  logo: 'logo',
};

export interface ArtworkProps {
  /** For the initials and their colour. */
  readonly name: string;
  /**
   * The provider's image URL, as it is: the pipeline asks for the size of `use` on this screen
   * (05 §3.4). Omitted or empty: the initials only, no request.
   */
  readonly src?: string | undefined;
  readonly shape: ArtworkShape;
  /**
   * What the image is for (CORE-09a's `ImageUse`), which picks its TMDB size. Default from the
   * shape: `poster` → `poster`, `wide` → `still`, `logo` → `logo`. A detail page passes
   * `detail-poster` or `backdrop`.
   */
  readonly use?: ImageUse;
  /** The image's width and height in CSS px, written on the `<img>` (05 §2.11). */
  readonly width: number;
  readonly height: number;
  /** A logo in a smaller box centred in its tile (a channel tile, 05 §3.3). */
  readonly inset?: boolean;
  readonly class?: string | undefined;
}

/**
 * An image over its initials tile. The `<img>` waits in the pipeline's queue and appears once
 * loaded: phone and desktop fade it in over 120 ms, TV shows it at once (05 §2.11). A new URL is a
 * new `<img>` (keyed), so a recycled tile never keeps an old image, load or failure. A URL that
 * failed this session renders no `<img>` at all (US-30 AC2).
 */
export function Artwork(props: ArtworkProps) {
  const { name, src, width, height } = props;
  const images = useImagePipeline();
  const url =
    src === undefined || src === ''
      ? ''
      : images.urlFor(src, props.use ?? USE_OF_SHAPE[props.shape]);
  return (
    <span
      class={cx(styles.art, styles[props.shape], props.inset === true && styles.inset, props.class)}
      aria-hidden="true"
    >
      <InitialsTile name={name} />
      {url !== '' && !images.failed(url) && (
        <QueuedImage key={url} url={url} width={width} height={height} images={images} />
      )}
    </span>
  );
}

interface QueuedImageProps {
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly images: ImagePipeline;
}

/**
 * The `<img>`, without `src`: the pipeline sets it when the load's turn comes, and the cleanup
 * cancels the load when the element goes (the tile left the window, or its URL changed).
 */
function QueuedImage(props: QueuedImageProps) {
  const { url, images } = props;
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const img = ref.current;
    return img === null ? undefined : images.load(img, url);
  }, [images, url]);
  return (
    <img
      ref={ref}
      class={styles.image}
      width={props.width}
      height={props.height}
      alt=""
      decoding="async"
    />
  );
}
