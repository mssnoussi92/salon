// List rows (UI-02b; 05 §3.3, §4.4, §4.6, §4.12, §4.12.2, §4.17, §7.3, §8.1 rows ChannelRow to
// OrderRow), with the real focus engine.
import type { VNode } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFocusItem } from '../shell/focus/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../styles/index.ts';
import badgeStyles from './badges.module.css';
import choiceStyles from './choice.module.css';
import type { ControlBinding } from './control.ts';
import plateStyles from './plate.module.css';
import styles from './rows.module.css';
import {
  AccountRow,
  CategoryRow,
  ChannelRow,
  CheckRow,
  EpisodeRow,
  type EpisodeRowProps,
  OrderRow,
  RowSkeleton,
  SettingsRow,
} from './rows.tsx';
import { byClass, cls, kit, spokenText, sync, type Kit, unmountKits } from './test-support.tsx';
import threadStyles from './thread.module.css';

let k: Kit;
afterEach(unmountKits);

function Bound(props: { id: string; tile: (control: ControlBinding) => VNode }) {
  return props.tile({ ref: useFocusItem(props.id) });
}

function BoundPair(props: {
  id: string;
  tile: (control: ControlBinding, second: ControlBinding) => VNode;
}) {
  return props.tile({ ref: useFocusItem(props.id) }, { ref: useFocusItem(`${props.id}.star`) });
}

