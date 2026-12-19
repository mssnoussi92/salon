// TMDB image sizes (CORE-09a; PRD US-30 AC1–AC2, §5.1 Images; UX §3.4). Placeholder file names.
import { describe, expect, it } from 'vitest';
import {
  IMAGE_USES,
  TMDB_SIZES,
  WIDE_BACKDROP_MIN_WIDTH,
  imageUrlFor,
  tmdbSizeFor,
  withTmdbSize,
  type ImageScreen,
  type ImageUse,
  type TmdbSize,
} from './tmdb.ts';

const TMDB = 'https://image.tmdb.org/t/p';

describe('withTmdbSize (US-30 AC1)', () => {
  it('rewrites the size segment of a TMDB image URL', () => {
    expect(withTmdbSize(`${TMDB}/w400/example.jpg`, 'w185')).toBe(`${TMDB}/w185/example.jpg`);
    expect(withTmdbSize(`${TMDB}/original/example.jpg`, 'w780')).toBe(`${TMDB}/w780/example.jpg`);
    expect(withTmdbSize(`${TMDB}/w600_and_h900_bestv2/example.jpg`, 'w342')).toBe(
      `${TMDB}/w342/example.jpg`,
    );
    expect(withTmdbSize(`${TMDB}/h632/example.png`, 'w300')).toBe(`${TMDB}/w300/example.png`);
    // A smaller size asks for more pixels on a sharp screen: TMDB has the original.
    expect(withTmdbSize(`${TMDB}/w92/example.jpg`, 'w342')).toBe(`${TMDB}/w342/example.jpg`);
  });

  it('can ask for every size TMDB documents', () => {
    for (const size of TMDB_SIZES) {
      expect(withTmdbSize(`${TMDB}/w500/example.jpg`, size)).toBe(`${TMDB}/${size}/example.jpg`);
    }
  });

  it('keeps the scheme, the file path, the query and the fragment as they are', () => {
    expect(withTmdbSize('http://image.tmdb.org/t/p/w500/example.jpg', 'w185')).toBe(
      'http://image.tmdb.org/t/p/w185/example.jpg',
    );
    expect(withTmdbSize(`${TMDB}/w500/Example_File-1.JPG?v=2#top`, 'w185')).toBe(
      `${TMDB}/w185/Example_File-1.JPG?v=2#top`,
    );
    expect(withTmdbSize('HTTPS://IMAGE.TMDB.ORG/t/p/W500/example.jpg', 'w185')).toBe(
      'HTTPS://IMAGE.TMDB.ORG/t/p/w185/example.jpg',
    );
  });

  it('is idempotent', () => {
    const once = withTmdbSize(`${TMDB}/w500/example.jpg`, 'w185');
    expect(withTmdbSize(once, 'w185')).toBe(once);
  });

  it('uses any other image URL as it is (US-30 AC2)', () => {
    const others = [
      'http://provider.example:8080/images/example.jpg',
      'http://provider.example:8080/t/p/w500/example.jpg',
      'https://image.tmdb.org.example/t/p/w500/example.jpg',
      'https://example.image.tmdb.org/t/p/w500/example.jpg',
      'https://image.tmdb.org:8443/t/p/w500/example.jpg',
      'https://image.tmdb.org/t/p/w500/',
      'https://image.tmdb.org/t/p/example.jpg',
      'https://image.tmdb.org/t/x/w500/example.jpg',
      'https://image.tmdb.org/t/p/w-500/example.jpg',
      'ftp://image.tmdb.org/t/p/w500/example.jpg',
      ' https://image.tmdb.org/t/p/w500/example.jpg',
      '',
    ];
    for (const url of others) expect(withTmdbSize(url, 'w185'), url).toBe(url);
  });
});

const tv: ImageScreen = { mode: 'tv', pixelRatio: 1, viewportWidth: 1920 };
const tv4k: ImageScreen = { mode: 'tv', pixelRatio: 2, viewportWidth: 1920 };
const phone: ImageScreen = { mode: 'touch', pixelRatio: 3, viewportWidth: 390 };
const phone1x: ImageScreen = { mode: 'touch', pixelRatio: 1, viewportWidth: 390 };
const tablet: ImageScreen = { mode: 'touch', pixelRatio: 2, viewportWidth: 1023 };
const laptop: ImageScreen = { mode: 'desktop', pixelRatio: 1, viewportWidth: 1366 };
const wide: ImageScreen = { mode: 'desktop', pixelRatio: 1, viewportWidth: 1920 };
const retina: ImageScreen = { mode: 'desktop', pixelRatio: 2, viewportWidth: 1280 };

