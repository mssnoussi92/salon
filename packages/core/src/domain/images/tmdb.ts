// TMDB image sizes (CORE-09a; PRD PERF-04, MOV-06: US-30 AC1–AC2, §5.1 Images; UX §2.11, §3.4; 03
// §3.3). Provider data often points posters and backdrops at TMDB (`image.tmdb.org/t/p/<size>/…`),
// at whatever size the panel chose. The image pipeline (US-30) asks for the size each use needs on
// this screen instead: smaller downloads and bounded image memory on the TV (US-56 AC2). Any other
// image URL is used as it is. Pure: it rewrites the size segment and nothing else of the URL.

/** The widths TMDB's image server documents, and `original`. */
export const TMDB_SIZES = [
  'w92',
  'w154',
  'w185',
  'w300',
  'w342',
  'w500',
  'w780',
  'w1280',
  'original',
] as const;
export type TmdbSize = (typeof TMDB_SIZES)[number];

/**
 * A TMDB image URL: the scheme and host, `/t/p/`, the size segment (`w400`, `original`,
 * `w600_and_h900_bestv2`, …), then the file path, query and fragment, which are kept as they are.
 */
const TMDB_IMAGE = /^(https?:\/\/image\.tmdb\.org\/t\/p\/)[a-z0-9_]+(\/[^/?#].*)$/i;

/**
 * The same image at `size` when `url` is a TMDB image URL; any other URL unchanged (US-30 AC2).
 *
 *   withTmdbSize('https://image.tmdb.org/t/p/w600_and_h900_bestv2/x.jpg', 'w185')
 *     // 'https://image.tmdb.org/t/p/w185/x.jpg'
 *   withTmdbSize('http://provider.example:8080/images/x.jpg', 'w185')  // unchanged
 */
export function withTmdbSize(url: string, size: TmdbSize): string {
  const match = TMDB_IMAGE.exec(url);
  if (match === null) return url;
  const [, base = '', file = ''] = match;
  return base + size + file;
}

/**
 * What an image is for (UX §3.3, §3.4): `poster` on grids and Home rails, `detail-poster` on a
 * detail page, `backdrop` behind a detail page, `still` on an episode row, `logo` for a channel.
 */
export const IMAGE_USES = ['poster', 'detail-poster', 'backdrop', 'still', 'logo'] as const;
export type ImageUse = (typeof IMAGE_USES)[number];

/** The screen an image is for. */
export interface ImageScreen {
  /** The UI mode (US-15; `UiMode` in core/ports has the same values). */
  readonly mode: 'tv' | 'touch' | 'desktop';
  /** `window.devicePixelRatio`. TV mode keeps the 1080p sizes at any ratio (UX §3.2). */
  readonly pixelRatio: number;
  /** The window's width in CSS px. */
  readonly viewportWidth: number;
}

/** From this window width (CSS px), a desktop backdrop is fetched at `w1280` (PRD §5.1). */
export const WIDE_BACKDROP_MIN_WIDTH = 1440;

/**
 * The TMDB size for an image use on this screen, UX §3.4's table; `undefined` for a channel logo,
 * which is used as provided (and shown at 120 px at most).
 *
 * | Use | TV | phone, tablet | desktop |
 * |---|---|---|---|
 * | poster | `w185` | `w342` at ratio ≥ 2, else `w185` | `w342` at ratio ≥ 2, else `w185` |
 * | detail-poster | `w342` | `w342` | `w342` |
 * | backdrop | `w780` | `w780` | `w1280` at ratio ≥ 2 or ≥ 1440 wide, else `w780` |
 * | still | `w300` | `w300` | `w300` |
 */
export function tmdbSizeFor(use: ImageUse, screen: ImageScreen): TmdbSize | undefined {
  const sharp = screen.mode !== 'tv' && screen.pixelRatio >= 2;
  switch (use) {
    case 'poster':
      return sharp ? 'w342' : 'w185';
    case 'detail-poster':
      return 'w342';
    case 'backdrop':
      return screen.mode === 'desktop' && (sharp || screen.viewportWidth >= WIDE_BACKDROP_MIN_WIDTH)
        ? 'w1280'
        : 'w780';
    case 'still':
      return 'w300';
    case 'logo':
      return undefined;
  }
}

/**
 * The URL to request for an image use on this screen: a TMDB image at `tmdbSizeFor`'s size, any
 * other URL (and every logo) as it is. The image pipeline's one call (US-30 AC1, AC2).
 */
export function imageUrlFor(url: string, use: ImageUse, screen: ImageScreen): string {
  const size = tmdbSizeFor(use, screen);
  return size === undefined ? url : withTmdbSize(url, size);
}
