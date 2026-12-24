// Artwork through the image pipeline (US-30; LIVE-13, US-56 AC2; 05 §2.11, §3.4, §4.15.1): the size
// for its use on this screen, the ornament or the initials where there is none (UI-13a), no request for
// a URL that failed, a load cancelled when its tile goes or a virtual grid recycles it. happy-dom
// loads no image: a test fires the `<img>`'s `load` or `error` itself.
import type { ImageScreen } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { render, type ComponentChildren } from 'preact';
import { afterEach, describe, expect, it } from 'vitest';
import { en } from '../i18n/en.ts';
import { createTranslator } from '../i18n/translator.ts';
import type { I18n } from '../i18n/types.ts';
import { AppContextProvider } from '../shell/context.ts';
import type { AppContext } from '../shell/types.ts';
import { useFocusItem } from '../shell/focus/index.ts';
import type { TileProps } from '../virtual/types.ts';
import { POSTER_GRID } from '../virtual/layouts.ts';
import {
  films,
  harness,
  installDom,
  mount,
  Screen,
  tiles,
  unmount,
  type Film,
} from '../virtual/test-support.tsx';
import { VirtualGrid } from '../virtual/virtual-grid.tsx';
import artworkCss from './artwork.module.css?raw';
import { Artwork } from './artwork.tsx';
import { ChannelTile, PosterCard } from './cards.tsx';
import { createImagePipeline, type ImagePipeline } from './image-pipeline.ts';
import ornamentStyles from './ornament.module.css';
import pictureCss from './picture.module.css?raw';
import plateStyles from './plate.module.css';
import { ChannelRow } from './rows.tsx';
import { byClass, kit, sync, type Kit, unmountKits } from './test-support.tsx';

const TMDB = 'http://image.tmdb.org/t/p/original/example.jpg';
const sized = (size: string): string => `http://image.tmdb.org/t/p/${size}/example.jpg`;
const url = (i: number): string => `http://provider.example:8080/images/${i}.jpg`;

const host = document.createElement('div');
document.body.append(host);

/** Renders `node` with only an image pipeline in the app context, as Artwork needs. */
function show(node: ComponentChildren, images: ImagePipeline): void {
  const app = { images } as unknown as AppContext;
  sync(() => render(<AppContextProvider value={app}>{node}</AppContextProvider>, host));
}

const imgs = (root: ParentNode = host): HTMLImageElement[] =>
  Array.from(root.querySelectorAll('img'));
const fire = (img: HTMLImageElement | undefined, type: 'load' | 'error'): void =>
  sync(() => img?.dispatchEvent(new Event(type)));
/** Loads started and not ended. */
const running = (list: readonly HTMLImageElement[]): HTMLImageElement[] =>
  list.filter((img) => img.hasAttribute('src') && !img.hasAttribute('data-loaded') && !img.hidden);
const pipeline = (screen?: ImageScreen): ImagePipeline =>
  createImagePipeline({ visibility: () => undefined, ...(screen && { screen: () => screen }) });

let k: Kit;
afterEach(() => {
  sync(() => render(null, host));
  unmountKits();
});

describe('Artwork: the size for its use on this screen (US-30 AC1, AC2; 05 §3.4)', () => {
  it.each([
    ['tv', 2, 1920, 'poster', 'poster', 'w185'],
    ['touch', 2.625, 412, 'poster', 'poster', 'w342'],
    ['desktop', 1, 1366, 'poster', 'poster', 'w185'],
    ['desktop', 2, 1366, 'poster', 'poster', 'w342'],
    ['tv', 1, 1920, 'poster', 'detail-poster', 'w342'],
    ['touch', 3, 412, 'wide', 'backdrop', 'w780'],
    ['desktop', 1, 1440, 'wide', 'backdrop', 'w1280'],
    ['desktop', 1, 1366, 'wide', undefined, 'w300'],
  ] as const)(
    '%s at ratio %d, %d px wide: a %s for %s asks for %s',
    (mode, ratio, width, shape, use, size) => {
      show(
        <Artwork
          name="Example"
          src={TMDB}
          shape={shape}
          {...(use === undefined ? {} : { use })}
          width={185}
          height={278}
        />,
        pipeline({ mode, pixelRatio: ratio, viewportWidth: width }),
      );
      expect(imgs()[0]?.getAttribute('src')).toBe(sized(size));
    },
  );

  it('a poster by default on a grid; a logo and any other URL as they are', () => {
    const images = pipeline({ mode: 'touch', pixelRatio: 3, viewportWidth: 412 });
    show(
      <>
        <Artwork name="Example" src={TMDB} shape="poster" width={185} height={278} />
        <Artwork name="Kelvo" src={TMDB} shape="logo" width={96} height={54} />
        <Artwork name="Zorvane" src={url(1)} shape="poster" width={185} height={278} />
      </>,
      images,
    );
    expect(imgs().map((img) => img.getAttribute('src'))).toEqual([sized('w342'), TMDB, url(1)]);
  });

  it('outside the shell, a shared pipeline with desktop sizes', () => {
    sync(() =>
      render(<Artwork name="Example" src={TMDB} shape="poster" width={185} height={278} />, host),
    );
    expect(imgs()[0]?.getAttribute('src')).toBe(sized('w185'));
  });
});

