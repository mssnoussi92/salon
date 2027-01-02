// The channel list over the picture of a channel whose own list is still looked for (US-16; ./list-behind.ts).
// Until it is found, the list is as of a channel opened without one; then another takes its place, made
// from the list found, behind the same stores, so that no view knows. Not while the person looks at a
// category in it: once they close it.
import { writable, type PlayContext, type ReadableStore } from '@salon/core/ports';
import type { ChannelGuide } from './guide-model.ts';

export interface LateGuide extends ChannelGuide {
  /** The channel handed over, in the list found for it. */
  take(item: PlayContext): void;
}

export function createLateGuide(
  make: (item: PlayContext) => ChannelGuide,
  item: PlayContext,
): LateGuide {
  const inner = writable(make(item));
  let isDocked = false;
  let beside: Parameters<ChannelGuide['besides']>[0] = [];
  /** Found while the person looked at a category. */
  let later: PlayContext | null = null;

  /** One of its stores, whichever guide is there. */
  const of = <T>(pick: (guide: ChannelGuide) => ReadableStore<T>): ReadableStore<T> => ({
    get: () => pick(inner.get()).get(),
    subscribe(listener) {
      let value = pick(inner.get()).get();
      const tell = (): void => {
        const next = pick(inner.get()).get();
        if (Object.is(next, value)) return;
        value = next;
        listener(next);
      };
      let stop = pick(inner.get()).subscribe(tell);
      const stopInner = inner.subscribe((guide) => {
        stop();
        stop = pick(guide).subscribe(tell);
        tell();
      });
      return () => {
        stop();
        stopInner();
      };
    },
  });
  const sheetStores = {
    programmes: of((guide) => guide.sheet.programmes),
    now: of((guide) => guide.sheet.now),
    starred: of((guide) => guide.sheet.starred),
  };

  const isBrowsed = (): boolean => {
    const guide = inner.get();
    return guide.panel.get() !== 'closed' || guide.channels.get().s !== 'none';
  };
  function take(next: PlayContext): void {
    if (isBrowsed()) {
      later = next;
      return;
    }
    later = null;
    const before = inner.get();
    const guide = make(next);
    guide.besides(beside);
    guide.dock(isDocked);
    inner.set(guide);
    before.dispose();
  }
  const closed = (): void => {
    if (later !== null) take(later);
  };

  return {
    take,
    panel: of((guide) => guide.panel),
    channels: of((guide) => guide.channels),
    rail: of((guide) => guide.rail),
    category: of((guide) => guide.category),
    playing: of((guide) => guide.playing),
    starred: of((guide) => guide.starred),
    programmes: of((guide) => guide.programmes),
    now: of((guide) => guide.now),
    answered: of((guide) => guide.answered),
    onAir: of((guide) => guide.onAir),
    stars: inner.get().stars,
    get across() {
      return inner.get().across;
    },
    get sheet() {
      return { ...inner.get().sheet, ...sheetStores };
    },
    keyOf: (entry) => inner.get().keyOf(entry),
    visible: (range) => inner.get().visible(range),
    open: () => inner.get().open(),
    openCategories: () => inner.get().openCategories(),
    closeCategories() {
      inner.get().closeCategories();
      closed();
    },
    back() {
      inner.get().back();
      closed();
    },
    close() {
      inner.get().close();
      closed();
    },
    select: (categoryId) => inner.get().select(categoryId),
    choose(entry) {
      // It plays in the list it was chosen in: the one found is no longer its own.
      later = null;
      inner.get().choose(entry);
    },
    toggleFavourite: (entry) => inner.get().toggleFavourite(entry),
    toggleOnAir: () => inner.get().toggleOnAir(),
    besides(keys) {
      beside = keys;
      inner.get().besides(keys);
    },
    asks: (entry) => inner.get().asks(entry),
    dock(on) {
      isDocked = on;
      inner.get().dock(on);
    },
    retry: () => inner.get().retry(),
    cancel: () => inner.get().cancel(),
    input: () => inner.get().input(),
    dispose: () => inner.get().dispose(),
  };
}
