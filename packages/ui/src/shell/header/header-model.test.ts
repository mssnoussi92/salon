// The header's model (UI-07; 05 UX-5, §3.2, §5.4) without a view: the clock's minute ticks, select
// on focus after 350 ms (keys and the LG pointer only), OK and Down, and the TV slide. A stand-in
// navigation and focus engine; a manual clock.
import { writable, type Clock } from '@salon/core/ports';
import type { FocusTarget } from '@salon/focus';
import { describe, expect, it, vi } from 'vitest';
import type { HeaderAccountView, TopSection } from '../types.ts';
import { createHeaderModel, SELECT_DELAY_MS, tabId, tabOf } from './header-model.ts';

interface Timer {
  readonly at: number;
  readonly fn: () => void;
}

function manualClock(start: number) {
  let now = start;
  let timers: Timer[] = [];
  const clock: Clock & { advance(ms: number): void; pending(): number } = {
    now: () => now,
    monotonic: () => now,
    after(ms, fn) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
        if (due === undefined) break;
        timers = timers.filter((t) => t !== due);
        now = due.at;
        due.fn();
      }
      now = until;
    },
    pending: () => timers.length,
  };
  return clock;
}

const PATHS: Readonly<Record<TopSection, string>> = {
  home: '/home',
  live: '/live',
  movies: '/movies',
  series: '/series',
  settings: '/settings',
  search: '/search',
};

/** 12:00:30 on a day: the first tick comes 30 s later. */
const START = Date.UTC(2026, 11, 11, 12, 0, 30);

function setup(section: TopSection | null = 'home') {
  const clock = manualClock(START);
  const focused = writable<FocusTarget | null>(null);
  const sectionStore = writable<TopSection | null>(section);
  const path = writable(section === null ? '/welcome' : PATHS[section]);
  const screen = writable<{ status: 'ready'; key: number }>({ status: 'ready', key: 1 });
  const navigation = {
    section: sectionStore,
    path,
    screen,
    navigate: vi.fn((to: string, options?: { keepFocus?: boolean }) => {
      void options;
      const found = (Object.keys(PATHS) as TopSection[]).find((s) => PATHS[s] === to);
      sectionStore.set(found ?? null);
      path.set(to);
      screen.update((s) => ({ ...s, key: s.key + 1 }));
      return true;
    }),
    focusScreen: vi.fn(),
  };
  const active = writable<HeaderAccountView | null>(null);
  const model = createHeaderModel({
    account: { active },
    clock,
    engine: { focused },
    navigation: navigation as never,
  });
  const focusTab = (on: TopSection): void => focused.set({ id: `header/${tabId(on)}` });
  return { clock, focused, focusTab, navigation, model, active, screen };
}

describe('tab IDs', () => {
  it('names each tab, and reads a tab back from a focused ID', () => {
    expect(tabId('live')).toBe('tab.live');
    expect(tabOf('header/tab.movies')).toBe('movies');
    expect(tabOf('table/tab.search')).toBe('search');
    expect(tabOf('header/tab.settings')).toBeUndefined();
    expect(tabOf('s3/tab.live')).toBeUndefined();
    expect(tabOf(undefined)).toBeUndefined();
  });
});

describe('the clock', () => {
  it('ticks as each minute starts, and stops on dispose', () => {
    const { clock, model } = setup();
    expect(model.now.get()).toBe(START);
    clock.advance(29_999);
    expect(model.now.get()).toBe(START);
    clock.advance(1);
    expect(model.now.get()).toBe(START + 30_000);
    clock.advance(60_000);
    expect(model.now.get()).toBe(START + 90_000);
    model.dispose();
    expect(clock.pending()).toBe(0);
  });
});