describe('Artwork: a missing image keeps its place (05 §2.11, §4.15.1; US-30 AC2)', () => {
  const ornaments = () => host.querySelectorAll(`.${ornamentStyles.ornament ?? ''}`).length;

  it('without a URL (or an empty one): the ornament, or a logo’s initials; no img, no request', () => {
    show(
      <>
        <Artwork name="Zorvane" shape="poster" width={185} height={278} />
        <Artwork name="Kelvo" src="" shape="logo" width={96} height={54} />
      </>,
      pipeline(),
    );
    expect(imgs()).toEqual([]);
    expect(ornaments()).toBe(1);
    expect(host.textContent).toBe('KE');
  });

  it('while it waits and loads: the flat slot, no ornament that flickers; the img has its size and no src until its turn', () => {
    const images = pipeline();
    show(
      Array.from({ length: 7 }, (_, i) => (
        <Artwork name="Zorvane" src={url(i)} shape="poster" width={185} height={278} />
      )),
      images,
    );
    const list = imgs();
    expect(running(list)).toEqual(list.slice(0, 6));
    const waiting = list[6];
    expect(waiting?.hasAttribute('src')).toBe(false);
    expect(waiting?.getAttribute('width')).toBe('185');
    expect(waiting?.getAttribute('height')).toBe('278');
    expect(waiting?.getAttribute('decoding')).toBe('async');
    expect(waiting?.getAttribute('alt')).toBe('');
    expect(waiting?.parentElement?.children).toHaveLength(1);
    expect(ornaments()).toBe(0);
    fire(list[0], 'load');
    expect(list[0]?.hasAttribute('data-loaded')).toBe(true);
    expect(waiting?.getAttribute('src')).toBe(url(6));
  });

  it('no layout shift: the box keeps its size from its shape, and the image fills it', () => {
    /** The declarations of the rule with exactly this selector (not one in a selector list). */
    const rule = (css: string, selector: string): string =>
      new RegExp(`(?:^|\\n)(?<!,\\n)${selector.replace(/[.[\]()']/g, '\\$&')} \\{([^}]*)\\}`).exec(
        css,
      )?.[1] ?? '';
    expect(rule(artworkCss, '.poster')).toMatch(/padding-block-start: 150%/);
    expect(rule(artworkCss, '.wide')).toMatch(/padding-block-start: 56\.25%/);
    expect(rule(pictureCss, '.image')).toMatch(/position: absolute/);
    expect(rule(pictureCss, '.image')).toMatch(/opacity: 0/);
    expect(rule(pictureCss, '.image[data-loaded]')).toMatch(/opacity: 1/);
    // Low effects (TV) drop the fade only: a waiting picture shows nothing of itself.
    expect(rule(pictureCss, ":root[data-effects='low'] .image")).not.toMatch(/opacity/);
  });

  it('a failed image gives its place up, and its URL is not requested again', () => {
    const images = pipeline();
    show(<Artwork name="Zorvane" src={url(1)} shape="wide" width={300} height={169} />, images);
    const [failed] = imgs();
    fire(failed, 'error');
    expect(imgs()).toEqual([]);
    expect(failed?.hasAttribute('src')).toBe(false);
    expect(ornaments()).toBe(1);
    show(
      <>
        <Artwork name="Zorvane" src={url(1)} shape="wide" width={300} height={169} />
        <Artwork name="Kelvo" src={url(1)} shape="logo" width={185} height={278} />
      </>,
      images,
    );
    expect(imgs()).toEqual([]);
    expect(ornaments()).toBe(1);
    expect(host.textContent).toBe('KE');
  });

  it('a new URL is a new img: the old load is cancelled and the new one starts clean', () => {
    const images = pipeline();
    const view = (src: string) => (
      <Artwork name="Zorvane" src={src} shape="poster" width={185} height={278} />
    );
    show(view(url(1)), images);
    const [old] = imgs();
    show(view(url(2)), images);
    const [next] = imgs();
    expect(next).not.toBe(old);
    expect(old?.hasAttribute('src')).toBe(false);
    expect(next?.getAttribute('src')).toBe(url(2));
    expect(next?.hidden).toBe(false);
  });

  it('a removed tile cancels its load and gives the slot to the next; a loaded one is released', () => {
    const images = pipeline();
    const view = (count: number) =>
      Array.from({ length: count }, (_, i) => (
        <Artwork key={i} name="Zorvane" src={url(i)} shape="poster" width={185} height={278} />
      ));
    show(view(8), images);
    const list = imgs();
    fire(list[0], 'load');
    show(
      view(8).filter((_, i) => i !== 0 && i !== 3),
      images,
    );
    expect(list[0]?.hasAttribute('src')).toBe(false);
    expect(list[3]?.hasAttribute('src')).toBe(false);
    expect(running(imgs())).toEqual([list[1], list[2], list[4], list[5], list[6], list[7]]);
  });
});

