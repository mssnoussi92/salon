// Artwork (UI-02b; UI-13a; 05 §2.11, §3.4, §8.2): a poster, a still, a backdrop or a channel's logo.
// Every slot has its place kept: a missing or failed image leaves the ornament (a film, a series, an
// episode) or the channel's initials on its plate, with no layout shift and no broken-image icon
// (US-19 AC3, US-30 AC2); while it loads, the slot is flat. Images are decorative (`alt=""`): the
// card or row they sit in is named by its words (05 §7.3). The image itself comes through the image
// pipeline (US-30, image-pipeline.ts): its size for the use on this screen, 6 at a time, and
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
// the old one's load is cancelled. Nothing loads an image outside this component and `Plate`.
import type { ImageUse } from '@salon/core/domain';
import type { ComponentChildren } from 'preact';
import styles from './artwork.module.css';
import { cx } from './control.ts';
import { Ornament } from './ornament.tsx';
import { QueuedImage, usePicture, type PictureState } from './picture.tsx';
import { Plate } from './plate.tsx';

/** Posters 2:3; backdrops and episode stills 16:9; a channel's logo on its plate, 16:9 (05 §2.11). */
export type ArtworkShape = 'poster' | 'wide' | 'logo';

export interface ArtworkProps {
  /** For the ornament or the initials. */
  readonly name: string;
  /**
   * The provider's image URL, as it is: the pipeline asks for the size of `use` on this screen
   * (05 §3.4). Omitted or empty: the ornament or the initials, no request.
   */
  readonly src?: string | undefined;
  readonly shape: ArtworkShape;
  /**
   * What the image is for (CORE-09a's `ImageUse`), which picks its TMDB size. Default from the
   * shape: `poster` → `poster`, `wide` → `still`. A detail page passes `detail-poster` or `backdrop`.
   */
  readonly use?: ImageUse;
  /** The image's width and height in CSS px, written on the `<img>` (05 §2.11). */
  readonly width: number;
  readonly height: number;
  readonly class?: string | undefined;
}

/**
 * An image in its slot. The `<img>` waits in the pipeline's queue and appears once loaded: phone and
 * desktop fade it in over 120 ms, TV shows it at once (05 §2.11). A URL that failed this session
 * renders no `<img>` at all (US-30 AC2).
 */
export function Artwork(props: ArtworkProps) {
  const { name, src, shape, use, width, height } = props;
  return shape === 'logo' ? (
    <Plate logo={src} name={name} class={props.class} />
  ) : (
    <Picture
      name={name}
      src={src}
      shape={shape}
      use={use ?? (shape === 'poster' ? 'poster' : 'still')}
      width={width}
      height={height}
      class={props.class}
    />
  );
}

type PictureProps = Omit<ArtworkProps, 'shape' | 'use'> & {
  readonly shape: 'poster' | 'wide';
  readonly use: ImageUse;
};

function Picture({ src, use, ...rest }: PictureProps) {
  return <Slot {...rest} picture={usePicture(src, use)} />;
}

export interface SlotProps extends Pick<ArtworkProps, 'name' | 'width' | 'height' | 'class'> {
  readonly shape: 'poster' | 'wide';
  readonly picture: PictureState;
  /** A card's: the ornament carries the title, with its year, on a plate at its foot. */
  readonly titled?: boolean;
  readonly year?: string | undefined;
  readonly next?: boolean | undefined;
  /** At the picture's foot, over a veil; just above the plate of an ornament. */
  readonly children?: ComponentChildren;
}

/** The slot while a held key races past: its colour, and nothing asked for. */
export function FlatSlot({ shape }: Pick<SlotProps, 'shape'>) {
  return <span class={cx(styles.art, styles[shape])} aria-hidden="true" />;
}

/** The slot of a picture its caller asked for (`usePicture`): the cards', which say its words. */
export function Slot(props: SlotProps) {
  const { name, shape, picture, titled = false, children } = props;
  const label = titled ? 'plate' : 'none';
  return (
    <span class={cx(styles.art, styles[shape], props.class)} aria-hidden="true">
      {picture.missing ? (
        <Ornament title={name} label={label} year={props.year} next={props.next}>
          {children}
        </Ornament>
      ) : (
        <>
          <QueuedImage
            key={picture.url}
            picture={picture}
            width={props.width}
            height={props.height}
          />
          {children !== undefined && children !== false && (
            <span class={styles.foot}>{children}</span>
          )}
        </>
      )}
    </span>
  );
}