describe('select on focus (05 UX-5)', () => {
  it('a tab focused by the keys opens its section after 350 ms, keeping the focus', () => {
    const { clock, focusTab, model, navigation } = setup();
    focusTab('live');
    model.focused('live', 'keys');
    clock.advance(SELECT_DELAY_MS - 1);
    expect(navigation.navigate).not.toHaveBeenCalled();
    clock.advance(1);
    expect(navigation.navigate).toHaveBeenCalledWith('/live', { keepFocus: true });
    expect(model.section.get()).toBe('live');
  });

  it('a fast walk across the tabs opens only the last one', () => {
    const { clock, focusTab, model, navigation } = setup();
    for (const section of ['live', 'movies', 'series'] as const) {
      focusTab(section);
      model.focused(section, 'keys');
      clock.advance(100);
    }
    clock.advance(SELECT_DELAY_MS);
    expect(navigation.navigate.mock.calls).toEqual([['/series', { keepFocus: true }]]);
  });

  it('the LG pointer selects too; a restore or a program move never does', () => {
    const { clock, focusTab, model, navigation } = setup();
    focusTab('live');
    model.focused('live', 'restore');
    model.focused('live', 'program');
    clock.advance(1000);
    expect(navigation.navigate).not.toHaveBeenCalled();
    model.focused('live', 'pointer');
    clock.advance(SELECT_DELAY_MS);
    expect(navigation.navigate).toHaveBeenCalledOnce();
  });

  it('the focus leaving the tab before 350 ms cancels it; the current tab does nothing', () => {
    const { clock, focused, focusTab, model, navigation } = setup();
    focusTab('live');
    model.focused('live', 'keys');
    focused.set({ id: 's1/list', index: 0 });
    clock.advance(1000);
    focusTab('home');
    model.focused('home', 'keys');
    clock.advance(1000);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });
});

describe('OK and Down', () => {
  it('OK opens the section at once and moves into it; on the open section, into its screen', () => {
    const { clock, focusTab, model, navigation } = setup();
    focusTab('live');
    model.focused('live', 'keys');
    model.choose('live');
    expect(navigation.navigate.mock.calls).toEqual([['/live']]);
    clock.advance(1000);
    expect(navigation.navigate).toHaveBeenCalledOnce();
    model.choose('live');
    expect(navigation.focusScreen).toHaveBeenCalledOnce();
  });

  it('a tab on a sub-screen of its section goes back to the section’s own screen', () => {
    const { model, navigation } = setup('live');
    navigation.path.set('/live/c/7');
    model.choose('live');
    expect(navigation.navigate).toHaveBeenCalledWith('/live');
  });

  it('Down on a tab not selected yet selects it now; on the selected tab it is the engine’s', () => {
    const { model, navigation } = setup();
    expect(model.enter('home')).toBe(false);
    expect(model.enter('movies')).toBe(true);
    expect(navigation.navigate).toHaveBeenCalledWith('/movies');
  });
});

describe('the slide (05 §3.2)', () => {
  it('collapses while the top screen’s list is past its first line and the focus is not in the header', () => {
    const { focused, focusTab, model } = setup();
    focused.set({ id: 's1/list', index: 12 });
    model.scrolled('s1', true);
    expect(model.collapsed.get()).toBe(true);
    focusTab('home');
    expect(model.collapsed.get()).toBe(false);
    focused.set({ id: 's1/list', index: 12 });
    expect(model.collapsed.get()).toBe(true);
    model.scrolled('s1', false);
    expect(model.collapsed.get()).toBe(false);
  });

  it('only the top screen counts, and a new screen starts with the header shown', () => {
    const { model, screen } = setup();
    model.scrolled('s0', true);
    expect(model.collapsed.get()).toBe(false);
    model.scrolled('s1', true);
    expect(model.collapsed.get()).toBe(true);
    screen.set({ status: 'ready', key: 2 });
    expect(model.collapsed.get()).toBe(false);
    screen.set({ status: 'ready', key: 2 });
    model.scrolled('s2', true);
    expect(model.collapsed.get()).toBe(true);
  });
});
