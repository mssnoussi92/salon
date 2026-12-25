// What a painted tile is made of (UI-21; virtual DESIGN.md §18): nodes made once, words written into one
// text node, and one `<img>` for every item, with the focused tile's copy following the real one's.
import { describe, expect, it, vi } from 'vitest';
import type { ImagePipeline } from '../../components/image-pipeline.ts';
import { made, part, TilePicture, words } from './draw.tsx';

/** Loads wait until the test ends them; `hidden` and the mark as the pipeline writes them. */
function fakeImages() {
  const failed = new Set<string>();
  const loads: { img: HTMLImageElement; url: string; end(ok: boolean): void; stopped: boolean }[] =
    [];
  const images: ImagePipeline = {
    urlFor: (src) => src,
    failed: (url) => failed.has(url),
    load(img, url, onFailed) {
      img.removeAttribute('data-loaded');
      img.hidden = false;
      const load = {
        img,
        url,
        stopped: false,
        end(ok: boolean) {
          if (ok) {
            img.setAttribute('data-loaded', '');
            img.dispatchEvent(new Event('load'));
          } else {
            img.hidden = true;
            failed.add(url);
            onFailed?.();
          }
        },
      };
      loads.push(load);
      return () => {
        load.stopped = true;
        img.removeAttribute('src');
      };
    },
    hold: () => () => undefined,
  };
  return { images, loads };
}

function pictures() {
  const { images, loads } = fakeImages();
  const img = document.createElement('img');
  const missing = vi.fn<(missing: boolean) => void>();
  const tile = new TilePicture(img, images, 'poster', missing);
  const copyImg = document.createElement('img');
  const copyMissing = vi.fn<(missing: boolean) => void>();
  const copy = new TilePicture(copyImg, images, 'poster', copyMissing);
  return { loads, img, missing, tile, copyImg, copyMissing, copy };
}

const seen = (img: HTMLImageElement): boolean => img.hasAttribute('data-loaded');

describe('nodes and words', () => {
  it('makes the elements of the JSX and finds a part, at the root or in it', () => {
    const nodes = made(
      <>
        <button type="button" data-part="row">
          <span data-part="name" />
        </button>
        <i data-part="star" />
      </>,
    );
    expect(nodes).toHaveLength(2);
    expect(part(nodes, 'row')).toBe(nodes[0]);
    expect(part(nodes, 'name').tagName).toBe('SPAN');
    expect(part(nodes, 'star')).toBe(nodes[1]);
    expect(() => part(nodes, 'none')).toThrow('no part none');
  });

  it('writes into the same text node, and only what changed', () => {
    const node = document.createElement('p');
    const say = words(node);
    const text = node.firstChild;
    say('One');
    expect(node.textContent).toBe('One');
    say('Two');
    expect(node.firstChild).toBe(text);
    expect(node.textContent).toBe('Two');
  });
});

describe('a tile’s picture', () => {
  it('asks for it once, says when there is none, and takes its mark back with it', () => {
    const { loads, img, missing, tile } = pictures();
    tile.show('http://images.example/1.jpg');
    tile.show('http://images.example/1.jpg');
    expect(loads).toHaveLength(1);
    loads[0]?.end(true);
    expect(seen(img)).toBe(true);
    tile.clear();
    expect(loads[0]?.stopped).toBe(true);
    // Without this an `<img>` with no `src` showed the browser's empty frame while an arrow was held.
    expect(seen(img)).toBe(false);
    tile.show(undefined);
    expect(missing).toHaveBeenLastCalledWith(true);
    expect(loads).toHaveLength(1);
  });

  it('one that fails says so, and isn’t asked for again', () => {
    const { loads, missing, tile } = pictures();
    tile.show('http://images.example/2.jpg');
    expect(missing).toHaveBeenLastCalledWith(false);
    loads[0]?.end(false);
    expect(missing).toHaveBeenLastCalledWith(true);
    tile.clear();
    tile.show('http://images.example/2.jpg');
    expect(loads).toHaveLength(1);
    expect(missing).toHaveBeenLastCalledWith(true);
  });

  it('the next item has none either, or the same one that failed: said again, for its own title', () => {
    const { loads, missing, tile, copy, copyMissing } = pictures();
    tile.show('');
    copy.follow(tile);
    missing.mockClear();
    copyMissing.mockClear();
    tile.show(undefined);
    expect(missing.mock.calls).toEqual([[true]]);
    expect(copyMissing.mock.calls).toEqual([[true]]);
    tile.show('http://images.example/5.jpg');
    loads[0]?.end(false);
    missing.mockClear();
    tile.show('http://images.example/5.jpg');
    expect(missing.mock.calls).toEqual([[true]]);
    expect(loads).toHaveLength(1);
  });

  it('the copy shows the tile’s once it is there, and loads nothing itself', () => {
    const { loads, tile, copy, copyImg, copyMissing } = pictures();
    tile.show('http://images.example/3.jpg');
    copy.follow(tile);
    expect(seen(copyImg)).toBe(false);
    loads[0]?.end(true);
    expect(seen(copyImg)).toBe(true);
    expect(copyImg.src).toBe('http://images.example/3.jpg');
    expect(loads).toHaveLength(1);
    // The tile's item goes (a held key races past): the copy's picture goes with it.
    tile.clear();
    expect(seen(copyImg)).toBe(false);
    expect(copyImg.hasAttribute('src')).toBe(false);
    tile.show(undefined);
    expect(copyMissing).toHaveBeenLastCalledWith(true);
  });

  it('a copy that moved on no longer hears of the tile it left', () => {
    const { loads, tile, copy, copyImg } = pictures();
    const { tile: other } = pictures();
    tile.show('http://images.example/4.jpg');
    copy.follow(tile);
    copy.follow(other);
    loads[0]?.end(true);
    expect(seen(copyImg)).toBe(false);
    copy.follow(tile);
    expect(seen(copyImg)).toBe(true);
    copy.follow(undefined);
    expect(seen(copyImg)).toBe(false);
  });
});
