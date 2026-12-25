import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createNavigation,
  MAX_DEPTH,
  screenScope,
  type NavigationController,
} from './navigation.ts';
import type { RouteMatch } from './router.ts';
import type {
  AppContext,
  FocusKeeper,
  RouteDef,
  RouteParams,
  ScreenModel,
  ScreenModule,
} from './types.ts';

/** Lets every pending promise settle (a chunk load is a few promise hops). */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

class TestModel implements ScreenModel {
  static made: TestModel[] = [];
  disposed = false;
  restored: unknown = undefined;
  readonly name: string;
  readonly params: RouteParams;

  constructor(name: string, params: RouteParams) {
    this.name = name;
    this.params = params;
    TestModel.made.push(this);
  }
  dispose(): void {
    this.disposed = true;
  }
  snapshot(): unknown {
    return `snapshot of ${this.name} ${JSON.stringify(this.params)}`;
  }
  restore(saved: unknown): void {
    this.restored = saved;
  }
}

const View = () => null;
const screenOf = (name: string): ScreenModule => ({
  createModel: (_ctx, params) => new TestModel(name, params),
  View,
});
const loaded = (name: string) => vi.fn(() => Promise.resolve(screenOf(name)));

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface Setup {
  readonly nav: NavigationController;
  readonly writes: string[];
  readonly focusLog: string[];
  /** The scope each `save` was given (UI-07: the leaving screen's). */
  readonly savedScopes: (string | undefined)[];
  readonly routes: Record<string, RouteDef>;
  dialogFocus: { readonly focus: unknown } | undefined;
  hasDialog: boolean;
  restorable: boolean;
  readonly onError: ReturnType<typeof vi.fn>;
}

function setup(
  hash = '',
  extra: readonly RouteDef[] = [],
  redirect?: (match: RouteMatch) => string | null,
): Setup {
  const routes: Record<string, RouteDef> = {
    home: { pattern: '/home', topLevel: true, load: loaded('home') },
    movies: { pattern: '/movies', topLevel: true, load: loaded('movies') },
    live: { pattern: '/live', topLevel: true, load: loaded('live') },
    category: { pattern: '/movies/c/:catId', load: loaded('category') },
    movie: { pattern: '/movie/:id', load: loaded('movie') },
    play: {
      pattern: '/play/:kind/:id',
      load: loaded('player'),
      reload: (params) => `/movie/${params['id'] ?? ''}`,
    },
  };
  let saves = 0;
  const focus: FocusKeeper = {
    save(scope) {
      saves += 1;
      s.savedScopes.push(scope);
      s.focusLog.push(`save ${String(saves)}`);
      return `focus ${String(saves)}`;
    },
    restore(saved, options) {
      if (options?.memoryOnly === true) {
        s.focusLog.push(`memory ${String(saved)}`);
        return false;
      }
      s.focusLog.push(`restore ${String(saved)}`);
      return s.restorable;
    },
    enter(container) {
      s.focusLog.push(`enter ${container.id}`);
    },
  };
  const onError = vi.fn();
  const nav = createNavigation({
    routes: [...Object.values(routes), ...extra],
    root: '/home',
    address: { read: () => hash, write: (h) => s.writes.push(h) },
    focus,
    context: () => ({ navigation: nav }) as unknown as AppContext,
    dismissDialogs: () => s.dialogFocus,
    hasDialog: () => s.hasDialog,
    onError,
    ...(redirect === undefined ? {} : { redirect }),
  });
  const s: Setup = {
    nav,
    writes: [],
    focusLog: [],
    savedScopes: [],
    routes,
    dialogFocus: undefined,
    hasDialog: false,
    restorable: true,
    onError,
  };
  return s;
}

function shownModel(nav: NavigationController): TestModel {
  const state = nav.screen.get();
  if (state.status !== 'ready') throw new Error(`the screen is ${state.status}`);
  return state.model as TestModel;
}

function container(id: string): HTMLElement {
  const element = document.createElement('main');
  element.id = id;
  return element;
}

beforeEach(() => {
  TestModel.made = [];
});

