// Search's model (US-37; 05 §4.10; CORE-16's DESIGN.md): the field's text, the filter, the results as
// the page shows them, and what a card opens. Framework-free; the view reads the stores. The service
// asks the accounts, has their catalogues prepared and holds the cards; here is what the page adds.
// - The visit opens with the screen, not with the model: Back makes the model, then gives it the view
//   it left (`restore`), and only one visit is ever opened.
// - Somebody "among the results" (the focus, a finger, the pointer) holds what is on screen: the cards
//   up to the last one seen, the groups' places, the status line's room (./groups.ts). The field, or
//   another text, lets go.
// - The text isn't logged, kept, or in the address.
import {
  SEARCH_LIMITS,
  type SearchCard,
  type SearchService,
  type SearchView,
  type SearchVisit,
} from '@salon/core/app';
import { CATALOGUE_KINDS, type CatalogueKind } from '@salon/core/domain';
import { writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AppContext, ScreenModel } from '../../shell/types.ts';
import { zapEntriesWith } from '../live/zap-rows.ts';
import { groupsOf } from './groups.ts';
import type { ResultGroup, SearchDeps, SearchPart, SearchSnapshot, StatusLine } from './types.ts';

/** The thin bar under the field shows once a search has run this long (05 §4.15.1). */
export const SEARCH_SLOW_MS = 500;

/** The zap list of the channels found: no category's, no grouped entry's (../live/lists.ts). */
const SEARCH_LIST = 'search';

const NOTHING: SearchView = { query: '', cards: { live: [], movie: [], series: [] }, busy: false };
const SILENT: StatusLine = { line: null, room: false };

export interface SearchModel extends ScreenModel {
  /** What the field shows. */
  readonly text: ReadableStore<string>;
  readonly part: ReadableStore<SearchPart>;
  readonly view: ReadableStore<SearchView>;
  readonly groups: ReadableStore<readonly ResultGroup[]>;
  readonly status: ReadableStore<StatusLine>;
  /** A search has run for {@link SEARCH_SLOW_MS}. */
  readonly slow: ReadableStore<boolean>;
  type(text: string): void;
  /** The keyboard's Search key, OK, Try again: asks now. */
  submit(): void;
  /** The results shown are those of the field's text, all of them or the first to come. */
  isAnswered(): boolean;
  choose(part: SearchPart): void;
  /** The focus, a finger or the pointer is among the results; false: it is in the field. */
  among(on: boolean): void;
  /** Somebody is among them now: what comes moves nothing. Nobody: it starts at its best results. */
  isAmong(): boolean;
  /** The first `count` cards of a kind have been on screen. */
  seen(kind: CatalogueKind, count: number): void;
  /** OK on a card: a channel plays, a film or a series opens its page. */
  open(kind: CatalogueKind, card: SearchCard): void;
  /** Where the page stands, written by the view; what Back brings back. */
  readonly place: { top: number };
  /** The Android app without a home server: to the page where its address is typed. */
  readonly typeServer?: () => void;
}

const toServer = (ctx: AppContext, path: string) => () => void ctx.navigation.navigate(path);