describe('tmdbSizeFor: UX §3.4 (and PRD §5.1)', () => {
  const table: readonly (readonly [ImageUse, ImageScreen, TmdbSize | undefined])[] = [
    // Grid and rail posters: TV at any ratio w185; ratio ≥ 2 elsewhere w342; ratio 1 w185.
    ['poster', tv, 'w185'],
    ['poster', tv4k, 'w185'],
    ['poster', phone, 'w342'],
    ['poster', tablet, 'w342'],
    ['poster', phone1x, 'w185'],
    ['poster', laptop, 'w185'],
    ['poster', retina, 'w342'],
    // Detail poster: w342 everywhere.
    ['detail-poster', tv, 'w342'],
    ['detail-poster', phone, 'w342'],
    ['detail-poster', laptop, 'w342'],
    // Backdrop: w780 on TV, phone and tablet; desktop w1280 at ratio ≥ 2 or ≥ 1440 wide.
    ['backdrop', tv, 'w780'],
    ['backdrop', tv4k, 'w780'],
    ['backdrop', phone, 'w780'],
    ['backdrop', tablet, 'w780'],
    ['backdrop', laptop, 'w780'],
    ['backdrop', wide, 'w1280'],
    ['backdrop', retina, 'w1280'],
    // Episode stills: w300 everywhere.
    ['still', tv, 'w300'],
    ['still', phone, 'w300'],
    ['still', wide, 'w300'],
    // Channel logos: as provided.
    ['logo', tv, undefined],
    ['logo', phone, undefined],
    ['logo', retina, undefined],
  ];

  it.each(table)('%s on %o → %s', (use, screen, size) => {
    expect(tmdbSizeFor(use, screen)).toBe(size);
  });

  it('switches the desktop backdrop at exactly 1440 px wide', () => {
    expect(WIDE_BACKDROP_MIN_WIDTH).toBe(1440);
    const at = (viewportWidth: number): ImageScreen => ({ ...laptop, viewportWidth });
    expect(tmdbSizeFor('backdrop', at(1439))).toBe('w780');
    expect(tmdbSizeFor('backdrop', at(1440))).toBe('w1280');
    // A touch screen as wide stays at w780.
    expect(tmdbSizeFor('backdrop', { ...tablet, pixelRatio: 1, viewportWidth: 1440 })).toBe('w780');
  });

  it('switches posters at exactly pixel ratio 2', () => {
    expect(tmdbSizeFor('poster', { ...phone, pixelRatio: 1.99 })).toBe('w185');
    expect(tmdbSizeFor('poster', { ...phone, pixelRatio: 2 })).toBe('w342');
  });

  it('gives every use a size that TMDB documents, or none for logos', () => {
    const screens = [tv, tv4k, phone, phone1x, tablet, laptop, wide, retina];
    for (const use of IMAGE_USES.filter((u) => u !== 'logo')) {
      for (const screen of screens) expect(TMDB_SIZES).toContain(tmdbSizeFor(use, screen));
    }
    for (const screen of screens) expect(tmdbSizeFor('logo', screen)).toBeUndefined();
  });
});

describe('imageUrlFor (the image pipeline’s one call, US-30 AC1–AC2)', () => {
  it('requests a TMDB image at the size of its use on this screen', () => {
    expect(imageUrlFor(`${TMDB}/original/example.jpg`, 'poster', tv)).toBe(
      `${TMDB}/w185/example.jpg`,
    );
    expect(imageUrlFor(`${TMDB}/original/example.jpg`, 'poster', phone)).toBe(
      `${TMDB}/w342/example.jpg`,
    );
    expect(imageUrlFor(`${TMDB}/w1280/example.jpg`, 'backdrop', tv)).toBe(
      `${TMDB}/w780/example.jpg`,
    );
    expect(imageUrlFor(`${TMDB}/w500/example.jpg`, 'still', laptop)).toBe(
      `${TMDB}/w300/example.jpg`,
    );
  });

  it('leaves logos and other hosts as they are', () => {
    expect(imageUrlFor(`${TMDB}/w500/example.png`, 'logo', tv)).toBe(`${TMDB}/w500/example.png`);
    const other = 'http://provider.example:8080/images/example.jpg';
    for (const use of IMAGE_USES) expect(imageUrlFor(other, use, phone)).toBe(other);
  });
});