describe('start', () => {
  it.each(['', '#', '#/home', '#/nope'])(
    'opens the root for the address %j and writes it back',
    async (hash) => {
      const { nav, writes } = setup(hash);
      nav.start();
      expect(nav.depth.get()).toBe(1);
      expect(nav.path.get()).toBe('/home');
      expect(writes).toEqual(['#/home']);
      expect(nav.screen.get().status).toBe('loading');
      await flush();
      expect(shownModel(nav).name).toBe('home');
    },
  );

  it('opens a reloaded screen over the root, so Back reaches Home (05 §5.2 rule 9)', async () => {
    const { nav } = setup('#/movie/42');
    nav.start();
    expect(nav.depth.get()).toBe(2);
    await flush();
    expect(shownModel(nav).params).toEqual({ id: '42' });
    expect(nav.back()).toBe(true);
    await flush();
    expect(shownModel(nav).name).toBe('home');
    expect(nav.back()).toBe(false);
  });

  it("follows a route's reload hook: the player reopens its detail page (03 §3.6)", () => {
    const { nav, writes } = setup('#/play/movie/7');
    nav.start();
    expect(nav.path.get()).toBe('/movie/7');
    expect(writes).toEqual(['#/movie/7']);
  });

  it('refuses a root with no route, and navigates nowhere before it starts', () => {
    const { nav } = setup();
    expect(nav.navigate('/movies')).toBe(false);
    expect(() =>
      createNavigation({
        routes: [],
        root: '/home',
        address: { read: () => '', write: () => undefined },
        focus: { save: () => undefined, restore: () => false, enter: () => undefined },
        context: () => ({}) as AppContext,
        dismissDialogs: () => undefined,
        hasDialog: () => false,
      }),
    ).toThrow(/No route for the root path/);
  });
});

describe('the stack', () => {
  it('covers the top: its snapshot and focus are kept, its model disposed; Back gives them back', async () => {
    const s = setup();
    const { nav } = s;
    nav.start();
    await flush();
    const home = shownModel(nav);
    expect(nav.navigate('/movie/1')).toBe(true);
    expect(home.disposed).toBe(true);
    expect(s.focusLog).toEqual(['save 1']);
    expect(nav.depth.get()).toBe(2);
    expect(s.writes[s.writes.length - 1]).toBe('#/movie/1');
    await flush();
    const movie = shownModel(nav);
    expect(movie.params).toEqual({ id: '1' });

    expect(nav.back()).toBe(true);
    expect(movie.disposed).toBe(true);
    // The home chunk is loaded already: the screen is back at once, with its snapshot.
    const again = shownModel(nav);
    expect(again).not.toBe(home);
    expect(again.restored).toBe('snapshot of home {}');
    nav.screenShown(nav.screen.get().key, container('screen'));
    expect(s.focusLog).toEqual(['save 1', 'restore focus 1']);
    expect(s.writes[s.writes.length - 1]).toBe('#/home');
  });

  it('replace swaps the top without keeping it', async () => {
    const { nav } = setup();
    nav.start();
    nav.navigate('/movie/1');
    await flush();
    const first = shownModel(nav);
    nav.navigate('/movie/2', { replace: true });
    expect(first.disposed).toBe(true);
    expect(nav.depth.get()).toBe(2);
    expect(shownModel(nav).params).toEqual({ id: '2' });
    nav.back();
    expect(nav.path.get()).toBe('/home');
  });

  it('a top-level section replaces everything above the bottom (UX-6); Home brings the bottom back', async () => {
    const { nav } = setup();
    nav.start();
    await flush();
    nav.navigate('/movies');
    nav.navigate('/movies/c/3');
    nav.navigate('/live');
    expect(nav.depth.get()).toBe(2);
    expect(nav.path.get()).toBe('/live');
    await flush();
    nav.navigate('/home');
    expect(nav.depth.get()).toBe(1);
    expect(shownModel(nav).restored).toBe('snapshot of home {}');
  });

  it("the top's own path changes nothing; an unknown path returns false", async () => {
    const { nav } = setup();
    nav.start();
    await flush();
    const made = TestModel.made.length;
    expect(nav.navigate('#/home')).toBe(true);
    expect(nav.navigate('/nowhere')).toBe(false);
    expect(TestModel.made.length).toBe(made);
    expect(nav.depth.get()).toBe(1);
  });

  it('reset starts a new stack', () => {
    const { nav } = setup();
    nav.start();
    nav.navigate('/movies');
    nav.navigate('/movies/c/3');
    expect(nav.reset('/movie/9')).toBe(true);
    expect(nav.depth.get()).toBe(1);
    expect(nav.path.get()).toBe('/movie/9');
    expect(nav.back()).toBe(false);
    expect(nav.reset('/nowhere')).toBe(false);
  });

  it(`keeps the ${String(MAX_DEPTH)} most recent screens, always with the bottom one (05 §5.5)`, () => {
    const { nav } = setup();
    nav.start();
    for (let i = 1; i <= 40; i += 1) nav.navigate(`/movie/${String(i)}`);
    expect(nav.depth.get()).toBe(MAX_DEPTH);
    expect(nav.path.get()).toBe('/movie/40');
    for (let i = 1; i < MAX_DEPTH; i += 1) nav.back();
    expect(nav.path.get()).toBe('/home');
  });

  it('stop disposes the live model', async () => {
    const { nav } = setup();
    nav.start();
    await flush();
    const home = shownModel(nav);
    nav.stop();
    expect(home.disposed).toBe(true);
  });
});

