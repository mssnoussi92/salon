// Switch, Tab, SegmentedTabs, Select and OptionsMenu (UI-02b; 05 §2.8, §7.3, §8.1), with the real
// focus engine.
import { afterEach, describe, expect, it, vi } from 'vitest';
import styles from './choice.module.css';
import { UTILITY_CLASSES } from '../styles/index.ts';
import { OptionsMenu, SegmentedTabs, Select, Switch, Tab } from './choice.tsx';
import overlayStyles from './overlays.module.css';
import { byClass, cls, kit, spokenText, sync, type Kit, unmountKits } from './test-support.tsx';

const { visuallyHidden } = UTILITY_CLASSES;

let k: Kit;
afterEach(unmountKits);

describe('Switch', () => {
  it('off and on: role switch, aria-checked, the word beside the track, the whole line is the control', () => {
    k = kit();
    let on = false;
    const onToggle = vi.fn((next: boolean) => {
      on = next;
    });
    const view = () => <Switch id="s" label="Français" lang="fr" on={on} onToggle={onToggle} />;
    k.show(view());
    const control = k.item('s');
    expect(control.getAttribute('role')).toBe('switch');
    expect(control.getAttribute('aria-checked')).toBe('false');
    expect(byClass(control, styles, 'word')?.textContent).toBe('Off');
    expect(byClass(control, styles, 'switchLabel')?.getAttribute('lang')).toBe('fr');
    // Isolated, not moved: العربية starts on the interface's side like the others (US-63a).
    expect(byClass(control, styles, 'switchLabel')?.querySelector('bdi')?.dir).toBe('auto');
    k.focus('s');
    k.press('ok');
    expect(onToggle).toHaveBeenCalledWith(true);
    k.show(view());
    expect(control.getAttribute('aria-checked')).toBe('true');
    expect(byClass(control, styles, 'word')?.textContent).toBe('On');
    expect(byClass(control, styles, 'track')?.classList.contains(cls(styles, 'trackOn'))).toBe(
      true,
    );
  });

  it('disabled: focusable with its reason, and does not toggle', () => {
    k = kit();
    const onToggle = vi.fn();
    k.show(
      <Switch id="s" label="Autoplay" on={false} onToggle={onToggle} disabled reason="Not on TV" />,
    );
    k.focus('s');
    expect(k.focused()).toBe('s');
    k.press('ok');
    expect(onToggle).not.toHaveBeenCalled();
    const control = k.item('s');
    expect(control.getAttribute('aria-disabled')).toBe('true');
    expect(
      document.getElementById(control.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Not on TV');
  });

  it('in French', () => {
    k = kit('fr');
    k.show(<Switch id="s" label="Lecture auto" on onToggle={() => undefined} />);
    expect(byClass(k.item('s'), styles, 'word')?.textContent).toBe('Activé');
  });
});

describe('Tab', () => {
  it('the current section: aria-current page and the accent bar; OK selects', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(
      <>
        <Tab id="home" label="Home" icon="home" selected onSelect={() => undefined} />
        <Tab id="live" label="Live TV" icon="live-tv" selected={false} onSelect={onSelect} />
      </>,
    );
    expect(k.item('home').getAttribute('aria-current')).toBe('page');
    expect(k.item('home').classList.contains(cls(styles, 'selected'))).toBe(true);
    expect(k.item('live').hasAttribute('aria-current')).toBe(false);
    expect(k.item('live').hasAttribute('role')).toBe(false);
    k.focus('live');
    k.press('ok');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('stacked: the icon over the label, for the phone’s row of tabs (UI-07)', () => {
    k = kit();
    k.show(
      <Tab
        id="live"
        label="Live TV"
        icon="live-tv"
        layout="stacked"
        selected
        onSelect={() => undefined}
      />,
    );
    const tab = k.item('live');
    expect(tab.classList.contains(cls(styles, 'stacked'))).toBe(true);
    expect(tab.querySelector('svg')).not.toBeNull();
    expect(tab.textContent).toBe('Live TV');
    expect(byClass(tab, styles, 'afterIcon')).toBeNull();
  });

  it('labelHidden: the icon alone to the eye, the label still its name (a phone’s rail, UI-06a)', () => {
    k = kit();
    k.show(
      <Tab
        id="live"
        label="Live TV"
        icon="live-tv"
        layout="stacked"
        labelHidden
        selected={false}
        onSelect={() => undefined}
      />,
    );
    const tab = k.item('live');
    expect(tab.textContent).toBe('Live TV');
    expect(tab.querySelector('span:last-child')?.classList.contains(visuallyHidden)).toBe(true);
  });
});

describe('SegmentedTabs', () => {
  it('a tablist of tabs with their counts; the row is entered on the selected tab', () => {
    k = kit();
    const onSelect = vi.fn();
    k.show(
      <SegmentedTabs
        id="sections"
        label="Sections"
        selected="movies"
        onSelect={onSelect}
        segments={[
          { id: 'live', label: 'Live', count: 1234 },
          { id: 'movies', label: 'Movies', count: 'loading' },
          { id: 'series', label: 'Series', count: 'error' },
        ]}
      />,
    );
    const list = k.host.querySelector('[role="tablist"]');
    expect(list?.getAttribute('aria-label')).toBe('Sections');
    expect(k.item('live').getAttribute('role')).toBe('tab');
    expect(k.item('live').getAttribute('aria-selected')).toBe('false');
    expect(k.item('movies').getAttribute('aria-selected')).toBe('true');
    expect(byClass(k.item('live'), styles, 'count')?.textContent).toBe('1,234');
    expect(byClass(k.item('movies'), styles, 'count')?.textContent).toBe('–');
    expect(byClass(k.item('series'), styles, 'count')?.textContent).toBe('–');
    k.focus('sections');
    expect(k.focused()).toBe('movies');
    k.press('right');
    expect(k.focused()).toBe('series');
    k.press('ok');
    expect(onSelect).toHaveBeenCalledWith('series');
  });

  it('counts in French digits', () => {
    k = kit('fr');
    k.show(
      <SegmentedTabs
        id="sections"
        label="Sections"
        selected="live"
        onSelect={() => undefined}
        segments={[{ id: 'live', label: 'Direct', count: 1234 }]}
      />,
    );
    expect(byClass(k.item('live'), styles, 'count')?.textContent).toBe('1 234');
  });

  it('shown over total (US-63a); stacked: equal parts, the name over the count', () => {
    k = kit();
    const view = (stacked: boolean) => (
      <SegmentedTabs
        id="sections"
        label="Sections"
        selected="live"
        onSelect={() => undefined}
        stacked={stacked}
        segments={[
          { id: 'live', label: 'Live', count: { shown: 1130, total: 1810 } },
          { id: 'movies', label: 'Movies', count: { shown: 0, total: 0 } },
        ]}
      />
    );
    k.show(view(false));
    const list = byClass(k.host, styles, 'segments');
    expect(byClass(k.item('live'), styles, 'count')?.textContent).toBe('1,130/1,810');
    expect(byClass(k.item('movies'), styles, 'count')?.textContent).toBe('0/0');
    expect(list?.classList.contains(cls(styles, 'equal'))).toBe(false);
    expect(k.item('live').classList.contains(cls(styles, 'stacked'))).toBe(false);
    k.show(view(true));
    expect(list?.classList.contains(cls(styles, 'equal'))).toBe(true);
    expect(k.item('live').classList.contains(cls(styles, 'stacked'))).toBe(true);
  });
});

describe('Select', () => {
  it('shows its label and the current value; OK opens the menu', () => {
    k = kit();
    const onOpen = vi.fn();
    k.show(<Select id="sort" label="Sort" value="Provider order" onOpen={onOpen} />);
    const trigger = k.item('sort');
    expect(spokenText(trigger)).toBe('Sort: Provider order');
    expect(trigger.querySelector('bdi')?.getAttribute('dir')).toBe('auto');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    k.focus('sort');
    k.press('ok');
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('a name of its own, for a value that needs more words (Movies’ source switch, 05 §4.7)', () => {
    k = kit();
    const name = 'Source: Backup. 2 sources for this category.';
    k.show(<Select id="from" label="From" value="Backup" name={name} onOpen={() => undefined} />);
    expect(k.item('from').getAttribute('aria-label')).toBe(name);
    k.show(<Select id="from" label="From" value="Backup" onOpen={() => undefined} />);
    expect(k.item('from').hasAttribute('aria-label')).toBe(false);
  });

  it('expanded while its menu is open; disabled does not open', () => {
    k = kit();
    const onOpen = vi.fn();
    k.show(
      <Select id="sort" label="Sort" value="A–Z" onOpen={onOpen} expanded disabled reason="Why" />,
    );
    expect(k.item('sort').getAttribute('aria-expanded')).toBe('true');
    sync(() => k.item('sort').click());
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('in French, the colon has its narrow space', () => {
    k = kit('fr');
    k.show(<Select id="sort" label="Tri" value="A–Z" onOpen={() => undefined} />);
    expect(byClass(k.item('sort'), styles, 'selectLabel')?.textContent).toBe('Tri :');
  });

  it('truncate: a long outside value is cut to the eye only; its name keeps it whole (PLY-07a)', () => {
    k = kit();
    const name = 'Example.Film.Two.2019.MULTi.1080p.WEB-DL.x264.AAC-GROUP.FRENCH.forced';
    k.show(
      <>
        <Select id="subtitles" label="Subtitles" value={name} onOpen={() => undefined} truncate />
        <Select id="sort" label="Sort" value="Provider order" onOpen={() => undefined} />
      </>,
    );
    const trigger = k.item('subtitles');
    expect(trigger.classList.contains(cls(styles, 'cut'))).toBe(true);
    expect(spokenText(trigger)).toBe(`Subtitles: ${name}`);
    // An interface value is never cut (05 §3).
    expect(k.item('sort').classList.contains(cls(styles, 'cut'))).toBe(false);
  });

  it('labelHidden: the value alone to the eye, "[ Action ▾ ]"; its name keeps the label (UI-06b)', () => {
    k = kit();
    k.show(
      <>
        <Select
          id="category"
          label="Category"
          value="Action"
          onOpen={() => undefined}
          labelHidden
        />
        <Select id="sort" label="Sort" value="Provider order" onOpen={() => undefined} />
      </>,
    );
    const trigger = k.item('category');
    expect(spokenText(trigger)).toBe('Category: Action');
    const label = byClass(trigger, styles, 'selectLabel');
    expect(label?.classList.contains(visuallyHidden)).toBe(true);
    expect(trigger.classList.contains(cls(styles, 'labelHidden'))).toBe(true);
    // Without it, the label shows.
    const sort = byClass(k.item('sort'), styles, 'selectLabel');
    expect(sort?.classList.contains(visuallyHidden)).toBe(false);
    expect(k.item('sort').classList.contains(cls(styles, 'labelHidden'))).toBe(false);
  });

  it('wide: as its column, on one line or the label over the value; its name keeps both (US-68)', () => {
    k = kit();
    const props = { label: 'Choices for', value: 'Trial · Backup', onOpen: () => undefined };
    k.show(
      <>
        <Select id="line" {...props} wide="line" />
        <Select id="stacked" {...props} wide="stacked" />
        <Select id="sort" {...props} />
      </>,
    );
    const has = (id: string, name: string): boolean =>
      k?.item(id).classList.contains(cls(styles, name)) === true;
    expect([has('line', 'wide'), has('line', 'stackedSelect')]).toEqual([true, false]);
    expect([has('stacked', 'wide'), has('stacked', 'stackedSelect')]).toEqual([true, true]);
    expect([has('sort', 'wide'), has('sort', 'stackedSelect')]).toEqual([false, false]);
    expect(spokenText(k.item('stacked'))).toBe('Choices for: Trial · Backup');
  });
});

describe('OptionsMenu', () => {
  const options = [
    { key: 'provider', label: 'Provider order' },
    { key: 'az', label: 'A–Z' },
    { key: 'fr', label: 'Français', lang: 'fr', note: '(automatic)' },
    { key: 'off', label: 'Off', disabled: true },
  ];

  it('a trap: the focus starts on the chosen option, which has the check, and stays inside', () => {
    k = kit();
    const onChoose = vi.fn();
    k.show(
      <>
        <Tab id="before" label="Before" selected={false} onSelect={() => undefined} />
        <OptionsMenu id="menu" title="Sort" options={options} chosen="az" onChoose={onChoose} />
      </>,
    );
    expect(k.focused()).toBe('menu.az');
    const menu = k.host.querySelector('[role="menu"]');
    expect(document.getElementById(menu?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(
      'Sort',
    );
    expect(k.item('menu.az').getAttribute('role')).toBe('menuitemradio');
    expect(k.item('menu.az').getAttribute('aria-checked')).toBe('true');
    expect(k.item('menu.az').querySelector('svg')).not.toBeNull();
    expect(k.item('menu.provider').getAttribute('aria-checked')).toBe('false');
    // In the shell's dialog layer too, which enters a dialog at its `[data-autofocus]`.
    expect(k.item('menu.az').hasAttribute('data-autofocus')).toBe(true);
    expect(k.item('menu.provider').hasAttribute('data-autofocus')).toBe(false);
    k.press('up');
    k.press('up');
    expect(k.focused()).toBe('menu.provider');
    k.press('down');
    k.press('down');
    expect(k.focused()).toBe('menu.fr');
    k.press('ok');
    expect(onChoose).toHaveBeenCalledWith('fr');
  });

  it('a language option carries its language; a note follows; a disabled one does nothing', () => {
    k = kit();
    const onChoose = vi.fn();
    k.show(<OptionsMenu id="menu" title="Audio" options={options} onChoose={onChoose} />);
    expect(k.focused()).toBe('menu.provider');
    const fr = k.item('menu.fr');
    expect(byClass(fr, styles, 'optionLabel')?.getAttribute('lang')).toBe('fr');
    expect(byClass(fr, styles, 'note')?.textContent).toBe('(automatic)');
    expect(k.item('menu.off').getAttribute('aria-disabled')).toBe('true');
    sync(() => k.item('menu.off').click());
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('on the phone, the same list in the kit’s Sheet: its handle and ✕, entered on the chosen option (UI-06a)', () => {
    k = kit();
    const onChoose = vi.fn();
    const onClose = vi.fn();
    k.show(
      <OptionsMenu
        id="menu"
        title="Sort"
        options={options}
        chosen="az"
        onChoose={onChoose}
        sheet={{ onClose }}
      />,
    );
    const sheet = k.item('menu');
    expect(sheet.classList.contains(cls(overlayStyles, 'sheet'))).toBe(true);
    expect(byClass(sheet, overlayStyles, 'handle')).not.toBeNull();
    expect(k.focused()).toBe('menu.az');
    const menu = sheet.querySelector('[role="menu"]');
    expect(document.getElementById(menu?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(
      'Sort',
    );
    k.press('down');
    k.press('ok');
    expect(onChoose).toHaveBeenCalledWith('fr');
    sync(() => k.item('menu.close').click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
