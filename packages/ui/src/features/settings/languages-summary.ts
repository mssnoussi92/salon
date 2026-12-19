// Settings → Content → Content languages' summary (US-63b; 05 §4.12: "Français, العربية, English,
// Subtitled · 214 of 351 shown"; the phone's frame: "214 of 351 categories shown"): the switches
// that are on, and how many categories the review lists tick over how many they list, the three
// sections together (US-63 AC5's counts; adult categories are never listed, US-49 AC4). Read from
// the ContentLanguageService (CORE-18b) over the three category lists only (AGENTS.md rule 5):
// cached ones answer at once, and a list the provider changes is read again. The counts follow
// the household's choices as they change (US-63 AC10: "at once"), so the row is right when
// Back comes from the page. A list that can't be read leaves the switches alone; without the
// service (a test's shell) there is no summary and the row keeps its hint.
import type { ContentLanguageService } from '@salon/core/app';
import {
  CATALOGUE_KINDS,
  DEFAULT_CONTENT_LANGUAGES,
  type CatalogueKind,
  type Category,
  type ContentLanguageSelection,
} from '@salon/core/domain';
import { derived, writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AppContext } from '../../shell/types.ts';

/** The four switches in 05 §4.17's order: Français, العربية, English, Subtitled. */
const SUMMARY_SWITCHES = [
  'fr',
  'ar',
  'en',
  'sub',
] as const satisfies readonly (keyof ContentLanguageSelection)[];
export type SummarySwitch = (typeof SUMMARY_SWITCHES)[number];

export interface LanguagesSummary {
  /** The switches that are on, in order: all four until the household chose (ADR-0019 §4). */
  readonly on: readonly SummarySwitch[];
  /** Ticked over listed, the three sections together; null until all three lists are read. */
  readonly counts: { readonly shown: number; readonly total: number } | null;
}

export interface LanguagesSummarySource {
  /** Null without the service. */
  readonly summary: ReadableStore<LanguagesSummary | null>;
  dispose(): void;
}

type Lists = Readonly<Partial<Record<CatalogueKind, readonly Category[]>>>;

const NONE: LanguagesSummarySource = {
  summary: writable<LanguagesSummary | null>(null),
  dispose: () => undefined,
};

/** The summary from the switches and the review lists of the sections read so far. */
function summaryOf(
  languages: ContentLanguageService,
  selection: ContentLanguageSelection | null,
  lists: Lists,
): LanguagesSummary {
  const chosen = selection ?? DEFAULT_CONTENT_LANGUAGES;
  const on = SUMMARY_SWITCHES.filter((id) => chosen[id]);
  let shown = 0;
  let total = 0;
  for (const kind of CATALOGUE_KINDS) {
    const list = lists[kind];
    if (list === undefined) return { on, counts: null };
    const review = languages.reviewOf(kind, list);
    shown += review.shown;
    total += review.total;
  }
  return { on, counts: { shown, total } };
}

export function createLanguagesSummary(ctx: AppContext): LanguagesSummarySource {
  const { languages, catalogue } = ctx.services;
  if (languages === undefined) return NONE;
  const lists = writable<Lists>({});
  const leaving = new AbortController();
  const stops: Unsubscribe[] = [];

  const load = (kind: CatalogueKind): void => {
    catalogue?.categories(kind, { priority: 'visible', signal: leaving.signal }).then(
      (cached) => {
        if (!leaving.signal.aborted) lists.update((now) => ({ ...now, [kind]: cached.data }));
      },
      // The switches alone: the counts need every list.
      () => undefined,
    );
  };

  if (catalogue !== undefined) {
    stops.push(
      catalogue.onRevalidated(({ ref, changed }) => {
        if (changed && ref.store === 'categories') load(ref.kind);
      }),
    );
  }
  for (const kind of CATALOGUE_KINDS) load(kind);

  return {
    summary: derived([languages.state, lists], ([state, read]) =>
      summaryOf(languages, state.selection, read),
    ),
    dispose() {
      leaving.abort();
      for (const stop of stops.splice(0)) stop();
    },
  };
}
