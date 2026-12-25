// The header's state (UI-07; 05 UX-5, §3.2, §5.4): framework-free, so its rules are tested without
// a view. It follows the navigation's section (the selected tab), selects a tab 350 ms after the
// focus lands on it (keys or the LG pointer) and keeps the focus there, moves into the content at
// once on OK or Down, ticks the clock each minute, and slides the header away in TV mode while the
// screen's list is past its first line and the focus isn't in the header.
import { derived, writable } from '@salon/core/app';
import type { Clock, ReadableStore, Unsubscribe } from '@salon/core/ports';
import type { FocusEngine, FocusSource } from '@salon/focus';
import { screenScope, type NavigationController } from '../navigation.ts';
import type {
  HeaderAccountsView,
  HeaderAccountView,
  HeaderControl,
  HeaderOptions,
  TopSection,
} from '../types.ts';
import { SEARCH_SECTION, sectionDef, TOP_SECTIONS } from './sections.ts';

/** The header's focus scope: its IDs are `header/…`, apart from every screen's (`s<n>/…`). On touch, the title's line. */
export const HEADER_SCOPE = 'header';

/** The table's on touch (UI-13c): the tabs and the slot, under every screen. */
export const TABLE_SCOPE = 'table';

/**
 * The scope of the banner under the header at the top of Home ("Update available", CORE-13; 05
 * §4.5), between the header's and the screen's: Up from Home's first row reaches it, Up again the
 * tabs (05 §5.4). The focus there keeps the header in view, as the header's own does.
 */
export const BANNER_SCOPE = 'banner';

/** Tabs select on focus after this pause (05 UX-5, UX-7), so a fast walk across them loads nothing. */
export const SELECT_DELAY_MS = 350;

const MINUTE_MS = 60_000;

/** A tab's local focus ID. */
export const tabId = (section: TopSection): string => `tab.${section}`;

/** The section of a focused position, when it is one of the header's tabs or of the table's. */
export function tabOf(id: string | undefined): TopSection | undefined {
  const [scope, name] = id?.split('/tab.') ?? [];
  if (scope !== HEADER_SCOPE && scope !== TABLE_SCOPE) return undefined;
  return [...TOP_SECTIONS, SEARCH_SECTION].find((section) => section.id === name)?.id;
}

const inScope = (id: string, scope: string): boolean => id === scope || id.startsWith(`${scope}/`);

/** In the header, or in the banner under it: TV keeps both in view (05 §3.2). */
const inHeader = (id: string | undefined): boolean =>
  id !== undefined && (inScope(id, HEADER_SCOPE) || inScope(id, BANNER_SCOPE));

export interface HeaderModelOptions extends HeaderOptions {
  /** Search has a screen (`hasSearch`, US-37): the laptop's line and the table show its tab. */
  readonly search?: boolean;
  readonly clock: Clock;
  readonly engine: Pick<FocusEngine, 'focused'>;
  readonly navigation: Pick<
    NavigationController,
    'section' | 'path' | 'screen' | 'navigate' | 'focusScreen'
  >;
}

export interface HeaderModel extends HeaderControl {
  /** The selected tab: the top screen's section; null hides the header (Welcome, a detail page, the player). */
  readonly section: ReadableStore<TopSection | null>;
  /** Search has a tab, on the laptop and on touch (US-37). */
  readonly search: boolean;
  /** The clock's time, epoch ms, renewed as each minute starts. */
  readonly now: ReadableStore<number>;
  readonly account: ReadableStore<HeaderAccountView | null>;
  /** The view the chip names with two or more saved accounts (US-69); null with one. */
  readonly several: ReadableStore<HeaderAccountsView | null>;
  /** TV: both lines slid up out of view (05 §3.2). The view ignores it in the other modes. */
  readonly collapsed: ReadableStore<boolean>;
  /** A tab got the focus: by keys or the pointer, it is selected after 350 ms unless the focus moves on. */
  focused(section: TopSection, source: FocusSource): void;
  /**
   * OK, a click or a tap on a tab (05 §5.4: "OK selects at once and moves into the content"). On
   * the section already open: back to its own screen (a tap on the current tab closes its
   * sub-screens, 05 §5.2), or into its content.
   */
  choose(section: TopSection): void;
  /**
   * The key that leads into the screen, on a tab not selected yet: it is selected now and the focus
   * goes into it. True when it did.
   */
  enter(section: TopSection): boolean;
  /** Stops the clock and the pending selection; drops the subscriptions. */
  dispose(): void;
}

export function createHeaderModel(options: HeaderModelOptions): HeaderModel {
  const { clock, engine, navigation } = options;

  // The clock: one timer, set to the next minute's start (the Clock port has no interval).
  const now = writable(clock.now());
  let stopClock: Unsubscribe = () => undefined;
  const tick = (): void => {
    const at = clock.now();
    now.set(at);
    stopClock = clock.after(MINUTE_MS - (at % MINUTE_MS), tick);
  };
  tick();

  // Select on focus.
  let pending: { readonly section: TopSection; readonly cancel: Unsubscribe } | undefined;
  const cancel = (): void => {
    pending?.cancel();
    pending = undefined;
  };
  const stopFocus = engine.focused.subscribe((target) => {
    if (pending !== undefined && tabOf(target?.id) !== pending.section) cancel();
  });

  const choose = (section: TopSection): void => {
    cancel();
    const { path } = sectionDef(section);
    if (navigation.path.get() === path) navigation.focusScreen();
    else navigation.navigate(path);
  };

  // The slide: a screen's list reports leaving its first line; the top screen's report counts.
  const scrolled = writable(false);
  let shownKey = navigation.screen.get().key;
  const stopScreen = navigation.screen.subscribe((state) => {
    if (state.key === shownKey) return;
    shownKey = state.key;
    scrolled.set(false);
  });
  const focusInHeader = derived([engine.focused], ([target]) => inHeader(target?.id));
  const collapsed = derived(
    [scrolled, focusInHeader],
    ([isScrolled, inside]) => isScrolled && !inside,
  );

  return {
    section: navigation.section,
    search: options.search === true,
    now,
    account: options.account.active,
    several: options.account.several ?? writable(null),
    collapsed,

    focused(section, source) {
      cancel();
      if (source !== 'keys' && source !== 'pointer') return;
      if (navigation.section.get() === section) return;
      const { path } = sectionDef(section);
      pending = {
        section,
        cancel: clock.after(SELECT_DELAY_MS, () => {
          pending = undefined;
          navigation.navigate(path, { keepFocus: true });
        }),
      };
    },

    choose,

    enter(section) {
      if (navigation.section.get() === section) return false;
      choose(section);
      return true;
    },

    scrolled(scope, value) {
      if (scope === screenScope(navigation.screen.get().key)) scrolled.set(value);
    },

    dispose() {
      cancel();
      stopClock();
      stopFocus();
      stopScreen();
    },
  };
}