describe('reopen: the accounts’ view changed under the section (US-69; ADR-0020 §9.8)', () => {
  const forgets = () => {
    const order: string[] = [];
    const films: RouteDef = {
      pattern: '/films',
      topLevel: true,
      section: 'movies',
      load: loaded('films'),
      forget: () => order.push('films'),
    };
    const inside: RouteDef = {
      pattern: '/films/c/:catId',
      section: 'movies',
      load: loaded('films'),
    };
    const live: RouteDef = {
      pattern: '/tv',
      topLevel: true,
      load: loaded('tv'),
      forget: () => order.push('tv'),
    };
    return { order, extra: [films, inside, live] };
  };

  it('Home: a new screen on a new entry, nothing restored; every feature forgets its last visit', async () => {
    const { order, extra } = forgets();
    const s = setup('', extra);
    s.nav.start();
    await flush();
    const before = shownModel(s.nav);
    const { key } = s.nav.screen.get();
    s.nav.reopen();
    expect(before.disposed).toBe(true);
    expect(order).toEqual(['films', 'tv']);
    expect(s.nav.screen.get().key).not.toBe(key);
    expect(s.nav.depth.get()).toBe(1);
    expect(shownModel(s.nav).restored).toBeUndefined();
    // The focus goes to the first item, not to what was saved.
    s.nav.screenShown(s.nav.screen.get().key, container('screen'));
    expect(s.focusLog[s.focusLog.length - 1]).toBe('enter screen');
  });

  it('above Home: the screen’s own path again over a new Home; Back restores nothing of it', async () => {
    const s = setup();
    s.nav.start();
    s.nav.navigate('/movies');
    await flush();
    s.nav.reopen();
    expect(s.nav.path.get()).toBe('/movies');
    expect(s.nav.depth.get()).toBe(2);
    expect(shownModel(s.nav).restored).toBeUndefined();
    s.nav.back();
    await flush();
    expect(s.nav.path.get()).toBe('/home');
    expect(shownModel(s.nav).restored).toBeUndefined();
  });

  it('nothing before the start', () => {
    const { nav } = setup();
    nav.reopen();
    expect(nav.depth.get()).toBe(0);
  });

  it('a category’s screen opens its section’s own (another account’s rail may not have it)', async () => {
    const movies: RouteDef = {
      pattern: '/movies/x/:id',
      section: 'movies',
      load: loaded('category'),
    };
    const s = setup('', [movies]);
    s.nav.start();
    s.nav.navigate('/movies');
    s.nav.navigate('/movies/x/3');
    await flush();
    s.nav.reopen();
    expect(s.nav.path.get()).toBe('/movies');
    expect(s.nav.depth.get()).toBe(2);
  });
});

