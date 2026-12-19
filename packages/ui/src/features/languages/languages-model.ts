// "What does your family watch?", the model (US-63a; PRD US-63; ADR-0019 §4; 05 §4.17): the four
// switches, the three sections' review lists with their counts, the status line, and the way out.
// - The three category lists only (AGENTS.md rule 5), all at once: the switches and the main
//   button work before they arrive (AC12). "Loading categories…" after 500 ms; a list still
//   missing after 10 s shows its section's panel and AC11's status line, and fills in if it comes
//   later. Try again asks again.
// - Every row is CORE-18b's: `reviewOf` groups and counts a section's categories by the one
//   visibility rule (adult first, override, "not sure", selection); this model re-reads it when the
//   service's state changes, and keeps the item of a row that didn't change, so the list renders
//   only the rows that did (the count within 100 ms, AC5).
// - A switch or a tick is stored as it is made, through the service (05 §4.17 applies the first
//   run's changes on Save; storing at once keeps them across a reload, and nothing outside the step
//   shows before Save). Save and continue, and Back from the choice pane, record the four switches
//   even when untouched, so the step doesn't open again on this host, then open Home (AC7).
// - The Settings variant (US-63b; US-63 AC10; 05 §4.12.1, §4.17) is the same model: every change
//   applies at once as above, Back is the previous screen's, and Reset to automatic removes the
//   host's hand choices (the service's overrides, its count under the button) and keeps the
//   switches; the status line then says how many came back for 4 s.
// Codes and parameters only: the view translates (UI-03).
import type { ContentLanguageService, ReviewRow, ReviewSection } from '@salon/core/app';
import {
  CATALOGUE_KINDS,
  DEFAULT_CONTENT_LANGUAGES,
  isCategoryVisible,
  languageChips,
  toAppError,
  type AppError,
  type CatalogueKind,
  type Category,
  type ContentLanguageSelection,
  type LanguageChip,
  type ReviewGroup,
} from '@salon/core/domain';
import { derived, writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AppContext, ScreenModel } from '../../shell/types.ts';
import { HOME_ROUTE } from './first-run.ts';

/** The four switches, in 05 §4.17's order: Français, العربية, English, Subtitled. */
export const SWITCHES = [
  'fr',
  'ar',
  'en',
  'sub',
] as const satisfies readonly (keyof ContentLanguageSelection)[];
export type SwitchId = (typeof SWITCHES)[number];

/** "Loading categories…" once a list takes longer than this (05 §4.17 states). */
export const LOADING_LINE_MS = 500;
/** US-63 AC11: the lists didn't load within 10 s. */
export const LISTS_LATE_MS = 10_000;
/** How long the status line says what a switch did (05 §4.17). */
export const SAID_MS = 4_000;
/**
 * A section tab is selected this long after a key lands on it, like the header's tabs (05 §4.17,
 * the shell's `SELECT_DELAY_MS`). Written here, not imported: the header's model then stays whole
 * in the first download instead of becoming a chunk this screen shares (04 B7).
 */
export const TAB_SELECT_MS = 350;

/** One entry of a section's list: a group header, a category's row, or the closing line. */
export type ReviewItem =
  | {
      readonly t: 'group';
      readonly key: string;
      readonly group: ReviewGroup;
      readonly count: number;
    }
  | {
      readonly t: 'row';
      readonly key: string;
      readonly kind: CatalogueKind;
      readonly row: ReviewRow;
      /** The classifier's chips (05 §4.18); "Other languages" rows have none. */
      readonly chips: readonly LanguageChip[];
    }
  | { readonly t: 'note'; readonly key: string };

/** A section's list as the review pane shows it. */
export type SectionView =
  /** `slow`: past 500 ms, "Loading categories…" shows over the skeleton rows. */
  | { readonly s: 'loading'; readonly slow: boolean }
  | {
      readonly s: 'ready';
      readonly review: ReviewSection;
      /** Groups in order with their headers, the rows in the provider's order, the closing line. */
      readonly items: readonly ReviewItem[];
    }
  /** `error` null: still not there after 10 s (AC11). */
  | { readonly s: 'failed'; readonly error: AppError | null };

