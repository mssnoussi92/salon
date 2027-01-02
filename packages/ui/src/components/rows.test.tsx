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
  OrderRow,
  RowSkeleton,
  SettingsRow,
} from './rows.tsx';
import { byClass, cls, kit, spokenText, sync, type Kit, unmountKits } from './test-support.tsx';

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

describe('CategoryRow', () => {
  it('selected: the lamp’s dot and aria-current', () => {
    k = kit();
    k.show(
      <>
        <Bound
          id="fav"
          tile={(control) => <CategoryRow control={control} name="Favourites" icon="star" />}
        />
        <Bound
          id="news"
          tile={(control) => <CategoryRow control={control} name="FR | News" selected />}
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
    expect(spokenText(news)).toBe('FR | News');
    expect(news.querySelector('bdi, [dir="auto"]')?.textContent).toBe('FR | News');
  });

  it('a line under the name comes and goes without touching the class: the focus stays drawn (UI-22)', () => {
    k = kit();
    const row = (line?: string) => (
      <Bound
        id="year"
        tile={(control) => (
          <CategoryRow control={control} name="2026" label="Arabic · 2026" line={line} />
        )}
      />
    );
    k.show(row());
    k.focus('year');
    const before = k.item('year').className;
    k.show(row('Comedy'));
    expect(k.item('year').className).toBe(before);
    expect(spokenText(k.item('year'))).toBe('2026 Comedy');
    expect(k.item('year').getAttribute('aria-label')).toBe('Arabic · 2026 · Comedy');
    k.show(row());
    expect(k.item('year').getAttribute('aria-label')).toBe('Arabic · 2026');
    expect(k.item('year').textContent).toBe('2026');
  });

  it('the first of a group says the line beside the group’s name (UI-22)', () => {
    k = kit();
    k.show(
      <Bound
        id="all"
        tile={(control) => (
          <CategoryRow control={control} name="All years" head="Arabic" line="Comedy +1" />
        )}
      />,
    );
    expect(spokenText(k.item('all'))).toBe('Arabic · Comedy +1 All years');
    expect(k.item('all').hasAttribute('data-lined')).toBe(false);
  });

  it('a sign in the dot’s place, lit while it is on (UI-22)', () => {
    k = kit();
    const row = (isOn: boolean) => (
      <Bound
        id="filters"
        tile={(control) => (
          <CategoryRow control={control} name="Filters" sign={{ icon: 'filter', isOn }} />
        )}
      />
    );
    k.show(row(false));
    const filters = k.item('filters');
    const before = filters.className;
    expect(byClass(filters, styles, 'lamp')).toBeNull();
    expect(byClass(filters, styles, 'sign')?.querySelector('svg')).not.toBeNull();
    expect(filters.hasAttribute('data-on')).toBe(false);
    k.show(row(true));
    expect([k.item('filters').hasAttribute('data-on'), k.item('filters').className]).toEqual([
      true,
      before,
    ]);
  });
});

describe('AccountRow', () => {
  it('nickname over the hidden host, status chip, expiry; in use; a note (05 §4.4)', () => {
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
            note="Checking…"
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

  it('the Accounts manager’s row: a menu behind OK, a click or a tap, ⋯ shown; the countdown’s chip', () => {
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
  it.each(['logo', 'tick', undefined] as const)(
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
