// Test support for Search's tests (US-37): cards with made-up IDs and names on provider.example, a
// stand-in for CORE-16's service whose one visit each test writes and reads, and Search in the real shell
// (../../shell/touch/test-support.tsx), on touch or on the laptop. Imported by tests only.
import type {
  ScopeLine,
  SearchCard,
  SearchService,
  SearchView,
  SearchVisit,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type CatalogueKind,
  type ItemSummary,
  type LangTag,
} from '@salon/core/domain';
import { writable, type PlayContext, type UiMode, type WritableStore } from '@salon/core/ports';
import { vi, type Mock } from 'vitest';
import type { I18n } from '../../i18n/types.ts';
import { settle, warmUp } from '../../shell/test-support.tsx';
import {
  route,
  startTouch,
  sync,
  type Said,
  type TouchShell,
} from '../../shell/touch/test-support.tsx';
import type { AccountPages, Navigation } from '../../shell/types.ts';
import { installDom } from '../../virtual/test-support.tsx';
import type { ItemOpener } from '../browse/types.ts';
import { manualClock, type ManualClock } from '../player/test-support.tsx';
import { searchFeature } from './index.ts';
import type { SearchDeps } from './types.ts';

warmUp(
  () => import('./search-screen.tsx'),
  () => import('./tv-search.tsx'),
  () => import('../../shell/header/coming-soon.tsx'),
);

const idOf = (byte: number): AccountId => accountIdFromBytes(new Array<number>(16).fill(byte));
export const MAIN = idOf(1);
export const BACKUP = idOf(2);
const SAVED = [
  { id: MAIN, nickname: 'Main' },
  { id: BACKUP, nickname: 'Backup' },
];

const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

type Extra = Partial<ItemSummary> & { readonly langHint?: readonly LangTag[] };

/** A card with one copy in each of `accounts`; its title is `Film 3`, `Channel 3`, `Series 3`. */
export function card(
  kind: CatalogueKind,
  id: string,
  { langHint = [], ...extra }: Extra = {},
  accounts: readonly [AccountId, ...AccountId[]] = [MAIN],
): SearchCard {
  const title = `${{ live: 'Channel', movie: 'Film', series: 'Series' }[kind]} ${id}`;
  const itemKey = itemKeyOf(LIBRARY, kind, id);
  const copy = (accountId: AccountId): SearchCard['sources'][0] => ({
    accountId,
    libraryKey: LIBRARY,
    item: { kind, id, name: title, title, categoryIds: ['100'], ...extra },
    itemKey,
    langHint,
  });
  const [first, ...others] = accounts;
  return { key: `${first} ${itemKey}`, sources: [copy(first), ...others.map(copy)] };
}

/** `count` cards of a kind, IDs from `from`. */
export const cards = (kind: CatalogueKind, count: number, from = 1): readonly SearchCard[] =>
  Array.from({ length: count }, (_, i) => card(kind, String(from + i)));

export function found(
  query: string,
  some: Partial<SearchView['cards']> = {},
  more: Partial<SearchView> = {},
): SearchView {
  return { query, cards: { live: [], movie: [], series: [], ...some }, busy: false, ...more };
}

export interface FakeSearch {
  readonly service: SearchService;
  /** The views it was opened with, one per visit. */
  readonly opened: (SearchView | undefined)[];
  readonly view: WritableStore<SearchView>;
  readonly line: WritableStore<ScopeLine | null>;
  readonly type: Mock<(text: string) => void>;
  readonly submit: Mock<() => void>;
  readonly hold: Mock<(kind: CatalogueKind, count: number) => void>;
  readonly close: Mock<() => void>;
  /** The answer comes. */
  answer(view: SearchView): void;
}

/** `said`: what the line says from the first moment, as the service's does. */
export function fakeSearch(said: ScopeLine | null = null): FakeSearch {
  const view = writable<SearchView>(found(''));
  const line = writable<ScopeLine | null>(said);
  const opened: (SearchView | undefined)[] = [];
  const type = vi.fn<(text: string) => void>();
  const submit = vi.fn<() => void>();
  const hold = vi.fn<(kind: CatalogueKind, count: number) => void>();
  const close = vi.fn<() => void>();
  const visit: SearchVisit = { view, line, type, submit, hold, close };
  return {
    service: {
      open(again) {
        opened.push(again);
        view.set(again ?? found(''));
        return visit;
      },
      dispose: () => undefined,
    },
    ...{ opened, view, line, type, submit, hold, close },
    answer: (next) => {
      sync(() => {
        view.set(next);
      });
    },
  };
}