type Sections = Readonly<Record<CatalogueKind, SectionView>>;

/** What the status line says (05 §4.17). */
export type StatusLine =
  /** No list is there, and at least one failed or is late (AC11). */
  | { readonly s: 'failed' }
  /** For 4 s after a switch: "Français off · 61 categories unticked". */
  | { readonly s: 'changed'; readonly id: SwitchId; readonly on: boolean; readonly count: number }
  /** For 4 s after Reset to automatic (Settings): "12 categories back to automatic". */
  | { readonly s: 'reset'; readonly count: number }
  | { readonly s: 'switches'; readonly on: readonly SwitchId[] };

/** What the status line says for 4 s after a change. */
type Said = Extract<StatusLine, { s: 'changed' | 'reset' }>;

/**
 * The step after the first save on a host (`#/languages`), or Settings → Content languages
 * (`#/settings/languages`, US-63b): the same screen (05 §4.17's two columns).
 */
export type LanguagesVariant = 'first-run' | 'settings';

export interface LanguagesModel extends ScreenModel {
  readonly variant: LanguagesVariant;
  /** The four switches as shown: the choice, or all four on before there is one. */
  readonly switches: ReadableStore<ContentLanguageSelection>;
  readonly selected: ReadableStore<CatalogueKind>;
  readonly sections: ReadableStore<Sections>;
  readonly status: ReadableStore<StatusLine>;
  toggle(id: SwitchId): void;
  /** OK or a tap on a row: ticks or unticks it (an override, or none when back to automatic). */
  tick(kind: CatalogueKind, row: ReviewRow): void;
  select(kind: CatalogueKind): void;
  /** A section tab took the focus by a key: it is selected after 350 ms (05 §4.17); null cancels. */
  tabFocused(kind: CatalogueKind | null): void;
  /** Try again: this section, and every other one that failed too, so one press brings them all. */
  retry(kind: CatalogueKind): void;
  /** Save and continue, and Back from the choice pane (US-63 AC7): records the switches, then Home. */
  finish(): void;
  /**
   * The host's hand choices (Settings, US-63 AC10): "12 categories changed by you" under Reset to
   * automatic, which is disabled at 0 ("Nothing to reset"). Every override the host keeps, so the
   * number is the one Reset removes.
   */
  readonly changed: ReadableStore<number>;
  /** Reset to automatic, once confirmed (05 §4.16): removes the hand choices, keeps the switches. */
  reset(): void;
  /** ‹ Back (Settings, 05 P4): the previous screen; nothing to save. */
  back(): void;
}

/** One section's load. */
interface Track {
  categories: readonly Category[] | null;
  phase: 'loading' | 'ready' | 'failed';
  error: AppError | null;
  slow: boolean;
  late: boolean;
  abort: AbortController | undefined;
  timers: Unsubscribe[];
  /** The last items by key, kept when a row didn't change. */
  items: ReadonlyMap<string, ReviewItem>;
}

const newTrack = (): Track => ({
  categories: null,
  phase: 'loading',
  error: null,
  slow: false,
  late: false,
  abort: undefined,
  timers: [],
  items: new Map(),
});

/** The switch a tick-free row answers to: how many rows a switch moved, for the status line. */
const automaticShown = (row: ReviewRow, selection: ContentLanguageSelection): boolean =>
  isCategoryVisible({ adult: false, langTags: row.category.langTags }, selection, undefined, false);

const sameRow = (a: ReviewRow, b: ReviewRow): boolean =>
  a.category === b.category &&
  a.shown === b.shown &&
  a.changedByYou === b.changedByYou &&
  a.group === b.group;

/**
 * A section's list: each non-empty group's header and rows, then the closing line about adult
 * categories (05 §4.17). An item that didn't change is the same object as before.
 */
