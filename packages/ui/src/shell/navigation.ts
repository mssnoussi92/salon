// The navigation stack and lazy screens (UI-01; ADR-0006 §4; 03 §3.5, §3.6; 05 §5.2, §5.5).
// Framework-free: it owns the stack, loads each route's chunk once, keeps one live screen model
// (the top one; a covered screen keeps its snapshot and focus) and mirrors the top into the address
// bar. The shell's view renders `screen` and reports when the screen is in the document.
import { writable } from '@salon/core/app';
import type { ReadableStore } from '@salon/core/ports';
import type { ComponentType } from 'preact';
import { sectionDef } from './header/sections.ts';
import { createRouteTable, type RouteMatch } from './router.ts';
import type { StageSpec } from './stage/types.ts';
import type {
  AddressBar,
  AppContext,
  FocusKeeper,
  Navigation,
  RouteDef,
  NavigateOptions,
  ScreenModel,
  ScreenModule,
  ScreenProps,
  TopSection,
  TouchLight,
} from './types.ts';

/** Focus memory keeps the 30 most recent screens (05 §5.5); a deeper stack drops the oldest above the bottom. */
export const MAX_DEPTH = 30;

/**
 * The focus scope of a navigation entry (packages/focus/DESIGN.md §3, §9): its screen's
 * `FocusScope`, so focus IDs never collide between screens and `snapshot`/`forget` work per entry.
 */
export function screenScope(key: number): string {
  return `s${String(key)}`;
}

/** What the shell renders for the top entry. `key` changes with every entry, so views remount. */
type ScreenState =
  | { readonly status: 'loading'; readonly key: number }
  | {
      readonly status: 'ready';
      readonly key: number;
      readonly View: ComponentType<ScreenProps<ScreenModel>>;
      readonly model: ScreenModel;
    }
  | {
      readonly status: 'failed';
      readonly key: number;
      /**
       * Its chunk didn't load and another build is deployed (CORE-13): the panel offers Reload
       * now instead of Try again, which would only fail again.
       */
      readonly updated: boolean;
    };

export interface NavigationController extends Navigation {
  readonly screen: ReadableStore<ScreenState>;
  /** The top entry's header section (UI-07); null when its route has none (Welcome, a detail page, the player). */
  readonly section: ReadableStore<TopSection | null>;
  /** The top entry's place of the lamp on touch (UI-13c); null when its route names none. */
  readonly touchLight: ReadableStore<TouchLight | null>;
  /** The top entry's stage (UI-13b), known before its chunk is there; null when its route names none. */
  readonly stage: ReadableStore<StageSpec | null>;
  /** Opens the first screen: the address bar's route over the bottom entry, else the bottom entry. */
  start(): void;
  /** The view calls it once the screen's container is in the document: the screen gets the focus. */
  screenShown(key: number, container: HTMLElement): void;
  /** Moves the focus into the screen (the last dialog closed and its opener is gone). */
  focusScreen(): void;
  /** Writes the top entry into the address bar again (after a Back the input source handled). */
  mirror(): void;
  /** Loads a screen whose chunk or model failed again (its "Try again"). */
  retry(): void;
  /** Disposes the live model (the shell unmounts). */
  stop(): void;
}

export interface NavigationOptions {
  readonly routes: readonly RouteDef[];
  /** The first bottom entry: `/home` (`/welcome` with no account, US-01). */
  readonly root: string;
  /**
   * What stands around a screen and comes in a chunk of its own (touch's, UI-13c; the laptop's,
   * UI-13b): asked for with the screen's, which waits for it, so nothing moves when it comes.
   */
  readonly around?: () => Promise<unknown> | undefined;
  readonly address: AddressBar;
  readonly focus: FocusKeeper;
  /** The context models are created with (built after the navigation, so it's read lazily). */
  readonly context: () => AppContext;
  /** Closes the dialogs before the screen changes; returns the focus the screen had under them. */
  readonly dismissDialogs: () => { readonly focus: unknown } | undefined;
  /** True while a dialog holds the focus. */
  readonly hasDialog: () => boolean;
  /** A chunk that didn't load or a model that threw (logged once the Logger exists, CORE-03). */
  readonly onError?: (error: unknown) => void;
  /**
   * A screen's chunk didn't load: true when another build is deployed (CORE-13's
   * `chunkFailed`, which answers within 5 s and never rejects). The screen stays loading until it
   * answers, so the panel shows once, with the right action.
   */
  readonly recover?: () => Promise<boolean>;
  /**
   * Where a route opens instead, asked each time one is about to show, on Back too: one naming an
   * account that is gone, or that the view can't show (US-69; account-routes.ts). Null: as it is.
   */
  readonly redirect?: (match: RouteMatch) => string | null;
}

