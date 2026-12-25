// Which picture stands in the arch window (UI-13b design; 05 §2.14; DESIGN.md §4). It follows the
// wall: the picture is asked for once the focus has rested 300 ms, and the last one stays until the
// next is decoded, but no longer than 1 s after the words have stopped naming it, in a long hold too:
// then the ornament takes its place, so the window never keeps a film that the words don't name. A
// title may have two pictures: a film's poster stands until its backdrop is decoded, and for good when
// that one fails (05 §4.8). At most two pictures at once, one request at a time.
//
// No second request: the `<img>` that loads is the one that is shown. The view draws `under`, `on`
// and `coming` keyed by `pictureKey`, so a picture keeps its element from `coming` to `on`; it hands
// a coming picture's `<img>` to the image queue (`ImagePipeline.load`), waits for that element's own
// `load`, then for its `decode()`, which reads what the element already holds, and says `arrived`. An
// element loads once: a picture that is still in the page is never asked for again, it stands. A
// picture that leaves the store unmounts, which cancels its request or frees its memory. Framework-free.
import { writable, type Clock, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { WallSays, WindowPicture } from './types.ts';

/** The focus rests this long before its picture is asked for (05 §2.14). */
export const WINDOW_REST_MS = 300;
/** The words stopped naming a picture this long ago: it leaves for the stand-in of what they name. */
export const WINDOW_PATIENCE_MS = 1000;
/** `motion-base` on TV: the new picture fades in over the old one. */
export const WINDOW_FADE_MS = 150;

export interface WindowPictures {
  /** The one that leaves, under the one that fades in; never while another is coming. */
  readonly under: WindowPicture | null;
  readonly on: WindowPicture | null;
  /** Loading, in the page and invisible. */
  readonly coming: WindowPicture | null;
}

export interface WindowModel {
  readonly pictures: ReadableStore<WindowPictures>;
  /** The coming picture is decoded; an older one's word is ignored. */
  arrived(key: string): void;
  /** It won't come: an error, or its URL failed earlier this session (`ImagePipeline.failed`). */
  failed(key: string): void;
  dispose(): void;
}

export interface WindowModelOptions {
  readonly wall: ReadableStore<WallSays | null>;
  readonly clock: Pick<Clock, 'after'>;
  /** A key is repeating now (`data-key-repeat` on the root): nothing is asked for meanwhile. */
  readonly repeating?: () => boolean;
}

/** What makes two pictures the same one: the element is kept, only what is around it changes. */
export function pictureKey(picture: WindowPicture): string {
  switch (picture.kind) {
    case 'backdrop':
    case 'poster':
      return `${picture.kind} ${picture.url}`;
    case 'plate':
      return `plate ${picture.url ?? ''} ${picture.name}`;
    case 'ornament':
      return `ornament ${picture.seed}`;
    case 'icon':
      return `icon ${picture.icon}`;
    default:
      return picture.kind;
  }
}

/** The URL to load, for a picture that has one. */
export function pictureUrl(picture: WindowPicture): string | undefined {
  return 'url' in picture ? picture.url : undefined;
}

/**
 * What stands there when it doesn't come (05 §2.11): the initials on the plate, or the ornament. What
 * needs no request stands in for itself.
 */
function standIn(picture: WindowPicture): WindowPicture {
  if (picture.kind === 'plate') return { kind: 'plate', name: picture.name };
  return 'seed' in picture ? { kind: 'ornament', seed: picture.seed } : picture;
}

/** Two pictures of one title: a film's poster and its backdrop, or the ornament of either. */
const isSameTitle = (a: WindowPicture, b: WindowPicture): boolean =>
  'seed' in a && 'seed' in b && a.seed === b.seed;

/** A provider's empty URL is no picture, as for `Artwork`: its stand-in, from the start. */
const saidBy = (picture: WindowPicture | undefined): WindowPicture | null => {
  if (picture === undefined) return null;
  return 'url' in picture && picture.url === '' ? standIn(picture) : picture;
};

const EMPTY: WindowPictures = { under: null, on: null, coming: null };

export function createWindowModel(options: WindowModelOptions): WindowModel {
  const { clock, wall } = options;
  const pictures = writable<WindowPictures>(EMPTY);
  /** The picture said last, and its key; null after a screen left or while the wall has no window. */
  let latest: WindowPicture | null = null;
  let wanted: string | null = null;
  let rest: Unsubscribe | undefined;
  let patience: Unsubscribe | undefined;
  let fade: Unsubscribe | undefined;

  const isKey = (picture: WindowPicture | null, key: string): picture is WindowPicture =>
    picture !== null && pictureKey(picture) === key;

  /** What stands is of the title the words name, or its stand-in; nothing, when they name none. */
  const named = (): boolean => {
    const { on } = pictures.get();
    if (on === null || latest === null) return on === latest;
    if (isSameTitle(on, latest)) return true;
    const key = pictureKey(on);
    return key === pictureKey(latest) || key === pictureKey(standIn(latest));
  };

  /** From the moment the words stop naming what stands: one second, however often they change. */
  const watch = (): void => {
    if (named()) {
      patience?.();
      patience = undefined;
      return;
    }
    patience ??= clock.after(WINDOW_PATIENCE_MS, () => {
      patience = undefined;
      const { coming } = pictures.get();
      if (latest === null) empty();
      else if (coming === null) stand(standIn(latest));
      // It may still come: it stays in the queue, and replaces its stand-in when it does.
      else pictures.set({ under: null, on: standIn(latest), coming });
    });
  };

  const empty = (): void => {
    fade?.();
    pictures.set(EMPTY);
    watch();
  };

  /** `next` stands at once, the one before it fading out under it. */
  const stand = (next: WindowPicture): void => {
    fade?.();
    const under = pictures.get().on;
    pictures.set({ under, on: next, coming: null });
    watch();
    if (under === null) return;
    fade = clock.after(WINDOW_FADE_MS, () => {
      pictures.update((now) => ({ ...now, under: null }));
    });
  };

  const ask = (picture: WindowPicture): void => {
    // A long hold has already put it there: what needs no request stands in for itself.
    if (isKey(pictures.get().on, pictureKey(picture))) return;
    if (pictureUrl(picture) === undefined) {
      stand(picture);
      return;
    }
    fade?.();
    pictures.set({ under: null, on: pictures.get().on, coming: picture });
  };

  /** Asks for the latest picture once nothing has moved for 300 ms, and no key repeats. */
  const askRested = (): void => {
    rest?.();
    rest = clock.after(WINDOW_REST_MS, () => {
      if (options.repeating?.() === true) askRested();
      else if (latest === null) empty();
      else ask(latest);
    });
  };

  const hear = (picture: WindowPicture | null): void => {
    if (picture === null) {
      if (latest === null) return;
      // The next screen may show the same picture, so this one stays for the time of a rest.
      latest = null;
      wanted = null;
      watch();
      askRested();
      return;
    }
    const key = pictureKey(picture);
    const now = pictures.get();
    // Nothing said before it: a screen has just opened, nobody is walking along a row.
    const fresh = wanted === null;
    const known = key === wanted;
    latest = picture;
    wanted = key;
    if (isKey(now.on, key)) {
      rest?.();
      pictures.set({ ...now, on: picture, coming: null });
    } else if (isKey(now.coming, key)) {
      rest?.();
      pictures.set({ ...now, coming: picture });
    } else if (isKey(now.under, key)) {
      // Wanted again while it leaves (Back within the fade): it is decoded, and its element, kept,
      // would never say `load` a second time.
      rest?.();
      stand(picture);
    } else if (!known) {
      // The focus moved on: the request under way isn't wanted any more (one at a time).
      if (now.coming !== null) pictures.set({ ...now, coming: null });
      if (fresh && options.repeating?.() !== true) {
        rest?.();
        ask(picture);
      } else askRested();
    }
    watch();
  };

  const listen = (): void => hear(saidBy(wall.get()?.window));
  listen();
  const stop = wall.subscribe(listen);

  return {
    pictures,
    arrived(key) {
      const { coming } = pictures.get();
      if (isKey(coming, key)) stand(coming);
    },
    failed(key) {
      const { coming, on } = pictures.get();
      if (!isKey(coming, key)) return;
      const instead = standIn(coming);
      // The film's poster is there, or the ornament already: it stays.
      const stays = on !== null && (isSameTitle(on, coming) || isKey(on, pictureKey(instead)));
      if (stays) pictures.update((now) => ({ ...now, coming: null }));
      else stand(instead);
    },
    dispose() {
      stop();
      for (const cancel of [rest, patience, fade]) cancel?.();
    },
  };
}
