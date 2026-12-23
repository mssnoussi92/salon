// Artwork, chips and badges, cards and tiles (UI-02b, UI-13a; 05 §2.3, §2.11, §4.18, §7.3, §8.1 rows
// PosterCard, ContinueCard, ChannelTile, SectionTile).
import type { LanguageChip } from '@salon/core/domain';
import type { VNode } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFocusItem } from '../shell/focus/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../styles/index.ts';
import artworkStyles from './artwork.module.css';
import { Artwork } from './artwork.tsx';
import badgeStyles from './badges.module.css';
import {
  LanguageChips,
  PlayabilityBadge,
  shownChips,
  StatusBadge,
  TagChip,
  WatchedBadge,
} from './badges.tsx';
import styles from './cards.module.css';
import {
  ChannelTile,
  ChannelTileSkeleton,
  ContinueCard,
  PosterCard,
  PosterCardSkeleton,
  SectionTile,
} from './cards.tsx';
import type { ControlBinding } from './control.ts';
import ornamentStyles from './ornament.module.css';
import pictureStyles from './picture.module.css';
import plateStyles from './plate.module.css';
import { byClass, cls, kit, spokenText, sync, type Kit, unmountKits } from './test-support.tsx';
import threadStyles from './thread.module.css';

let k: Kit;
afterEach(unmountKits);

/** A tile outside a virtual list binds its control with `useFocusItem`. */
function Bound(props: { id: string; tile: (control: ControlBinding) => VNode }) {
  return props.tile({ ref: useFocusItem(props.id) });
}

/** Where a thread says it is, from 0 to 1. */
const threadAt = (root: ParentNode): string | undefined =>
  root
    .querySelector<HTMLElement>(`.${cls(threadStyles, 'thread')}`)
    ?.style.getPropertyValue('--at');

describe('Artwork (05 §2.11)', () => {
  const ornament = (root: ParentNode) => root.querySelector(`.${cls(ornamentStyles, 'ornament')}`);

  it('without an image: the ornament alone, without words', () => {
    k = kit();
    k.show(<Artwork name="Zorvane" shape="poster" width={185} height={278} />);
    expect(k.host.querySelector('img')).toBeNull();
    expect(ornament(k.host)).not.toBeNull();
    expect(k.host.textContent).toBe('');
  });

  it('with an image: decorative, sized, on the flat slot, no ornament; loaded, it fades in', () => {
    k = kit();
    k.show(<Artwork name="Zorvane" src="/art/1.jpg" shape="poster" width={185} height={278} />);
    const img = k.host.querySelector('img') as HTMLImageElement;
    expect(img.getAttribute('alt')).toBe('');
    expect(img.getAttribute('width')).toBe('185');
    expect(img.getAttribute('height')).toBe('278');
    expect(img.getAttribute('decoding')).toBe('async');
    expect(img.classList.contains(cls(pictureStyles, 'image'))).toBe(true);
    expect(ornament(k.host)).toBeNull();
    sync(() => img.dispatchEvent(new Event('load')));
    expect(img.hasAttribute('data-loaded')).toBe(true);
  });

  it('error: a failed image gives its place to the ornament; a new image starts afresh', () => {
    k = kit();
    const view = (src: string) => (
      <Artwork name="Zorvane" src={src} shape="wide" width={300} height={169} />
    );
    k.show(view('/art/broken.jpg'));
    const failed = k.host.querySelector('img') as HTMLImageElement;
    sync(() => failed.dispatchEvent(new Event('error')));
    expect(k.host.querySelector('img')).toBeNull();
    expect(ornament(k.host)).not.toBeNull();
    k.show(view('/art/2.jpg'));
    const next = k.host.querySelector('img') as HTMLImageElement;
    expect(next).not.toBe(failed);
    expect(next.hidden).toBe(false);
    expect(ornament(k.host)).toBeNull();
  });

  it('a logo lies on its plate', () => {
    k = kit();
    k.show(<Artwork name="Kelvo" src="/logo.png" shape="logo" width={120} height={86} class="x" />);
    const plate = byClass(k.host, plateStyles, 'plate');
    expect(plate?.classList.contains('x')).toBe(true);
    expect(plate?.querySelector('img')?.classList.contains(cls(plateStyles, 'logo'))).toBe(true);
  });
});

