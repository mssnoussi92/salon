// What the arch window shows (UI-13c; 05 §2.14 "What it shows, in this order"): the backdrop, the poster
// cropped above the words that are printed on it, a channel's logo on a plate that fills the arch, the
// ornament without a label, the mark, an icon, or a code. A picture that doesn't come leaves the
// ornament or the channel's initials. A lazy chunk (window.tsx). Decorative: the words name it.
import type { ComponentChildren } from 'preact';
import { cx } from '../../components/control.ts';
import { Ornament } from '../../components/ornament.tsx';
import { QueuedImage, usePicture } from '../../components/picture.tsx';
import { InitialsTile } from '../../components/plate.tsx';
import { Icon, Mark } from '../../icons/index.ts';
import type { WindowPicture } from '../stage/types.ts';
import styles from './window-picture.module.css';

function Photo({ picture }: { readonly picture: WindowPicture & { kind: 'backdrop' | 'poster' } }) {
  const { kind, url, seed } = picture;
  const poster = kind === 'poster';
  const image = usePicture(url, poster ? 'detail-poster' : 'backdrop');
  if (image.missing) return <Drawing seed={seed} />;
  return (
    <QueuedImage
      key={image.url}
      picture={image}
      width={poster ? 342 : 780}
      height={poster ? 513 : 439}
      class={poster ? styles.poster : styles.backdrop}
    />
  );
}

/** The words at the window's foot name it. */
const UNLABELLED = 'none';

/** The ornament, as wide as it must be to fill a window taller than its 2:3. */
function Drawing({ seed }: { readonly seed: string }) {
  return (
    <div class={styles.ornament}>
      <Ornament title={seed} label={UNLABELLED} />
    </div>
  );
}

/** A channel without a logo: its initials, as large as the window. */
const Initials = ({ name }: { readonly name: string }) => (
  <div class={styles.plate}>
    <InitialsTile name={name} />
  </div>
);

function ChannelPlate({ picture }: { readonly picture: WindowPicture & { kind: 'plate' } }) {
  const logo = usePicture(picture.url, 'logo');
  if (logo.missing) return <Initials name={picture.name} />;
  return (
    <div class={styles.plate}>
      <div class={styles.logoBox}>
        <QueuedImage key={logo.url} picture={logo} width={320} height={180} class={styles.logo} />
      </div>
    </div>
  );
}

const Middle = (props: { readonly class: string | undefined; children: ComponentChildren }) => (
  <div class={cx(styles.middle, props.class)}>{props.children}</div>
);

/** What needs no request, on every device (stage/window.tsx has the laptop's pictures). */
export function WindowDrawing({ picture }: { readonly picture: WindowPicture }) {
  switch (picture.kind) {
    case 'plate':
      return <Initials name={picture.name} />;
    case 'mark':
      return (
        <Middle class={cx(styles.mark, picture.lit ? styles.lit : styles.out)}>
          <Mark />
        </Middle>
      );
    case 'icon':
      return (
        <Middle class={styles.icon}>
          <Icon name={picture.icon} size="inline" />
        </Middle>
      );
    case 'qr':
      return (
        <Middle class={styles.code}>
          <div class={styles.codeBox} role="img" aria-label={picture.label}>
            {picture.code}
          </div>
        </Middle>
      );
    default:
      return <Drawing seed={picture.seed} />;
  }
}

export function WindowPictureView({ picture }: { readonly picture: WindowPicture }) {
  switch (picture.kind) {
    case 'backdrop':
    case 'poster':
      return <Photo picture={picture} />;
    case 'plate':
      return <ChannelPlate picture={picture} />;
    default:
      return <WindowDrawing picture={picture} />;
  }
}