describe('locate: what the top screen shows now, in the address (US-69; ADR-0020 §12.2)', () => {
  it('writes the address alone: the screen, the stack and the path stay', async () => {
    const s = setup();
    s.nav.start();
    s.nav.navigate('/movies');
    await flush();
    const model = shownModel(s.nav);
    s.nav.locate('/movies/c/7?acc=b');
    s.nav.locate('/movies/c/7?acc=b');
    expect(s.writes).toEqual(['#/home', '#/movies', '#/movies/c/7?acc=b']);
    expect(shownModel(s.nav)).toBe(model);
    expect(s.nav.path.get()).toBe('/movies');
    // null: the route's own again.
    s.nav.locate(null);
    expect(s.writes).toEqual(['#/home', '#/movies', '#/movies/c/7?acc=b', '#/movies']);
  });

  it('Back and the mirror write it again; another screen has its own address', async () => {
    const s = setup();
    s.nav.start();
    s.nav.navigate('/movies');
    await flush();
    s.nav.locate('/movies/c/7');
    s.nav.navigate('/movie/1');
    await flush();
    expect(s.writes.pop()).toBe('#/movie/1');
    s.nav.back();
    await flush();
    expect(s.writes.pop()).toBe('#/movies/c/7');
    s.nav.mirror();
    expect(s.writes.pop()).toBe('#/movies/c/7');
    // The section opened again starts at its own.
    s.nav.navigate('/live');
    s.nav.navigate('/movies');
    expect(s.writes.pop()).toBe('#/movies');
  });

  it('nothing before the start', () => {
    const s = setup();
    s.nav.locate('/movies/c/7');
    expect(s.writes).toEqual([]);
  });
});

describe('redirect: a route that can’t show opens another (US-69; ADR-0020 §12.2)', () => {
  it('asked on navigate, on Back and for the address', async () => {
    const gone = new Set<string>();
    const redirect = (match: RouteMatch) => (gone.has(match.params['acc'] ?? '') ? '/home' : null);
    const s = setup('', [], redirect);
    s.nav.start();
    s.nav.navigate('/movie/1?acc=b');
    s.nav.navigate('/movie/2');
    await flush();
    expect(s.nav.depth.get()).toBe(3);
    gone.add('b');
    // Back to an account removed meanwhile: Home, the bottom entry, with its snapshot.
    s.nav.back();
    await flush();
    expect(s.nav.path.get()).toBe('/home');
    expect(s.nav.depth.get()).toBe(1);
    expect(s.nav.navigate('/movie/1?acc=b')).toBe(true);
    expect(s.nav.path.get()).toBe('/home');

    const loadedAt = setup('#/movie/1?acc=b', [], redirect);
    loadedAt.nav.start();
    expect(loadedAt.nav.path.get()).toBe('/home');
    expect(loadedAt.nav.depth.get()).toBe(1);
  });

  it('a Back that opens another section’s screen keeps the bottom under it', async () => {
    let off = false;
    const s = setup('', [], (match) =>
      off && match.params['catId'] !== undefined ? '/movies' : null,
    );
    s.nav.start();
    s.nav.navigate('/movies/c/3');
    s.nav.navigate('/movie/2');
    await flush();
    off = true;
    s.nav.back();
    expect(s.nav.path.get()).toBe('/movies');
    expect(s.nav.depth.get()).toBe(2);
  });
});