describe('chips and badges (05 §2.3, §4.18)', () => {
  const chips = (list: readonly LanguageChip[], max?: number) => {
    k.show(<LanguageChips chips={list} {...(max === undefined ? {} : { max })} />);
    const row = byClass(k.host, badgeStyles, 'chipRow');
    return {
      shown: Array.from(row?.children ?? []).map((chip) => chip.textContent),
      hidden: row?.getAttribute('aria-hidden'),
      spoken: spokenText(k.host),
    };
  };

  it('short words, every language alike, and their spoken names for screen readers', () => {
    k = kit();
    expect(chips(['FR', 'SUB'])).toEqual({
      shown: ['FR', 'Sub'],
      hidden: 'true',
      spoken: 'French, Subtitled',
    });
  });

  it('two at most on a card: the second becomes the count of the rest', () => {
    k = kit();
    expect(chips(['FR', 'AR', 'EN'], 2).shown).toEqual(['FR', '+2']);
    expect(chips(['FR', 'AR', 'EN'], 2).spoken).toBe('French, Arabic, English');
    expect(chips(['FR', 'AR'], 2).shown).toEqual(['FR', 'AR']);
    expect(chips(['FR', 'AR', 'EN', 'SUB']).shown).toEqual(['FR', 'AR', 'EN', 'Sub']);
  });

  it('Dub AR replaces AR when both are present', () => {
    k = kit();
    expect(chips(['AR', 'DUB_AR']).shown).toEqual(['Dub AR']);
    expect(chips(['AR', 'DUB_AR']).spoken).toBe('Dubbed in Arabic');
    const given = ['FR', 'SUB'] as const;
    expect(shownChips(given)).toBe(given);
    expect(shownChips(['FR', 'AR', 'DUB_AR'])).toEqual(['FR', 'DUB_AR']);
  });

  it('drawn without their spoken names where a card says them itself', () => {
    k = kit();
    k.show(<LanguageChips chips={['FR', 'SUB']} spoken={false} />);
    expect(byClass(k.host, badgeStyles, 'chipRow')?.textContent).toBe('FRSub');
    expect(spokenText(k.host)).toBe('');
  });

  it('no chips: nothing at all', () => {
    k = kit();
    k.show(<LanguageChips chips={[]} />);
    expect(k.host.innerHTML).toBe('<div data-focus-id="k/page"></div>');
  });

  it('in French', () => {
    k = kit('fr');
    expect(chips(['FR', 'SUB', 'DUB_AR'])).toEqual({
      shown: ['FR', 'VOST', 'Doublé AR'],
      hidden: 'true',
      spoken: 'Français, Sous-titré, Doublé en arabe',
    });
  });

  it.each(['neutral', 'success', 'warning', 'danger'] as const)(
    'a %s status: a shape and words, never colour alone',
    (kind) => {
      k = kit();
      k.show(<StatusBadge kind={kind} icon="clock" text="3 d 4 h" />);
      const badge = byClass(k.host, badgeStyles, 'status');
      expect(badge?.classList.contains(cls(badgeStyles, kind))).toBe(true);
      expect(badge?.querySelector('svg')).not.toBeNull();
      expect(badge?.textContent).toBe('3 d 4 h');
    },
  );

  it('playability, tags and watched', () => {
    k = kit();
    k.show(
      <>
        <PlayabilityBadge text="Plays in VLC" icon="external-app" />
        <TagChip text="4K" />
        <WatchedBadge />
      </>,
    );
    expect(byClass(k.host, badgeStyles, 'playability')?.textContent).toBe('Plays in VLC');
    expect(byClass(k.host, badgeStyles, 'warn')).toBeNull();
    expect(byClass(k.host, badgeStyles, 'tag')?.textContent).toBe('4K');
    const tick = byClass(k.host, badgeStyles, 'watched')?.querySelector('svg');
    expect(tick?.getAttribute('role')).toBe('img');
    expect(tick?.getAttribute('aria-label')).toBe('Watched');
  });

  it('playability with its format (US-28): "MKV · …", the dot not spoken; a warning tints the icon', () => {
    k = kit();
    k.show(<PlayabilityBadge label="MKV" text="May not play on this device" icon="warning" warn />);
    const badge = byClass(k.host, badgeStyles, 'playability');
    expect(badge?.textContent).toBe('MKV · May not play on this device');
    expect(badge?.classList.contains(cls(badgeStyles, 'warn'))).toBe(true);
    expect(badge?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(spokenText(k.host)).toBe('MKV May not play on this device');
  });

  it('playability, brief (a small slot): the icon and the format show, the words are spoken', () => {
    k = kit();
    k.show(<PlayabilityBadge label="AVI" text="Doesn’t play on this device" icon="alert" brief />);
    const hidden = byClass(k.host, badgeStyles, 'playability')?.querySelector(
      `.${UTILITY_CLASSES.visuallyHidden}`,
    );
    expect(hidden?.textContent).toBe('Doesn’t play on this device');
    expect(spokenText(k.host)).toBe('AVI Doesn’t play on this device');
    // Without a format to show, brief keeps the words.
    k.show(<PlayabilityBadge text="Likely no sound" icon="warning" brief />);
    expect(
      byClass(k.host, badgeStyles, 'playability')?.querySelector(
        `.${UTILITY_CLASSES.visuallyHidden}`,
      ),
    ).toBeNull();
  });

  it('watched with its word (US-31, 05 §4.9 "✓ Watched"): the tick a shape, the word said once', () => {
    k = kit('fr');
    k.show(<WatchedBadge word class="extra" />);
    const mark = byClass(k.host, badgeStyles, 'watchedMark');
    expect(mark?.classList.contains('extra')).toBe(true);
    expect(byClass(mark ?? k.host, badgeStyles, 'watched')?.querySelector('svg')).not.toBeNull();
    expect(mark?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(byClass(mark ?? k.host, badgeStyles, 'watchedWord')?.textContent).toBe('Vu');
    expect(spokenText(k.host)).toBe('Vu');
  });
});

describe('PosterCard and ContinueCard', () => {
  it('default: one control named from its words in reading order; the art is drawn above them', () => {
    k = kit();
    k.show(
      <Bound
        id="card"
        tile={(control) => (
          <PosterCard
            control={control}
            title="La Série Exemple"
            year="2019"
            art="/art/1.jpg"
            chips={['FR', 'SUB', 'EN']}
            badge="MKV"
            watched
          />
        )}
      />,
    );
    const card = k.item('card');
    expect(card.tagName).toBe('BUTTON');
    for (const name of [
      FOCUS_RING_CLASSES.ring,
      FOCUS_RING_CLASSES.scale,
      INTERACTION_CLASSES.tile,
    ]) {
      expect(card.classList.contains(name)).toBe(true);
    }
    expect(card.firstElementChild?.classList.contains(cls(styles, 'words'))).toBe(true);
    expect(byClass(card, styles, 'title')?.getAttribute('dir')).toBe('auto');
    expect(spokenText(card)).toBe('La Série Exemple 2019 French, Subtitled, English MKV Watched');
    expect(byClass(card, badgeStyles, 'chipRow')?.textContent).toBe('FR+2');
  });

  it('focused: the ring and the scale come from the engine; OK selects', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(
      <Bound
        id="card"
        tile={(control) => <PosterCard control={control} title="Zorvane" onSelect={onSelect} />}
      />,
    );
    k.focus('card');
    expect(k.item('card').classList.contains('is-focused')).toBe(true);
    k.press('ok');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('error: no poster or a failed one: the ornament, with the title and the year on its plate', () => {
    k = kit();
    const view = (art?: string) => (
      <Bound
        id="card"
        tile={(control) => (
          <PosterCard
            control={control}
            title="Zorvane"
            year="2019"
            {...(art === undefined ? {} : { art })}
          />
        )}
      />
    );
    k.show(view());
    const plate = () => byClass(k.item('card'), ornamentStyles, 'plate');
    expect(plate()?.textContent).toBe('Zorvane 2019');
    expect(plate()?.querySelector('bdi')?.getAttribute('dir')).toBe('auto');
    expect(k.item('card').querySelector('img')).toBeNull();
    // The words under the picture are the card's name still, and are not drawn twice.
    const words = byClass(k.item('card'), styles, 'words');
    expect(words?.firstElementChild?.classList.contains(UTILITY_CLASSES.visuallyHidden)).toBe(true);
    expect(spokenText(k.item('card'))).toBe('Zorvane 2019');
    k.show(view('/art/broken.jpg'));
    expect(plate()).toBeNull();
    const failed = k.item('card').querySelector('img') as HTMLImageElement;
    sync(() => failed.dispatchEvent(new Event('error')));
    expect(plate()?.textContent).toBe('Zorvane 2019');
    expect(words?.firstElementChild?.classList.contains(UTILITY_CLASSES.visuallyHidden)).toBe(true);
  });

  it('a held key races past: the title’s line under a flat slot, with or without a poster, and nothing asked for (US-14b)', () => {
    k = kit();
    const view = (passing: boolean, art?: string) => (
      <Bound
        id="card"
        tile={(control) => (
          <PosterCard
            control={control}
            title="Zorvane"
            year="2019"
            {...(art === undefined ? {} : { art })}
            passing={passing}
          />
        )}
      />
    );
    for (const art of [undefined, '/art/1.jpg']) {
      k.show(view(true, art));
      const card = k.item('card');
      expect(byClass(card, styles, 'titleLine')?.textContent).toBe('Zorvane2019');
      expect(card.querySelector('img')).toBeNull();
      expect(byClass(card, ornamentStyles, 'ornament')).toBeNull();
      // The slot keeps its place, so the frame around it does too.
      expect(byClass(card, artworkStyles, 'poster')).not.toBeNull();
      k.show(view(false, art));
      expect(k.item('card')).toBe(card);
      expect(card.querySelector('img') === null).toBe(art === undefined);
    }
  });

  it('a neighbour draws the same: `next` takes the arrangement after its own', () => {
    k = kit();
    const way = (next: boolean) => {
      k.show(
        <Bound
          id="card"
          tile={(control) => <PosterCard control={control} title="Zorvane" next={next} />}
        />,
      );
      return byClass(k.item('card'), ornamentStyles, 'ornament')?.className;
    };
    expect(way(true)).not.toBe(way(false));
  });

  it('continue watching: the progress and the sub-label', () => {
    k = kit();
    k.show(
      <Bound
        id="card"
        tile={(control) => (
          <ContinueCard control={control} title="Zorvane" progress={0.4} subLabel="32 min left" />
        )}
      />,
    );
    expect(byClass(k.item('card'), styles, 'subLabel')?.textContent).toBe('32 min left');
    expect(threadAt(k.item('card'))).toBe('0.4');
    // The sub-label says it: no second word for screen readers.
    expect(spokenText(k.item('card'))).toBe('Zorvane 32 min left');
  });

  it('says its chips after the title and year, before the sub-label (05 §4.18)', () => {
    k = kit();
    k.show(
      <Bound
        id="card"
        tile={(control) => (
          <ContinueCard
            control={control}
            title="Zorvane"
            year="2019"
            chips={['FR', 'SUB']}
            progress={0.4}
            subLabel="32 min left"
          />
        )}
      />,
    );
    expect(spokenText(k.item('card'))).toBe('Zorvane 2019 French, Subtitled 32 min left');
    const row = byClass(k.item('card'), badgeStyles, 'chipRow');
    expect(row?.textContent).toBe('FRSub');
    // A phone's narrow corner puts the second chip under the first, never past the edge.
    expect(row?.classList.contains(cls(badgeStyles, 'chipRowWrap'))).toBe(true);
  });

  it('chips elsewhere stay on one line', () => {
    k = kit();
    k.show(<LanguageChips chips={['FR', 'SUB']} />);
    const row = byClass(k.host, badgeStyles, 'chipRow');
    expect(row?.classList.contains(cls(badgeStyles, 'chipRowWrap'))).toBe(false);
  });

  it('in progress in a grid (US-31): the thread at the picture’s foot, "In progress" for screen readers', () => {
    k = kit();
    k.show(
      <Bound
        id="card"
        tile={(control) => (
          <PosterCard control={control} title="Zorvane" year="2021" progress={0.31} />
        )}
      />,
    );
    const card = k.item('card');
    expect(spokenText(card)).toBe('Zorvane 2021 In progress');
    expect(threadAt(card)).toBe('0.31');
    // On the ornament, just above the title's plate; on a poster, on the veil at its foot.
    expect(threadAt(byClass(card, ornamentStyles, 'foot') ?? k.host)).toBe('0.31');
    expect(byClass(card, badgeStyles, 'watched')).toBeNull();
  });

  it('watched without chips (US-31): the tick still in the top-end box (05 §4.18)', () => {
    k = kit();
    k.show(
      <Bound
        id="card"
        tile={(control) => <PosterCard control={control} title="Zorvane" watched />}
      />,
    );
    const end = byClass(k.item('card'), styles, 'overlayEnd');
    expect(byClass(end ?? k.host, badgeStyles, 'watched')).not.toBeNull();
    expect(spokenText(k.item('card'))).toBe('Zorvane Watched');
  });

  it('loading: the skeletons are not focusable and hidden from screen readers', () => {
    k = kit();
    k.show(
      <>
        <PosterCardSkeleton />
        <ChannelTileSkeleton />
      </>,
    );
    const skeletons = k.host.querySelectorAll(`.${cls(styles, 'skeleton')}`);
    expect(skeletons).toHaveLength(2);
    for (const skeleton of Array.from(skeletons)) {
      expect(skeleton.getAttribute('aria-hidden')).toBe('true');
    }
    expect(k.host.querySelector('[data-focus-id="k/page"] [data-focus-id]')).toBeNull();
    expect(k.host.querySelector('button, [tabindex]')).toBeNull();
  });
});

describe('ChannelTile and SectionTile', () => {
  it('a channel tile: its name and the logo on its plate, no chips', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(
      <Bound
        id="tile"
        tile={(control) => (
          <ChannelTile control={control} name="Kelvo" logo="/logo.png" onSelect={onSelect} />
        )}
      />,
    );
    const tile = k.item('tile');
    expect(spokenText(tile)).toBe('Kelvo');
    expect(byClass(tile, plateStyles, 'plate')?.querySelector('img')).not.toBeNull();
    expect(byClass(tile, badgeStyles, 'chips')).toBeNull();
    k.focus('tile');
    k.press('ok');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('a section tile: the feature icon and its label, the linen fill when focused', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(<SectionTile id="movies" icon="film" label="Movies" onSelect={onSelect} />);
    const tile = k.item('movies');
    expect(tile.textContent).toBe('Movies');
    expect(tile.classList.contains(FOCUS_RING_CLASSES.fill)).toBe(true);
    expect(tile.classList.contains(INTERACTION_CLASSES.control)).toBe(true);
    k.focus('movies');
    k.press('ok');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