function itemsOf(
  kind: CatalogueKind,
  review: ReviewSection,
  before: ReadonlyMap<string, ReviewItem>,
): ReviewItem[] {
  const items: ReviewItem[] = [];
  let group: ReviewGroup | null = null;
  for (const row of review.rows) {
    if (row.group !== group) {
      group = row.group;
      const key = `group:${group}`;
      const count = review.groups[group];
      const old = before.get(key);
      items.push(
        old?.t === 'group' && old.count === count ? old : { t: 'group', key, group, count },
      );
    }
    const key = `c:${row.category.id}`;
    const old = before.get(key);
    items.push(
      old?.t === 'row' && sameRow(old.row, row)
        ? old
        : { t: 'row', key, kind, row, chips: languageChips(row.category.langTags) },
    );
  }
  if (items.length > 0) items.push(before.get('note') ?? { t: 'note', key: 'note' });
  return items;
}

function serviceOf(ctx: AppContext): ContentLanguageService {
  const { languages } = ctx.services;
  if (languages === undefined)
    throw new Error('the composition root gave no ContentLanguageService');
  return languages;
}

export function createLanguagesModel(
  ctx: AppContext,
  variant: LanguagesVariant = 'first-run',
): LanguagesModel {
  const languages = serviceOf(ctx);
  const { catalogue } = ctx.services;
  const { clock } = ctx;
  const t = () => ctx.i18n.translator.get().t;
  const tracks: Record<CatalogueKind, Track> = {
    live: newTrack(),
    movie: newTrack(),
    series: newTrack(),
  };
  const stops: Unsubscribe[] = [];
  let disposed = false;
  let finished = false;

  const switches = writable<ContentLanguageSelection>(
    languages.selection.get() ?? DEFAULT_CONTENT_LANGUAGES,
  );
  /** Switch writes not settled yet: the service's value replaces the shown one only after them. */
  let writing = 0;
  const selected = writable<CatalogueKind>('live');
  const sections = writable<Sections>({
    live: { s: 'loading', slow: false },
    movie: { s: 'loading', slow: false },
    series: { s: 'loading', slow: false },
  });
  const said = writable<Said | null>(null);
  let saidTimer: Unsubscribe | undefined;
  let tabTimer: Unsubscribe | undefined;

  const unsaved = (): void => {
    ctx.overlays.showToast({ text: t()('languages.unsaved') });
  };

  /** The status line says what a change did, for 4 s (05 §4.17). */
  function say(line: Said): void {
    saidTimer?.();
    said.set(line);
    saidTimer = clock.after(SAID_MS, () => {
      saidTimer = undefined;
      said.set(null);
    });
  }

  function viewOf(kind: CatalogueKind): SectionView {
    const track = tracks[kind];
    if (track.categories !== null) {
      const review = languages.reviewOf(kind, track.categories);
      const items = itemsOf(kind, review, track.items);
      track.items = new Map(items.map((item) => [item.key, item]));
      return { s: 'ready', review, items };
    }
    if (track.phase === 'failed' || track.late) return { s: 'failed', error: track.error };
    return { s: 'loading', slow: track.slow };
  }

  function publish(): void {
    if (disposed) return;
    sections.set({ live: viewOf('live'), movie: viewOf('movie'), series: viewOf('series') });
  }

  function stopTimers(track: Track): void {
    for (const stop of track.timers.splice(0)) stop();
  }

  /** Asks for a section's categories; `quiet`: a revalidation, which keeps what is shown. */
  function load(kind: CatalogueKind, quiet: boolean): void {
    const track = tracks[kind];
    track.abort?.abort();
    const controller = new AbortController();
    track.abort = controller;
    if (!quiet) {
      stopTimers(track);
      track.phase = 'loading';
      track.error = null;
      track.slow = false;
      track.late = false;
      track.timers.push(
        clock.after(LOADING_LINE_MS, () => {
          track.slow = true;
          publish();
        }),
        clock.after(LISTS_LATE_MS, () => {
          track.late = true;
          publish();
        }),
      );
    }
    catalogue?.categories(kind, { priority: 'user', signal: controller.signal }).then(
      (cached) => {
        if (controller.signal.aborted || disposed) return;
        stopTimers(track);
        track.categories = cached.data;
        track.phase = 'ready';
        publish();
      },
      (caught: unknown) => {
        if (controller.signal.aborted || disposed || quiet) return;
        stopTimers(track);
        track.phase = 'failed';
        track.error = toAppError(caught, 'load-categories');
        publish();
      },
    );
  }

  /** How many rows `next` ticks or unticks against `before`: those without a hand choice. */
  function moved(before: ContentLanguageSelection, next: ContentLanguageSelection): number {
    let count = 0;
    const now = sections.get();
    for (const kind of CATALOGUE_KINDS) {
      const view = now[kind];
      if (view.s !== 'ready') continue;
      for (const row of view.review.rows) {
        if (!row.changedByYou && automaticShown(row, before) !== automaticShown(row, next)) {
          count += 1;
        }
      }
    }
    return count;
  }

  function cancelTab(): void {
    tabTimer?.();
    tabTimer = undefined;
  }

  const status = derived([switches, said, sections], ([now, change, views]): StatusLine => {
    const all = CATALOGUE_KINDS.map((kind) => views[kind]);
    if (all.every((view) => view.s !== 'ready') && all.some((view) => view.s === 'failed')) {
      return { s: 'failed' };
    }
    if (change !== null) return change;
    return { s: 'switches', on: SWITCHES.filter((id) => now[id]) };
  });

  stops.push(languages.state.subscribe(publish));
  stops.push(
    languages.selection.subscribe((choice) => {
      if (writing === 0) switches.set(choice ?? DEFAULT_CONTENT_LANGUAGES);
    }),
  );
  if (catalogue !== undefined) {
    stops.push(
      catalogue.onRevalidated(({ ref, changed }) => {
        if (changed && ref.store === 'categories')
          load(ref.kind, tracks[ref.kind].categories !== null);
      }),
    );
  }
  for (const kind of CATALOGUE_KINDS) load(kind, false);

  const changed = derived([languages.state], ([state]) =>
    CATALOGUE_KINDS.reduce((sum, kind) => sum + state.overrides[kind].length, 0),
  );

  return {
    variant,
    switches,
    selected,
    sections,
    status,
    changed,

    toggle(id) {
      if (finished) return;
      const before = switches.get();
      const next: ContentLanguageSelection = { ...before, [id]: !before[id] };
      switches.set(next);
      say({ s: 'changed', id, on: next[id], count: moved(before, next) });
      writing += 1;
      void languages.setSelection(next).then(
        () => {
          writing -= 1;
        },
        () => {
          writing -= 1;
          if (disposed) return;
          if (writing === 0) switches.set(languages.selection.get() ?? DEFAULT_CONTENT_LANGUAGES);
          unsaved();
        },
      );
    },

    tick(kind, row) {
      if (finished) return;
      void languages.setShown(kind, row.category, !row.shown).catch(() => {
        if (!disposed) unsaved();
      });
    },

    select(kind) {
      cancelTab();
      selected.set(kind);
    },

    tabFocused(kind) {
      cancelTab();
      if (kind === null || kind === selected.get()) return;
      tabTimer = clock.after(TAB_SELECT_MS, () => {
        tabTimer = undefined;
        selected.set(kind);
      });
    },

    retry(kind) {
      for (const other of CATALOGUE_KINDS) {
        const track = tracks[other];
        const failed = track.phase === 'failed' || (track.late && track.categories === null);
        if (other === kind || failed) load(other, false);
      }
      publish();
    },

    finish() {
      if (finished || variant !== 'first-run') return;
      finished = true;
      // The step never blocks the way to Home (AC7): a choice the device can't keep is said, and
      // the step may open again at the next login on this host.
      void languages.setSelection(switches.get()).catch(unsaved);
      ctx.navigation.reset(HOME_ROUTE);
    },

    reset() {
      languages.resetToAutomatic().then(
        (count) => {
          if (!disposed) say({ s: 'reset', count });
        },
        () => {
          if (!disposed) unsaved();
        },
      );
    },

    back() {
      ctx.navigation.back();
    },

    dispose() {
      disposed = true;
      cancelTab();
      saidTimer?.();
      for (const stop of stops.splice(0)) stop();
      for (const kind of CATALOGUE_KINDS) {
        tracks[kind].abort?.abort();
        stopTimers(tracks[kind]);
      }
    },
  };
}