describe('lazy screens', () => {
  it('a screen gone stale loads again at its next opening (the player’s other sources)', async () => {
    let stale = false;
    const load = vi.fn(() => Promise.resolve(screenOf('stale')));
    const s = setup('', [{ pattern: '/stale', load, stale: () => stale }]);
    s.nav.start();
    s.nav.navigate('/stale');
    await flush();
    s.nav.back();
    s.nav.navigate('/stale');
    expect(load).toHaveBeenCalledTimes(1);
    s.nav.back();
    stale = true;
    s.nav.navigate('/stale');
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(shownModel(s.nav).name).toBe('stale');
  });

  it('loads each chunk once and shows a loaded screen at once', async () => {
    const { nav, routes } = setup();
    nav.start();
    nav.navigate('/movie/1');
    await flush();
    nav.back();
    nav.navigate('/movie/2');
    expect(routes['movie']?.load).toHaveBeenCalledTimes(1);
    expect(shownModel(nav).params).toEqual({ id: '2' });
  });

  it('a chunk that arrives for a screen already left makes no model', async () => {
    const slow = deferred<ScreenModule>();
    const { nav } = setup('', [{ pattern: '/slow', load: () => slow.promise }]);
    nav.start();
    nav.navigate('/slow');
    expect(nav.screen.get().status).toBe('loading');
    nav.back();
    slow.resolve(screenOf('slow'));
    await flush();
    expect(TestModel.made.map((m) => m.name)).toEqual(['home']);
    expect(shownModel(nav).name).toBe('home');
  });

  it('a chunk that fails shows the failed state, reports, and loads again on retry', async () => {
    const error = new Error('chunk failed');
    const load = vi
      .fn<() => Promise<ScreenModule>>()
      .mockRejectedValueOnce(error)
      .mockResolvedValue(screenOf('flaky'));
    const s = setup('', [{ pattern: '/flaky', load }]);
    s.nav.start();
    s.nav.navigate('/flaky');
    await flush();
    expect(s.nav.screen.get().status).toBe('failed');
    expect(s.onError).toHaveBeenCalledWith(error);
    s.nav.retry();
    expect(s.nav.screen.get().status).toBe('loading');
    await flush();
    expect(shownModel(s.nav).name).toBe('flaky');
    s.nav.retry(); // not failed: nothing happens
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a chunk that fails after the user left only stays quiet', async () => {
    const late = deferred<ScreenModule>();
    const s = setup('', [{ pattern: '/late', load: () => late.promise }]);
    s.nav.start();
    s.nav.navigate('/late');
    s.nav.back();
    late.reject(new Error('gone'));
    await flush();
    expect(s.onError).not.toHaveBeenCalled();
    expect(shownModel(s.nav).name).toBe('home');
  });

  it('a model that throws shows the failed state', async () => {
    const error = new Error('model failed');
    const broken: ScreenModule = {
      createModel: () => {
        throw error;
      },
      View,
    };
    const s = setup('', [{ pattern: '/broken', load: () => Promise.resolve(broken) }]);
    s.nav.start();
    s.nav.navigate('/broken');
    await flush();
    expect(s.nav.screen.get().status).toBe('failed');
    expect(s.onError).toHaveBeenCalledWith(error);
  });

  it('a model that navigates while it is created is dropped (a redirect)', async () => {
    let redirected: TestModel | undefined;
    const redirect: ScreenModule = {
      createModel: (ctx, params) => {
        redirected = new TestModel('old', params);
        ctx.navigation.navigate('/movie/5', { replace: true });
        return redirected;
      },
      View,
    };
    const { nav } = setup('', [{ pattern: '/old', load: () => Promise.resolve(redirect) }]);
    nav.start();
    nav.navigate('/old');
    await flush();
    expect(redirected?.disposed).toBe(true);
    expect(nav.path.get()).toBe('/movie/5');
    expect(shownModel(nav).params).toEqual({ id: '5' });
  });
});

