// Nodes for painted tiles (UI-21; virtual DESIGN.md §18): written as JSX, made once in a root of their
// own, then changed by hand. Preact never looks at them again.
import { render, type ComponentChildren } from 'preact';
import type { ImageUse } from '@salon/core/domain';
import type { Unsubscribe } from '@salon/core/ports';
import type { ImagePipeline } from '../../components/image-pipeline.ts';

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

/** Writes a line, only when it says something else. */
export function write(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** The `<img>` of a painted tile, through the image pipeline: one element for every item it shows. */
export class TilePicture {
  private readonly img: HTMLImageElement;
  private readonly images: ImagePipeline;
  private readonly use: ImageUse;
  /** Called with true when there is nothing to show: no URL, or it failed. */
  private readonly missing: (missing: boolean) => void;
  private url: string | undefined;
  private cancel: Unsubscribe | undefined;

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
  }

  show(src: string | undefined): void {
    const url = src === undefined || src === '' ? '' : this.images.urlFor(src, this.use);
    if (url === this.url) return;
    this.clear();
    this.url = url;
    const none = url === '' || this.images.failed(url);
    this.img.hidden = none;
    this.missing(none);
    if (!none) this.cancel = this.images.load(this.img, url, () => this.missing(true));
  }

  clear(): void {
    this.cancel?.();
    this.cancel = undefined;
    this.url = undefined;
  }
}
