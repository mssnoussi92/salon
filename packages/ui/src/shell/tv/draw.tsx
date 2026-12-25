// Nodes for painted tiles (UI-21; virtual DESIGN.md §18): written as JSX, made once in a root of their
// own, then changed by hand. Preact never looks at them again.
import { render, type ComponentChildren } from 'preact';
import type { ImageUse } from '@salon/core/domain';
import type { Unsubscribe } from '@salon/core/ports';
import type { ImagePipeline } from '../../components/image-pipeline.ts';
import type { WindowOptions } from '../../virtual/index.ts';

/**
 * The lines drawn around the ones on screen (virtual DESIGN.md §6, §18): a quarter of a screen, so one
 * line of posters and two rows, and the next one at every move. Each is a layer the TV keeps in memory.
 */
export const TV_WINDOW: WindowOptions = { overscan: 0.25, margin: 0.1 };

/** The elements `what` makes, out of its root. */
export function made(what: ComponentChildren): readonly HTMLElement[] {
  const host = document.createElement('div');
  render(what, host);
  return Array.from(host.children) as HTMLElement[];
}

/** The one element of `root` with `data-part="‹name›"`. */
export function part(root: readonly HTMLElement[], name: string): HTMLElement {
  for (const node of root) {
    const found =
      node.dataset['part'] === name
        ? node
        : node.querySelector<HTMLElement>(`[data-part='${name}']`);
    if (found !== null) return found;
  }
  throw new Error(`no part ${name}`);
}

/** What writes a line of words into `node`: only when they change, and into the same text node. */
export function words(node: HTMLElement): (text: string) => void {
  const text = document.createTextNode('');
  node.append(text);
  return (say) => {
    if (text.data !== say) text.data = say;
  };
}

/** The pipeline's mark on an image that is there: a tile's picture is seen with it only. */
const LOADED = 'data-loaded';

/** What a tile's picture has come to: nothing asked, on its way, there, or none to be had. */
type PictureState = 'none' | 'waiting' | 'there' | 'missing';

/**
 * The `<img>` of a painted tile, through the image pipeline: one element for every item it shows. The
 * focused tile's own (`follow`) asks for nothing: it shows what the real tile's has, when it has it.
 */
export class TilePicture {
  private readonly img: HTMLImageElement;
  private readonly images: ImagePipeline;
  private readonly use: ImageUse;
  /** Called with true when there is nothing to show: no URL, or it failed. */
  private readonly missing: (missing: boolean) => void;
  private url: string | undefined;
  private state: PictureState = 'none';
  private cancel: Unsubscribe | undefined;
  private follower: TilePicture | undefined;
  private leader: TilePicture | undefined;

  constructor(
    img: HTMLElement,
    images: ImagePipeline,
    use: ImageUse,
    missing: (missing: boolean) => void,
  ) {
    this.img = img as HTMLImageElement;
    this.images = images;
    this.use = use;
    this.missing = missing;
    this.img.addEventListener('load', () => {
      if (this.state === 'waiting') this.come('there');
    });
  }

  show(src: string | undefined): void {
    const url = src === undefined || src === '' ? '' : this.images.urlFor(src, this.use);
    if (url === this.url) {
      // Another item, with none either: what stands in its place is written again, for this one.
      if (this.state === 'missing') this.come('missing');
      return;
    }
    this.clear();
    this.url = url;
    if (url === '' || this.images.failed(url)) {
      this.img.hidden = true;
      this.come('missing');
      return;
    }
    this.missing(false);
    this.come('waiting');
    this.cancel = this.images.load(this.img, url, () => this.come('missing'));
  }

  /** Shows `other`'s picture, now or once it is there; undefined: none. */
  follow(other: TilePicture | undefined): void {
    if (this.leader !== other) {
      if (this.leader?.follower === this) this.leader.follower = undefined;
      this.leader = other;
      if (other !== undefined) other.follower = this;
    }
    this.copy();
  }

  clear(): void {
    this.cancel?.();
    this.cancel = undefined;
    this.url = undefined;
    // The pipeline takes the picture back, not the mark: without it, the browser's empty frame showed.
    this.img.removeAttribute(LOADED);
    this.come('none');
  }

  private come(state: PictureState): void {
    this.state = state;
    if (state === 'missing') this.missing(true);
    this.follower?.copy();
  }

  private copy(): void {
    const { img, leader } = this;
    const url = leader?.state === 'there' ? leader.url : undefined;
    this.missing(leader?.state === 'missing');
    if (url === this.url) return;
    this.url = url;
    if (url === undefined) {
      img.removeAttribute(LOADED);
      img.removeAttribute('src');
      return;
    }
    img.src = url;
    img.setAttribute(LOADED, '');
  }
}