describe('focus and dialogs', () => {
  it('a shown screen gets its default focus; none while a dialog is open; a stale key is ignored', async () => {
    const s = setup();
    s.nav.start();
    await flush();
    const key = s.nav.screen.get().key;
    s.nav.screenShown(key + 1, container('stale'));
    s.hasDialog = true;
    s.nav.screenShown(key, container('under-dialog'));
    expect(s.focusLog).toEqual([]);
    s.hasDialog = false;
    s.nav.screenShown(key, container('screen'));
    expect(s.focusLog).toEqual(['enter screen']);
    s.nav.focusScreen(); // the container isn't in the document
    expect(s.focusLog).toEqual(['enter screen']);
  });

  it('falls back to the default focus when the saved one is gone', async () => {
    const s = setup();
    s.nav.start();
    await flush();
    s.nav.navigate('/movie/1');
    await flush();
    s.restorable = false;
    s.nav.back();
    s.nav.screenShown(s.nav.screen.get().key, container('screen'));
    expect(s.focusLog).toEqual(['save 1', 'restore focus 1', 'enter screen']);
  });

  it('changing the screen closes the dialogs and keeps the focus they covered', async () => {
    const s = setup();
    s.nav.start();
    await flush();
    s.dialogFocus = { focus: 'the opener' };
    s.nav.navigate('/movie/1');
    s.dialogFocus = undefined;
    await flush();
    s.nav.back();
    s.nav.screenShown(s.nav.screen.get().key, container('screen'));
    expect(s.focusLog).toEqual(['restore the opener']);
  });

  it('focusScreen enters the screen once it is in the document', async () => {
    const s = setup();
    s.nav.start();
    await flush();
    const screen = container('screen');
    document.body.append(screen);
    s.nav.screenShown(s.nav.screen.get().key, screen);
    s.nav.focusScreen();
    expect(s.focusLog).toEqual(['enter screen', 'enter screen']);
    screen.remove();
  });

  it('a screen opened with keepFocus doesn’t take the focus; one coming back gets its memory only (UI-07)', async () => {
    const s = setup();
    s.nav.start();
    await flush();
    const homeKey = s.nav.screen.get().key;
    s.nav.screenShown(homeKey, container('home'));
    s.nav.navigate('/live', { keepFocus: true });
    await flush();
    s.nav.screenShown(s.nav.screen.get().key, container('live'));
    // Home's focus was saved for its own scope, and Live took nothing.
    expect(s.savedScopes).toEqual([screenScope(homeKey)]);
    expect(s.focusLog).toEqual(['enter home', 'save 1']);

    s.nav.navigate('/home', { keepFocus: true });
    s.nav.screenShown(s.nav.screen.get().key, container('home'));
    expect(s.focusLog).toEqual(['enter home', 'save 1', 'memory focus 1']);

    // The next show is an ordinary one again.
    s.nav.navigate('/live');
    await flush();
    s.nav.screenShown(s.nav.screen.get().key, container('live'));
    expect(s.focusLog[s.focusLog.length - 1]).toBe('enter live');
  });

  it('follows the top route’s header section; null for a screen outside the sections (UI-07)', () => {
    const s = setup('', [
      { pattern: '/series', topLevel: true, section: 'series', load: loaded('series') },
    ]);
    s.nav.start();
    expect(s.nav.section.get()).toBeNull();
    s.nav.navigate('/series');
    expect(s.nav.section.get()).toBe('series');
    s.nav.navigate('/movie/1');
    expect(s.nav.section.get()).toBeNull();
    s.nav.back();
    expect(s.nav.section.get()).toBe('series');
  });

  it('gives the top route’s stage from the navigation on, before its chunk is there; on Back, a redirect and a reload too (UI-13b)', () => {
    const film = deferred<ScreenModule>();
    const extra: readonly RouteDef[] = [
      { pattern: '/film', stage: { tableTop: 768, light: 'films' }, load: () => film.promise },
      { pattern: '/old', load: loaded('old') },
    ];
    const redirect = (match: RouteMatch): string | null => (match.path === '/old' ? '/film' : null);
    const s = setup('', extra, redirect);
    s.nav.start();
    expect(s.nav.stage.get()).toBeNull();
    s.nav.navigate('/film');
    expect(s.nav.screen.get().status).toBe('loading');
    expect(s.nav.stage.get()).toEqual({ tableTop: 768, light: 'films' });
    s.nav.back();
    expect(s.nav.stage.get()).toBeNull();
    s.nav.navigate('/old');
    expect(s.nav.stage.get()).toMatchObject({ tableTop: 768 });
    const reloaded = setup('#/film', extra);
    reloaded.nav.start();
    expect(reloaded.nav.stage.get()).toMatchObject({ tableTop: 768 });
  });

  it('mirror writes the top entry again', () => {
    const s = setup();
    s.nav.start();
    s.nav.mirror();
    expect(s.writes).toEqual(['#/home', '#/home']);
  });
});