interface Entry {
  readonly key: number;
  readonly match: RouteMatch;
  /** Saved when another screen opened on top; given back when Back returns here. */
  snapshot?: unknown;
  focus?: unknown;
  /** What the screen says it shows (`locate`), in the address bar in place of its route's path. */
  address?: string | null;
  /** Opened with `keepFocus` (a tab selected on focus): it doesn't take the focus when it shows. */
  keepFocus?: boolean;
}

export function createNavigation(options: NavigationOptions): NavigationController {
  const table = createRouteTable(options.routes);
  const rootMatch = table.match(options.root);
  if (rootMatch === null) throw new Error(`No route for the root path "${options.root}"`);

  let nextKey = 0;
  const entryFor = (match: RouteMatch): Entry => {
    nextKey += 1;
    return { key: nextKey, match };
  };

  let stack: readonly Entry[] = [];
  /** The top entry the screen store describes, its live model and the screen's container. */
  let shown: Entry | undefined;
  let model: ScreenModel | undefined;
  let container: HTMLElement | undefined;
  /** Chunks already loaded render at once (Back); one load per route at a time. */
  const loaded = new Map<RouteDef, ScreenModule>();
  const loading = new Map<RouteDef, Promise<ScreenModule>>();

  const screen = writable<ScreenState>({ status: 'loading', key: 0 });
  const depth = writable(0);
  const path = writable('');
  const section = writable<TopSection | null>(null);
  const touchLight = writable<TouchLight | null>(null);
  const stage = writable<StageSpec | null>(null);
  const top = (): Entry | undefined => stack[stack.length - 1];

  function load(route: RouteDef): Promise<ScreenModule> {
    let pending = loading.get(route);
    if (pending === undefined) {
      pending = Promise.all([route.load(options.context()), options.around?.()]).then(
        ([module]) => {
          loaded.set(route, module);
          loading.delete(route);
          return module;
        },
        (error: unknown) => {
          loading.delete(route); // the next try loads again
          throw error;
        },
      );
      loading.set(route, pending);
    }
    return pending;
  }

  /** `chunk`: the route's chunk didn't load, which a deploy can explain (CORE-13). */
  function fail(entry: Entry, error: unknown, chunk = false): void {
    if (shown !== entry || model !== undefined) return; // a screen the user has already left
    options.onError?.(error);
    const { recover } = options;
    if (!chunk || recover === undefined) {
      screen.set({ status: 'failed', key: entry.key, updated: false });
      return;
    }
    void recover()
      .catch(() => false)
      .then((updated) => {
        if (shown === entry && model === undefined) {
          screen.set({ status: 'failed', key: entry.key, updated });
        }
      });
  }

  function materialise(entry: Entry, module: ScreenModule): void {
    let created: ScreenModel | undefined;
    try {
      created = module.createModel(options.context(), entry.match.params);
      if (entry.snapshot !== undefined) created.restore?.(entry.snapshot);
    } catch (error) {
      created?.dispose();
      fail(entry, error);
      return;
    }
    // createModel may have navigated (a redirect): then this screen is no longer wanted.
    if (shown !== entry) {
      created.dispose();
      return;
    }
    model = created;
    screen.set({ status: 'ready', key: entry.key, View: module.View, model: created });
  }

  function enter(entry: Entry): void {
    shown = entry;
    const { route } = entry.match;
    const module = route.stale?.(options.context()) === true ? undefined : loaded.get(route);
    if (module !== undefined) {
      materialise(entry, module);
      return;
    }
    screen.set({ status: 'loading', key: entry.key });
    void load(route).then(
      (m) => {
        if (shown === entry && model === undefined) materialise(entry, m);
      },
      (error: unknown) => fail(entry, error, true),
    );
  }

  /** The top screen goes; `keep`: it stays on the stack, so save what Back needs. */
  function leave(keep: boolean): void {
    const dialogs = options.dismissDialogs();
    const entry = shown;
    if (entry === undefined) return;
    if (keep && model !== undefined) {
      entry.snapshot = model.snapshot?.();
      entry.focus =
        dialogs === undefined ? options.focus.save(screenScope(entry.key)) : dialogs.focus;
    }
    const gone = model;
    shown = undefined;
    model = undefined;
    gone?.dispose();
  }

  function mirror(): void {
    const entry = top();
    if (entry === undefined) return;
    options.address.write(`#${entry.address ?? entry.match.path}`);
    path.set(entry.match.path);
  }

  function commit(next: readonly Entry[], navigateOptions?: NavigateOptions): void {
    const target = next[next.length - 1];
    if (target === undefined) return;
    target.keepFocus = navigateOptions?.keepFocus === true;
    leave(shown !== undefined && next.includes(shown));
    const before = stack;
    stack = next.length > MAX_DEPTH ? [next[0] ?? target, ...next.slice(1 - MAX_DEPTH)] : next;
    // An entry that left the stack never comes back: its focus memory goes (05 §5.5).
    for (const entry of before) {
      if (!stack.includes(entry)) options.focus.forget?.(screenScope(entry.key));
    }
    depth.set(stack.length);
    section.set(target.match.route.section ?? null);
    touchLight.set(target.match.route.touchLight ?? null);
    stage.set(target.match.route.stage ?? null);
    mirror();
    enter(target);
  }

  /** The route `match` opens (NavigationOptions.redirect): its own, or the one in its place. */
  function resolved(match: RouteMatch): RouteMatch {
    const elsewhere = options.redirect?.(match) ?? null;
    return elsewhere === null ? match : (table.match(elsewhere) ?? match);
  }

  return {
    screen,
    depth,
    path,
    section,
    touchLight,
    stage,

    start() {
      let first = table.match(options.address.read());
      const reload = first?.route.reload;
      if (first !== null && reload !== undefined) first = table.match(reload(first.params));
      if (first !== null) first = resolved(first);
      const bottom = entryFor(rootMatch);
      commit(
        first === null || first.path === rootMatch.path ? [bottom] : [bottom, entryFor(first)],
      );
    },

    navigate(target, navigateOptions) {
      const asked = table.match(target);
      if (asked === null) return false;
      const match = resolved(asked);
      const current = top();
      if (current === undefined) return false; // not started
      if (current.match.path === match.path) return true;
      const bottom = stack[0] ?? current;
      if (match.route.topLevel === true) {
        commit(
          match.path === bottom.match.path ? [bottom] : [bottom, entryFor(match)],
          navigateOptions,
        );
      } else if (navigateOptions?.replace === true) {
        commit([...stack.slice(0, -1), entryFor(match)], navigateOptions);
      } else {
        commit([...stack, entryFor(match)], navigateOptions);
      }
      return true;
    },

    back() {
      const below = stack[stack.length - 2];
      const bottom = stack[0];
      if (below === undefined || bottom === undefined) return false;
      const match = resolved(below.match);
      const under = stack.slice(0, -2);
      if (match === below.match) commit([...under, below]);
      else if (match.path === bottom.match.path) commit([bottom]);
      else commit([...under, entryFor(match)]);
      return true;
    },

    locate(target) {
      const entry = top();
      if (entry === undefined || (entry.address ?? null) === target) return;
      entry.address = target;
      mirror();
    },

    reset(target) {
      const match = table.match(target);
      if (match === null) return false;
      commit([entryFor(match)]);
      return true;
    },

    reopen() {
      const current = top();
      const bottom = stack[0];
      if (current === undefined || bottom === undefined) return;
      const { section: within } = current.match.route;
      const again =
        (within === undefined ? null : table.match(sectionDef(within).path)) ?? current.match;
      // The live model first: what it keeps for the next visit as it goes is dropped with the rest.
      leave(false);
      for (const route of options.routes) route.forget?.();
      commit(
        again.path === bottom.match.path
          ? [entryFor(bottom.match)]
          : [entryFor(bottom.match), entryFor(again)],
      );
    },

    screenShown(key, element) {
      if (shown?.key !== key) return;
      container = element;
      if (options.hasDialog()) return; // the dialog keeps the focus
      const saved = model === undefined ? undefined : shown.focus;
      if (model !== undefined) shown.focus = undefined;
      // A tab selected on focus keeps the focus (05 UX-5): the screen gets its memory back only.
      const keep = shown.keepFocus === true;
      shown.keepFocus = false;
      if (saved !== undefined && options.focus.restore(saved, { memoryOnly: keep })) return;
      if (!keep) options.focus.enter(element);
    },

    focusScreen() {
      if (container?.isConnected === true) options.focus.enter(container);
    },

    mirror,

    retry() {
      if (shown !== undefined && screen.get().status === 'failed') enter(shown);
    },

    stop() {
      leave(false);
    },
  };
}