export function createSearchModel(
  ctx: AppContext,
  deps: Omit<SearchDeps, 'service'>,
  service: SearchService,
): SearchModel {
  const text = writable('');
  const part = writable<SearchPart>('all');
  const view = writable<SearchView>(NOTHING);
  const groups = writable<readonly ResultGroup[]>([]);
  const status = writable<StatusLine>(SILENT);
  const slow = writable(false);
  const place = { top: 0 };

  let visit: SearchVisit | undefined;
  let stops: readonly Unsubscribe[] = [];
  let isAmong = false;
  /** The cards of each kind on screen now, and the most that were since somebody is among them. */
  const onScreen: Record<CatalogueKind, number> = { live: 0, movie: 0, series: 0 };
  const held: Record<CatalogueKind, number> = { live: 0, movie: 0, series: 0 };

  function drawStatus(): void {
    const line = visit?.line.get() ?? null;
    if (!isAmong) {
      status.set({ line, room: line !== null });
      return;
    }
    // Under a finger the line keeps its words, or only its room; one that comes waits.
    const now = status.get();
    if (line === null && now.line !== null) status.set({ line: null, room: true });
  }

  let stopSlow: Unsubscribe | undefined;
  function drawView(): void {
    const now = visit?.view.get() ?? NOTHING;
    const isSame = now.query === view.get().query;
    view.set(now);
    groups.set(groupsOf(now.cards, isAmong && isSame ? groups.get() : []));
    if (now.busy) {
      stopSlow ??= ctx.clock.after(SEARCH_SLOW_MS, () => slow.set(true));
      return;
    }
    stopSlow?.();
    stopSlow = undefined;
    slow.set(false);
  }

  /** Opens the visit; `again`: the one Back returns to. */
  function begin(again?: SearchView): SearchVisit {
    stopBegin();
    const opened = service.open(again);
    visit = opened;
    stops = [opened.view.subscribe(drawView), opened.line.subscribe(drawStatus)];
    drawView();
    drawStatus();
    return opened;
  }
  const stopBegin = ctx.clock.after(0, () => void begin());
  const now = (): SearchVisit => visit ?? begin();

  function among(on: boolean): void {
    if (on === isAmong) return;
    isAmong = on;
    for (const kind of CATALOGUE_KINDS) {
      held[kind] = on ? onScreen[kind] : 0;
      now().hold(kind, held[kind]);
    }
    if (on) return;
    drawView();
    drawStatus();
  }

  /** The channel, with the others found as what CH+ and CH− walk (US-67b). */
  function play(card: SearchCard): void {
    const { accountId, item, itemKey, langHint } = card.sources[0];
    const rows = view.get().cards.live;
    const entries = zapEntriesWith(rows);
    deps.zap.keep(entries, rows);
    const index = rows.indexOf(card);
    deps.player.play(ctx.navigation, {
      accountId,
      item,
      itemKey,
      ...(langHint.length === 0 ? {} : { langHint }),
      ...(index === -1 ? {} : { zapList: { listId: SEARCH_LIST, entries, index } }),
    });
  }

  return {
    text,
    part,
    view,
    groups,
    status,
    slow,
    place,
    type(typed) {
      const next = typed.slice(0, SEARCH_LIMITS.maxQueryLength);
      if (next === text.get()) return;
      text.set(next);
      among(false);
      now().type(next);
    },
    submit() {
      now().submit();
    },
    isAnswered: () => view.get().query === text.get().trim(),
    choose(next) {
      part.set(next);
    },
    among,
    isAmong: () => isAmong,
    seen(kind, count) {
      onScreen[kind] = count;
      if (!isAmong || count <= held[kind]) return;
      held[kind] = count;
      now().hold(kind, count);
    },
    open(kind, card) {
      if (kind === 'live') {
        play(card);
        return;
      }
      // The copy that the same card opens in the grids (US-71 AC5), known by its card from now on.
      const lists = ctx.services.across?.loaded() ?? null;
      const { item, accountId } = lists?.byTitle.get() ? lists.copyOf(card) : card.sources[0];
      lists?.cardMemory.note(card);
      (kind === 'movie' ? deps.movies : deps.series).open(ctx.navigation, item, accountId);
    },
    ...(import.meta.env.SALON_ANDROID &&
      deps.server !== undefined && { typeServer: toServer(ctx, deps.server) }),
    snapshot: (): SearchSnapshot => ({
      view: view.get(),
      part: part.get(),
      status: status.get(),
      top: place.top,
    }),
    restore(saved) {
      const { view: left, part: chosen, status: said, top } = saved as SearchSnapshot;
      // The text of the cards shown, not one typed since that nothing answered yet: what is on the
      // page is what was left. The service holds all its cards until it is told how many (`hold`).
      text.set(left.query);
      part.set(chosen);
      status.set(said);
      place.top = top;
      for (const kind of CATALOGUE_KINDS) held[kind] = left.cards[kind].length;
      isAmong = left.query !== '';
      begin(left);
      if (isAmong) groups.set(groupsOf(view.get().cards));
    },
    dispose() {
      stopBegin();
      stopSlow?.();
      for (const stop of stops) stop();
      visit?.close();
    },
  };
}
