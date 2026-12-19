// The hash router (03 §3.6; ADR-0006 §4; 04 §3 "Routing"). Hash routes work unchanged on http://,
// http://localhost and file://, with no server rewrite. The router matches paths against the route
// table and writes the top screen back with `history.replaceState`. It never pushes an entry and
// never listens to `popstate` or `hashchange`: the input source owns the history trap (frozen
// `ports/input.ts`, CORE-01).
import type { AddressBar, RouteDef, RouteParams } from './types.ts';

export interface RouteMatch {
  readonly route: RouteDef;
  /** The path as the address bar shows it: `/movie/42`, with its query if it has one. */
  readonly path: string;
  readonly params: RouteParams;
}

export interface RouteTable {
  /** The first route matching `/movie/42`, `#/movie/42` or `#/send?code=123`; null for none. */
  match(path: string): RouteMatch | null;
}

type Segment = { readonly literal: string } | { readonly param: string };

const PARAM = /^:([A-Za-z_][A-Za-z0-9_]*)$/;

const segmentsOf = (pathname: string): string[] => pathname.split('/').filter((s) => s !== '');

function compile(pattern: string): readonly Segment[] {
  return segmentsOf(pattern).map((segment) => {
    if (!segment.startsWith(':')) return { literal: segment };
    const name = PARAM.exec(segment)?.[1];
    if (name === undefined) throw new Error(`Route "${pattern}": bad parameter "${segment}"`);
    return { param: name };
  });
}

/** `#/movie/42?x=1` → `{ pathname: '/movie/42', query: 'x=1' }`. */
function split(path: string): { pathname: string; query: string } {
  const bare = path.startsWith('#') ? path.slice(1) : path;
  const at = bare.indexOf('?');
  return at === -1
    ? { pathname: bare, query: '' }
    : { pathname: bare.slice(0, at), query: bare.slice(at + 1) };
}

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null; // a malformed escape, such as `%E0%A4%A`: no route matches
  }
}

/** Builds the route table; two routes with the same shape are a programming error. */
export function createRouteTable(routes: readonly RouteDef[]): RouteTable {
  const compiled = routes.map((route) => ({ route, segments: compile(route.pattern) }));
  const shapes = new Set<string>();
  for (const { route, segments } of compiled) {
    const shape = segments.map((s) => ('param' in s ? ':' : s.literal)).join('/');
    if (shapes.has(shape)) throw new Error(`Route "${route.pattern}" is defined twice`);
    shapes.add(shape);
  }

  return {
    match(path) {
      const { pathname, query } = split(path);
      const parts = segmentsOf(pathname);
      for (const { route, segments } of compiled) {
        if (segments.length !== parts.length) continue;
        const values: [string, string][] = [];
        const matches = segments.every((segment, i) => {
          const part = parts[i] ?? '';
          if ('literal' in segment) return segment.literal === part;
          const value = decode(part);
          if (value === null) return false;
          values.push([segment.param, value]);
          return true;
        });
        if (!matches) continue;
        const named = new Set(values.map(([name]) => name));
        // The query adds parameters (`#/send?code=`, 03 §3.6); a path parameter wins over it.
        for (const [name, value] of new URLSearchParams(query)) {
          if (!named.has(name)) values.push([name, value]);
        }
        const canonical = `/${parts.join('/')}${query === '' ? '' : `?${query}`}`;
        return { route, path: canonical, params: Object.fromEntries(values) };
      }
      return null;
    },
  };
}

/** `buildPath('/movies/c/:catId', { catId: '12' })` → `/movies/c/12`, each value encoded. */
export function buildPath(pattern: string, params: RouteParams): string {
  const parts = compile(pattern).map((segment) => {
    if ('literal' in segment) return segment.literal;
    const value = params[segment.param];
    if (value === undefined) throw new Error(`Route "${pattern}": no value for :${segment.param}`);
    return encodeURIComponent(value);
  });
  return `/${parts.join('/')}`;
}

/** The browser's address bar: `replaceState` only, keeping the entry's state (the input source's trap mark). */
export function browserAddressBar(browser: {
  readonly location: Pick<Location, 'hash'>;
  readonly history: Pick<History, 'state' | 'replaceState'>;
}): AddressBar {
  return {
    read: () => browser.location.hash,
    write(hash) {
      if (browser.location.hash === hash) return;
      browser.history.replaceState(browser.history.state, '', hash);
    },
  };
}