describe('the logo fallback (US-19 AC3, LIVE-13)', () => {
  it('a channel row without a logo, or with a broken one, shows the initials in the same box', () => {
    k = kit();
    const Row = (props: { id: string; name: string; logo?: string }) => (
      <ChannelRow
        control={{ ref: useFocusItem(props.id) }}
        name={props.name}
        favourite={false}
        {...(props.logo === undefined ? {} : { logo: props.logo })}
      />
    );
    k.show(
      <>
        <Row id="a" name="Kelvo News" />
        <Row id="b" name="Zorvane Sport" logo={url(1)} />
      </>,
    );
    const [first, second] = Array.from(k.host.querySelectorAll(`.${plateStyles.plate ?? ''}`));
    expect(first?.querySelector('img')).toBeNull();
    expect(first?.textContent).toBe('KN');
    const logo = second?.querySelector('img') ?? undefined;
    expect(logo?.getAttribute('src')).toBe(url(1));
    expect(second?.textContent).toBe('');
    fire(logo, 'error');
    expect(second?.querySelector('img')).toBeNull();
    expect(second?.textContent).toBe('ZS');
    expect(k.images.failed(url(1))).toBe(true);
  });

  it('a channel tile’s logo loads through the kit’s pipeline and times out into its initials', () => {
    k = kit();
    const Tile = () => (
      <ChannelTile control={{ ref: useFocusItem('tile') }} name="Kelvo" logo={url(2)} />
    );
    k.show(<Tile />);
    const logo = k.host.querySelector('img');
    expect(logo?.getAttribute('src')).toBe(url(2));
    k.clock.advance(10_000);
    expect(k.host.querySelector('img')).toBeNull();
    expect(byClass(k.host, plateStyles, 'initials')?.textContent).toBe('KE');
  });
});

describe('a recycled virtual grid (UI-04 DESIGN.md §7; US-30 AC3, US-56 AC2)', () => {
  /** A TV grid tile: a poster card whose art is the item's own image. */
  function PosterTile(props: TileProps<Film>) {
    return <PosterCard control={props.control} title={props.item.name} art={url(props.index)} />;
  }

  it('walking a 2,000-poster TV grid: never more than 6 loads, and every recycled tile’s load is cancelled', () => {
    const dom = installDom();
    try {
      const h = harness();
      const images = createImagePipeline({ clock: h.clock, visibility: () => undefined });
      // The cards' chips read the translator; the rest of I18n isn't used.
      const i18n = { translator: writable(createTranslator('en', en)) } as unknown as I18n;
      const page = mount(
        <Screen h={h} app={{ images, i18n }}>
          <VirtualGrid
            id="grid"
            items={films(2000)}
            itemKey={(film) => film.id}
            Tile={PosterTile}
            label="Films"
            layout={POSTER_GRID.tv}
          />
        </Screen>,
      );
      sync(() => h.engine.focus('s/grid', { index: 0 }));
      const seen = new Set<HTMLImageElement>();
      const first = imgs(page);
      expect(running(first)).toHaveLength(6);
      for (let row = 0; row < 100; row += 1) {
        h.press('down');
        const now = imgs(page);
        now.forEach((img) => seen.add(img));
        expect(running(now).length).toBeLessThanOrEqual(6);
        // Every other row, the two oldest loads end, as images do while the focus moves.
        if (row % 2 === 0)
          running(now)
            .slice(0, 2)
            .forEach((img) => fire(img, 'load'));
      }
      const shown = new Set(imgs(page));
      const gone = Array.from(seen).filter((img) => !shown.has(img));
      expect(gone.length).toBeGreaterThan(100);
      expect(gone.every((img) => !img.hasAttribute('src'))).toBe(true);
      // The tiles on screen at the end: each shows its own item's image, or waits for it.
      const wrong = tiles(page).filter((li) => {
        const src = li.querySelector('img')?.getAttribute('src');
        return src != null && src !== url(Number(li.getAttribute('aria-posinset')) - 1);
      });
      expect(wrong).toEqual([]);
      expect(running(imgs(page))).toHaveLength(6);
    } finally {
      unmount();
      dom.restore();
    }
  });
});