describe('ChannelRow', () => {
  const view = (favourite: boolean, playing: boolean, onToggle = vi.fn(), onSelect = vi.fn()) => (
    <BoundPair
      id="ch"
      tile={(control, star) => (
        <ChannelRow
          control={control}
          star={star}
          number="101"
          name="Kelvo"
          logo="/logo.png"
          programme="Le journal"
          favourite={favourite}
          playing={playing}
          onSelect={onSelect}
          onToggleFavourite={onToggle}
        />
      )}
    />
  );

  it('default: number, logo, name and programme; the row is one control, the star another', () => {
    k = kit();
    k.show(view(false, false));
    const row = k.item('ch');
    for (const name of [
      FOCUS_RING_CLASSES.ring,
      FOCUS_RING_CLASSES.fill,
      INTERACTION_CLASSES.control,
    ]) {
      expect(row.classList.contains(name)).toBe(true);
    }
    expect(spokenText(row)).toBe('101 Kelvo Le journal');
    expect(byClass(row, plateStyles, 'plate')).not.toBeNull();
    const star = k.item('ch.star');
    expect(star.getAttribute('aria-label')).toBe('Favourite');
    expect(star.getAttribute('aria-pressed')).toBe('false');
    expect(byClass(k.host, badgeStyles, 'chips')).toBeNull();
  });

  it('two accounts have it: "2 sources" on the second line for the eye, the others at the name’s end (US-67)', () => {
    k = kit();
    const shared = (programme?: string) => (
      <BoundPair
        id="ch"
        tile={(control) => (
          <ChannelRow
            control={control}
            name="Kelvo"
            {...(programme === undefined ? {} : { programme })}
            sources={{ count: '2 sources', also: ', also on Backup' }}
            favourite={false}
          />
        )}
      />
    );
    k.show(shared('Le journal'));
    expect(spokenText(k.item('ch'))).toBe('Kelvo Le journal , also on Backup');
    expect(byClass(k.host, styles, 'sources')?.textContent).toBe('2 sources');
    // Without a guide, they are the whole second line.
    k.show(shared());
    expect(spokenText(k.item('ch'))).toBe('Kelvo , also on Backup');
    expect(byClass(k.host, styles, 'sources')?.textContent).toBe('2 sources');
  });

  it('focused: the row or its star; OK plays or toggles the favourite', () => {
    k = kit();
    const onToggle = vi.fn();
    const onSelect = vi.fn();
    k.show(view(false, false, onToggle, onSelect));
    k.focus('ch');
    k.press('ok');
    expect(onSelect).toHaveBeenCalledTimes(1);
    k.focus('ch.star');
    expect(k.item('ch.star').classList.contains('is-focused')).toBe(true);
    k.press('ok');
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it('a favourite: the filled star; playing: ▶ and "Playing" for screen readers', () => {
    k = kit();
    k.show(view(true, true));
    expect(k.item('ch.star').getAttribute('aria-pressed')).toBe('true');
    expect(k.item('ch.star').querySelector('use')?.getAttribute('href')).toContain('#star-filled');
    expect(spokenText(k.item('ch'))).toBe('101 Kelvo Le journal Playing');
  });

  it('error: without a logo, the initials', () => {
    k = kit();
    k.show(
      <Bound
        id="ch"
        tile={(control) => <ChannelRow control={control} name="Kelvo" favourite={false} />}
      />,
    );
    expect(byClass(k.item('ch'), plateStyles, 'initials')?.textContent).toBe('KE');
    expect(k.item('ch').querySelector('img')).toBeNull();
  });
});

describe('EpisodeRow', () => {
  const view = (props: Partial<EpisodeRowProps>, onSelect = vi.fn()) => (
    <Bound
      id="ep"
      tile={(control) => (
        <EpisodeRow
          control={control}
          title="4. Pilot"
          duration="48 min"
          plot="Somebody arrives."
          onSelect={onSelect}
          {...props}
        />
      )}
    />
  );

  it('title, duration, two lines of plot, the still; no marker before it is started', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(view({}, onSelect));
    const row = k.item('ep');
    expect(spokenText(row)).toBe('4. Pilot 48 min Somebody arrives.');
    expect(byClass(row, styles, 'plot')?.getAttribute('dir')).toBe('auto');
    expect(byClass(row, styles, 'barLine')).toBeNull();
    expect(byClass(row, styles, 'mark')).toBeNull();
    expect(row.classList.contains(cls(styles, 'started'))).toBe(false);
    k.focus('ep');
    k.press('ok');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('watched (US-31 AC2): "✓ Watched" at the end of the title line, the tick a shape only', () => {
    k = kit();
    k.show(view({ watched: true, progress: 0.5, progressText: '12:30 of 44:00' }));
    const row = k.item('ep');
    const titleRow = byClass(row, styles, 'titleRow');
    const mark = byClass(titleRow ?? row, styles, 'mark');
    expect(mark?.textContent).toBe('Watched');
    expect(mark?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(byClass(mark ?? row, badgeStyles, 'watched')).not.toBeNull();
    // Once watched, the bar and its words are gone: one status, said once.
    expect(byClass(row, styles, 'barLine')).toBeNull();
    expect(byClass(row, badgeStyles, 'progressFill')).toBeNull();
    expect(spokenText(row)).toBe('4. Pilot Watched 48 min Somebody arrives.');
  });

  it('started (US-31 AC2): "12:30 of 44:00" at the title line\'s end, the thread under the words', () => {
    k = kit();
    k.show(view({ progress: 0.28, progressText: '12:30 of 44:00' }));
    const row = k.item('ep');
    expect(row.classList.contains(cls(styles, 'started'))).toBe(true);
    const titleRow = byClass(row, styles, 'titleRow');
    expect(byClass(titleRow ?? row, styles, 'markText')?.textContent).toBe('12:30 of 44:00');
    const line = byClass(row, styles, 'barLine');
    expect(line?.parentElement).toBe(byClass(row, styles, 'words'));
    expect(line?.classList.contains(cls(styles, 'noBar'))).toBe(false);
    const thread = byClass(line ?? row, threadStyles, 'thread');
    expect(thread?.style.getPropertyValue('--at')).toBe('0.28');
    // The phone's copy after the thread; the stylesheet shows one of the two (rows.module.css).
    expect(byClass(line ?? row, styles, 'barText')?.textContent).toBe('12:30 of 44:00');
    expect(byClass(row, styles, 'still')?.querySelector(`.${cls(threadStyles, 'thread')}`)).toBe(
      null,
    );
  });

  it('started with no duration known: the words without a bar', () => {
    k = kit();
    k.show(view({ progressText: 'In progress' }));
    const row = k.item('ep');
    expect(byClass(row, styles, 'markText')?.textContent).toBe('In progress');
    expect(byClass(row, styles, 'barLine')?.classList.contains(cls(styles, 'noBar'))).toBe(true);
    expect(byClass(row, badgeStyles, 'progress')).toBeNull();
  });

  it('the dot between the duration and the plot only when both are there (phone)', () => {
    k = kit();
    k.show(view({ progress: 0.5 }));
    expect(byClass(k.item('ep'), styles, 'beforePlot')?.textContent).toBe('48 min');
    k.show(
      <Bound
        id="ep"
        tile={(control) => <EpisodeRow control={control} title="4. Pilot" duration="48 min" />}
      />,
    );
    expect(byClass(k.item('ep'), styles, 'beforePlot')).toBeNull();
  });

  it('a playability badge (US-28) after the duration, inside the one control', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(
      view(
        {
          badge: { label: 'MKV', text: 'May not play on this device', icon: 'warning', warn: true },
        },
        onSelect,
      ),
    );
    const row = k.item('ep');
    const flag = byClass(row, styles, 'flag');
    expect(flag?.parentElement).toBe(byClass(row, styles, 'facts'));
    expect(flag?.previousElementSibling?.textContent).toBe('48 min');
    expect(byClass(flag ?? row, badgeStyles, 'warn')).not.toBeNull();
    expect(spokenText(row)).toBe(
      '4. Pilot 48 min MKV May not play on this device Somebody arrives.',
    );
    // The dot before the plot stays the duration's (phone).
    expect(byClass(row, styles, 'beforePlot')?.textContent).toBe('48 min');
    k.focus('ep');
    k.press('ok');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('a badge with no duration known stands alone on its line', () => {
    k = kit();
    k.show(
      <Bound
        id="ep"
        tile={(control) => (
          <EpisodeRow control={control} title="4. Pilot" badge={{ text: 'Plays in VLC' }} />
        )}
      />,
    );
    const facts = byClass(k.item('ep'), styles, 'facts');
    expect(facts?.children).toHaveLength(1);
    expect(facts?.textContent).toBe('Plays in VLC');
  });
});

describe('CategoryRow', () => {
  it('selected: the lamp’s dot and aria-current; refreshing: the dot with its word', () => {
    k = kit();
    k.show(
      <>
        <Bound
          id="fav"
          tile={(control) => <CategoryRow control={control} name="Favourites" icon="star" />}
        />
        <Bound
          id="news"
          tile={(control) => <CategoryRow control={control} name="FR | News" selected refreshing />}
        />
      </>,
    );
    // The look follows aria-current: the class stays the same, selected or not, so a re-render
    // that selects the focused row keeps the focus engine's class (US-19).
    expect(k.item('fav').hasAttribute('aria-current')).toBe(false);
    const news = k.item('news');
    expect(news.getAttribute('aria-current')).toBe('true');
    expect(news.className).toBe(k.item('fav').className);
    expect(byClass(news, styles, 'lamp')?.getAttribute('aria-hidden')).toBe('true');
    expect(spokenText(news)).toBe('FR | News Refreshing');
    expect(news.querySelector('bdi, [dir="auto"]')?.textContent).toBe('FR | News');
  });
});

describe('AccountRow', () => {
  it('nickname over the hidden host, status chip, expiry; in use; checking (05 §4.4)', () => {
    k = kit();
    k.show(
      <Bound
        id="acc"
        tile={(control) => (
          <AccountRow
            control={control}
            nickname="Salon"
            host="http://pro•••:8080"
            status={{ kind: 'success', icon: 'check', text: 'Active' }}
            expiry="Expires 8 Jan, 21:40"
            inUse
            checking
          />
        )}
      />,
    );
    const row = k.item('acc');
    expect(row.getAttribute('aria-current')).toBe('true');
    expect(row.hasAttribute('aria-haspopup')).toBe(false);
    expect(spokenText(row)).toBe(
      'Salon http://pro•••:8080 Checking… Active Expires 8 Jan, 21:40 In use',
    );
    expect(byClass(row, badgeStyles, 'success')).not.toBeNull();
    expect(byClass(row, styles, 'lamp')?.getAttribute('aria-hidden')).toBe('true');
    expect(Array.from(row.querySelectorAll('[dir="ltr"]')).map((e) => e.textContent)).toContain(
      'http://pro•••:8080',
    );
    expect(byClass(row, styles, 'more')).toBeNull();
    expect(row.classList.contains(cls(styles, 'stacked'))).toBe(false);
  });

  it('error: a danger status chip with its shape and words', () => {
    k = kit('fr');
    k.show(
      <Bound
        id="acc"
        tile={(control) => (
          <AccountRow
            control={control}
            nickname="Salon"
            host="http://pro•••:8080"
            status={{ kind: 'danger', icon: 'alert', text: 'Expiré' }}
            inUse
          />
        )}
      />,
    );
    expect(byClass(k.item('acc'), badgeStyles, 'danger')?.textContent).toBe('Expiré');
    expect(spokenText(k.item('acc'))).toContain('Utilisé');
  });

  it('the Accounts manager’s row: a menu behind OK, a click or a tap, ⋯ shown; the countdown’s chip; a note in Checking…’s place', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(
      <Bound
        id="acc"
        tile={(control) => (
          <AccountRow
            control={control}
            nickname="Backup"
            host="http://bac•••:8080"
            status={{ kind: 'success', icon: 'check', text: 'Active' }}
            expiry={{ kind: 'warning', icon: 'clock', text: '5 h 10 min' }}
            note="Switching…"
            checking
            menu
            stacked
            onSelect={onSelect}
          />
        )}
      />,
    );
    const row = k.item('acc');
    expect(row.getAttribute('aria-haspopup')).toBe('menu');
    expect(row.hasAttribute('aria-current')).toBe(false);
    expect(row.classList.contains(cls(styles, 'stacked'))).toBe(true);
    expect(byClass(row, styles, 'more')?.getAttribute('aria-hidden')).toBe('true');
    expect(byClass(row, badgeStyles, 'warning')?.textContent).toBe('5 h 10 min');
    expect(spokenText(row)).toBe('Backup http://bac•••:8080 Switching… Active 5 h 10 min');
    k.focus('acc');
    k.press('ok');
    sync(() => row.click());
    expect(onSelect).toHaveBeenCalledTimes(2);
  });
});

describe('CheckRow', () => {
  it('ticked or not by its shape, named with its state; OK toggles without moving', () => {
    k = kit();
    const onToggle = vi.fn();
    const view = (ticked: boolean) => (
      <Bound
        id="cat"
        tile={(control) => (
          <CheckRow
            control={control}
            name="FR | News"
            ticked={ticked}
            chips={['FR']}
            changed
            onToggle={onToggle}
          />
        )}
      />
    );
    k.show(view(true));
    const row = k.item('cat');
    expect(row.getAttribute('role')).toBe('checkbox');
    expect(row.getAttribute('aria-checked')).toBe('true');
    expect(row.querySelector('use')?.getAttribute('href')).toContain('#tick-box-on');
    expect(spokenText(row)).toBe('FR | News shown French Changed by you');
    k.focus('cat');
    k.press('ok');
    expect(onToggle).toHaveBeenCalledWith(false);
    k.show(view(false));
    expect(row.getAttribute('aria-checked')).toBe('false');
    expect(row.querySelector('use')?.getAttribute('href')).toContain('#tick-box-off');
    expect(k.focused()).toBe('cat');
  });
});

describe('SettingsRow', () => {
  it('a value row: the label, the value and the chevron; OK opens', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(<SettingsRow id="lang" label="Language" value="English" onSelect={onSelect} />);
    const row = k.item('lang');
    expect(spokenText(row)).toBe('Language English');
    expect(row.querySelector('bdi')?.textContent).toBe('English');
    k.focus('lang');
    k.press('ok');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('a detail line under the label: part of its name, the secondary style (05 §4.12)', () => {
    k = kit();
    k.show(
      <SettingsRow
        id="languages"
        label="Content languages"
        detail="Français, English · 7 of 9 shown"
        onSelect={vi.fn()}
      />,
    );
    const row = k.item('languages');
    expect(spokenText(row)).toBe('Content languages Français, English · 7 of 9 shown');
    expect(byClass(row, styles, 'secondary')?.textContent).toBe('Français, English · 7 of 9 shown');
    expect(row.querySelector('bdi')).toBeNull();
  });

  it('a switch row: role switch with the word', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(<SettingsRow id="auto" label="Autoplay" on={false} onSelect={onSelect} />);
    expect(k.item('auto').getAttribute('role')).toBe('switch');
    expect(byClass(k.item('auto'), choiceStyles, 'word')?.textContent).toBe('Off');
    sync(() => k.item('auto').click());
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('disabled: focusable, the reason under it, OK does nothing', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(
      <SettingsRow
        id="lang"
        label="Language"
        value="English"
        onSelect={onSelect}
        disabled
        reason="Set by the device"
      />,
    );
    k.focus('lang');
    k.press('ok');
    expect(onSelect).not.toHaveBeenCalled();
    const row = k.item('lang');
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(row.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Set by the device',
    );
  });
});

describe('OrderRow', () => {
  it('position, name, Move up and Move down; the first row’s Move up stays focusable with a hint', () => {
    k = kit();
    const onMove = vi.fn();
    k.show(
      <>
        <OrderRow
          id="o1"
          position={1}
          label="Français"
          lang="fr"
          first
          last={false}
          onMove={onMove}
        />
        <OrderRow
          id="o2"
          position={2}
          label="العربية"
          lang="ar"
          first={false}
          last
          onMove={onMove}
        />
      </>,
    );
    expect(spokenText(k.item('o1.row'))).toBe('1 Français');
    expect(k.item('o1.row').querySelector('[lang="fr"]')?.getAttribute('dir')).toBe('auto');
    k.focus('o1');
    expect(k.focused()).toBe('o1.row');
    k.press('right');
    expect(k.focused()).toBe('o1.up');
    const up = k.item('o1.up');
    expect(up.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(up.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Already first',
    );
    k.press('ok');
    expect(onMove).not.toHaveBeenCalled();
    k.press('right');
    expect(k.focused()).toBe('o1.down');
    k.press('ok');
    expect(onMove).toHaveBeenCalledWith(1);
    // The next row is entered on its line (its entry rule).
    k.press('down');
    expect(k.focused()).toBe('o2.row');
    k.press('right');
    k.press('ok');
    expect(onMove).toHaveBeenLastCalledWith(-1);
    k.press('right');
    expect(k.focused()).toBe('o2.down');
    expect(k.item('o2.down').getAttribute('aria-disabled')).toBe('true');
  });

  it('the words stay on TV and the desktop, the icon alone on touch (by the stylesheet)', () => {
    k = kit('fr');
    k.show(
      <OrderRow
        id="o"
        position={1}
        label="English"
        first={false}
        last={false}
        onMove={() => undefined}
      />,
    );
    expect(k.item('o.up').textContent).toBe('Monter');
    expect(k.item('o.up').hasAttribute('aria-label')).toBe(false);
  });
});

describe('RowSkeleton', () => {
  it.each(['logo', 'still', 'tick', undefined] as const)(
    'the %s skeleton row is hidden and not focusable',
    (art) => {
      k = kit();
      k.show(<RowSkeleton {...(art === undefined ? {} : { art })} />);
      const row = byClass(k.host, styles, 'skeletonRow');
      expect(row?.getAttribute('aria-hidden')).toBe('true');
      expect(k.host.querySelector('button, [tabindex]')).toBeNull();
      expect(row?.children).toHaveLength(art === undefined ? 1 : 2);
    },
  );
});