/** What a card opens, and what the channels are kept with. */
export function fakeDeps() {
  const opener = () => ({
    open: vi.fn<ItemOpener['open']>((nav, item) => {
      nav.navigate(`/${item.kind}/${item.id}`);
      return true;
    }),
  });
  return {
    movies: opener(),
    series: opener(),
    player: { play: vi.fn<(nav: Navigation, ctx: PlayContext) => boolean>(() => true) },
    zap: { keep: vi.fn<SearchDeps['zap']['keep']>() },
  };
}

/** The accounts' pages of the shell: their names, and whether they show together. */
const pagesOf = (together: boolean): AccountPages =>
  ({
    together: writable(together),
    list: writable(SAVED),
  }) as unknown as AccountPages;

export interface SearchHarness extends TouchShell {
  readonly search: FakeSearch;
  readonly deps: ReturnType<typeof fakeDeps>;
  readonly clock: ManualClock;
  input(): HTMLInputElement;
  /** The person types: the field shows it, and the model hears it. */
  write(text: string): void;
  /** The words of the screen, without the invisible marks. */
  words(): string;
  /** The cards of a kind on screen, by their titles. */
  shown(kind: CatalogueKind): string[];
  /** The groups' titles with how many each has. */
  titles(): string[];
  end(): void;
}

/** A window of this size for the layouts' media queries (../../shell/touch-layout.ts). */
export function viewport(width: number, height: number): void {
  const fits = (query: string): boolean =>
    [...query.matchAll(/\((min|max)-(width|height): ([\d.]+)px\)/g)].every(([, end, side, px]) => {
      const value = side === 'width' ? width : height;
      return end === 'min' ? value >= Number(px) : value <= Number(px);
    }) && query.includes('px');
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: fits(query),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

const running: SearchHarness[] = [];
export function stopSearch(): void {
  for (const harness of running.splice(0)) harness.end();
  vi.unstubAllGlobals();
}

export const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/[\u2066-\u2069]/g, '');

export interface SearchOptions {
  readonly i18n: I18n;
  readonly mode?: UiMode;
  readonly together?: boolean;
  readonly service?: SearchDeps['service'];
  /** The Android app without a home server (AND-03): where its address is typed. */
  readonly server?: string;
  /** Stays on Home. */
  readonly closed?: boolean;
  /** In a real browser, whose boxes have their own sizes. */
  readonly laidOut?: boolean;
}

/** The shell with Home, Search and the pages it opens, on Search. */
export async function startSearch(options: SearchOptions): Promise<SearchHarness> {
  const dom = options.laidOut === true ? undefined : installDom(1200, 600);
  const clock = manualClock();
  const search = fakeSearch();
  const deps = fakeDeps();
  const page = (path: string) => route(path, writable<Said>({}));
  const shell = startTouch({
    i18n: options.i18n,
    routes: [],
    mode: options.mode ?? 'touch',
    clock,
    overrides: {
      features: [
        {
          id: 'others',
          routes: [
            route('/home', writable<Said>({}), { topLevel: true, section: 'home' }),
            page('/movie/:id'),
            page('/series/:id'),
            ...(options.server === undefined ? [] : [page(options.server)]),
          ],
        },
        searchFeature({
          service: options.service ?? (() => Promise.resolve(search.service)),
          ...deps,
          ...(options.server === undefined ? {} : { server: options.server }),
        }),
      ],
      ...(options.together === undefined ? {} : { accounts: pagesOf(options.together) }),
    },
  });
  await settle();
  const harness: SearchHarness = {
    ...shell,
    search,
    deps,
    clock,
    input() {
      const found = shell.element.querySelector<HTMLInputElement>('input[role="searchbox"]');
      if (found === null) throw new Error('no field');
      return found;
    },
    write(text) {
      sync(() => {
        const input = harness.input();
        input.focus();
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    },
    words: () => plain(shell.element.textContent),
    shown: (kind) =>
      [
        ...shell.element.querySelectorAll(
          `[data-focus-id$="/row.${kind}"] button, [data-focus-id*="/row.${kind}."]`,
        ),
      ].map((button) => plain(button.textContent)),
    titles: () => [...shell.element.querySelectorAll('h2')].map((h) => plain(h.textContent)),
    end() {
      shell.stop();
      dom?.restore();
    },
  };
  running.push(harness);
  if (options.closed !== true) {
    sync(() => void shell.shell.context.navigation.navigate('/search'));
    await settle();
    clock.advance(0);
  }
  return harness;
}
