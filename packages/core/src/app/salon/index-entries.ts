// What the home server's indexes add to a rail of films or of series (US-72 PR 6b; ADR-0024 §6, §7): the
// entries that no list's name says. ./entries.ts puts them in their places, ./rails.ts says when to ask.
// Main thread.
//
// - **Nothing waits for an index.** The rail is decided from the names, and once it is settled the indexes
//   are asked for what it lacks. What they find is kept in memory, and is there at the next opening: no
//   row comes under the finger or the focus. Only a year in one language, which is no row, comes at once.
// - **The three years, "Top rated" and "Dubbed into Arabic"** are there as soon as an account has an index,
//   and leave once every account has said that it has none (US-64 AC2). The others are there only
//   once an index has said so: no entry is empty (AC3).
// - **Few questions, one at a time:** an account is asked only what nobody has found yet, one title a
//   question, and for the genres of a language one question in all. Accounts with the same lists are asked
//   once (./entry-answers.ts); one that is silent for 3 s, or fails, is asked nothing more in that visit.
// - An answer counts for the index that gave it and what its library showed. When either changes, or who
//   takes part, everything is asked again.
// - Logs carry counts and times: no entry, no account (rule 12).
import {
  DEFAULT_CONTENT_LANGUAGES,
  FILM_YEARS,
  GENRES_OF,
  salonCategory,
  salonCategoryOf,
  THEMES_OF,
  type AccountId,
  type FilmYear,
  type SalonCategory,
  type SalonCategoryId,
  type SalonGroup,
  type SourceKey,
  type ThemeId,
  type TrackLang,
} from '../../domain/index.ts';
import type { AccountServices } from '../accounts/index.ts';
import { SMART_PAGES } from '../smart/limits.ts';
import { askedAccounts } from '../smart/household.ts';
import type { TitleKind } from '../sources/types.ts';
import { createEntryAnswers, type AsksWhat, type EntryAnswersDeps } from './entry-answers.ts';
import { SALON_READING } from './limits.ts';
import { whereOfEntry } from './questions.ts';
import { createSameLists } from './same-lists.ts';
import type { IndexEntries, SalonRails } from './types.ts';

export interface IndexEntriesDeps
  extends Omit<EntryAnswersDeps, 'rails'>, Pick<AccountServices, 'replacedSince'> {
  /** The rail that asks: `SalonRailsDeps.byIndex` gives it. */
  readonly rail: Pick<SalonRails, 'categories' | 'placed'>;
}

/** The languages whose titles say it themselves, whether or not a list does. */
const LANGUAGES: readonly TrackLang[] = ['ar', 'fr', 'en'];

interface Question {
  readonly category: SalonCategory;
  /** The genres of its titles say these too. */
  readonly themes?: readonly ThemeId[];
}

export function createIndexEntries(kind: TitleKind, deps: IndexEntriesDeps): IndexEntries {
  const { rail, account, languages, indexes, clock, log, replacedSince } = deps;
  const same = () => {
    const lists = createSameLists({
      categories: rail.categories,
      server: (id) => account(id)?.sourceKey,
      replacedSince,
      clock,
      keptForMs: SALON_READING.keptForMs,
    });
    return { movie: lists, series: lists };
  };
  const answers = createEntryAnswers(
    { ...deps, rails: { movie: rail, series: rail } },
    { lists: same(), answers: same() },
    SMART_PAGES.answerMs,
  );
  const asked = askedAccounts(deps);
  /** There before an index has said so: the years of OD-29, which the rail counts, and US-64's presets. */
  const isPreset = ({ group, about }: SalonCategory): boolean =>
    group === 'all'
      ? about === 'top' || typeof about === 'number'
      : group === 'ar' && about === 'dubbed';

  /** What `found` and `said` were drawn from. */
  let from = '';
  let found = new Set<SalonCategoryId>();
  /** The accounts that have answered, by what they were asked. */
  let said = new Map<SalonCategoryId, Set<AccountId>>();

  /** Each account's index, and what its library shows. The account in use may be another one. */
  function drawnFrom(): string {
    return JSON.stringify(
      [...asked.get()].sort().map((id) => {
        const libraryKey = account(id)?.libraryKey;
        if (libraryKey === undefined) return [id];
        const { selection, showAdult, overrides } = languages.of(libraryKey).state.get();
        const byHand = overrides[kind].map((one) => `${one.categoryId} ${one.visibility}`).sort();
        const ref = indexes.refOf(id);
        return [id, libraryKey, ref?.indexId, ref?.builtAt, selection, showAdult, byHand];
      }),
    );
  }

  function refresh(): void {
    // While a library's choices are read, as at a switch, nothing is known to have changed.
    const isRead = asked.get().every((id) => {
      const libraryKey = account(id)?.libraryKey;
      return libraryKey === undefined || languages.of(libraryKey).state.get().loaded;
    });
    if (!isRead) return;
    const now = drawnFrom();
    if (now === from) return;
    from = now;
    found = new Set();
    said = new Map();
  }

  /** An account shows it, as far as is known: a language, or adult titles. */
  function mayShow({ group, about }: SalonCategory): boolean {
    return asked.get().some((id) => {
      const libraryKey = account(id)?.libraryKey;
      if (libraryKey === undefined) return false;
      const { loaded, selection, showAdult } = languages.of(libraryKey).state.get();
      if (!loaded) return false;
      if (about === 'adult') return showAdult;
      const shows = selection ?? DEFAULT_CONTENT_LANGUAGES;
      return !(group in shows) || shows[group as TrackLang];
    });
  }

  /** Every account that is asked has said that it has none. */
  const isNowhere = (id: SalonCategoryId): boolean => {
    const those = said.get(id);
    return !found.has(id) && asked.get().every((one) => those?.has(one) === true);
  };

  function now(): ReturnType<IndexEntries['now']> {
    refresh();
    const canAsk = answers.isThere() && asked.get().some((id) => indexes.refOf(id) !== null);
    const known = new Map<SalonCategoryId, 'there' | 'may' | 'no'>();
    return (id) => {
      let is = known.get(id);
      if (is === undefined) {
        const category = salonCategoryOf(id);
        if (category === undefined || !mayShow(category)) is = 'no';
        else {
          const isThere = found.has(id) || (isPreset(category) && !isNowhere(id));
          is = canAsk && isThere ? 'there' : 'may';
        }
        known.set(id, is);
      }
      return is;
    };
  }

  /** What the rail lacks, in the order to ask: what it would show first, first. */
  function questionsOf(
    hasList: (id: SalonCategoryId) => boolean,
    year: FilmYear,
  ): readonly Question[] {
    const years = kind === 'movie' ? Array.from({ length: FILM_YEARS }, (_, n) => year - n) : [];
    const genres = THEMES_OF[kind].filter((theme) => GENRES_OF[kind][theme] !== undefined);
    /** Not asked for a group whose lists say nothing: every title without a mark would answer. */
    const groups: readonly SalonGroup[] = [
      ...LANGUAGES,
      ...(['sub', 'unsaid'] as const).filter((group) =>
        THEMES_OF[kind].some((theme) => hasList(salonCategory(kind, group, theme).id)),
      ),
    ];
    const isLacking = (group: SalonGroup, about: ThemeId | FilmYear): boolean => {
      const category = salonCategory(kind, group, about);
      return !hasList(category.id) && !found.has(category.id) && mayShow(category);
    };
    const ask = (group: SalonGroup, about: ThemeId | FilmYear): Question => ({
      category: salonCategory(kind, group, about),
    });
    return [
      ...years.filter((one) => isLacking('all', one)).map((one) => ask('all', one)),
      ...(isLacking('all', 'top') ? [ask('all', 'top')] : []),
      ...groups.flatMap((group) => [
        ...(isLacking(group, 'new') ? [ask(group, 'new')] : []),
        ...(['general' as const, ...genres].some((theme) => isLacking(group, theme))
          ? [{ ...ask(group, 'general'), themes: genres }]
          : []),
      ]),
      ...(isLacking('ar', 'dubbed') ? [ask('ar', 'dubbed')] : []),
      ...(isLacking('all', 'adult') ? [ask('all', 'adult')] : []),
      ...years.flatMap((one) =>
        LANGUAGES.filter((group) => isLacking(group, one)).map((group) => ask(group, one)),
      ),
    ];
  }

  async function ask(
    hasList: (id: SalonCategoryId) => boolean,
    year: FilmYear,
    signal: AbortSignal,
    changed: () => void,
  ): Promise<void> {
    refresh();
    const mine = from;
    const startedAt = clock.monotonic();
    const isOver = (): boolean => signal.aborted || from !== mine || drawnFrom() !== mine;
    let count = 0;
    /**
     * By server, a question that an account had titles for. Its neighbour is asked it too, though the
     * answer is known: the same one proves that both have the same lists, and then it is asked no more.
     */
    const proofs = new Map<SourceKey, Question>();
    for (const id of asked.get()) {
      const before = found.size;
      const server = account(id)?.sourceKey;
      const proof = server && proofs.get(server);
      const lacking = questionsOf(hasList, year);
      const all = proof === undefined || lacking.length === 0 ? lacking : [proof, ...lacking];
      for (const question of all) {
        const { category, themes } = question;
        if (said.get(category.id)?.has(id) === true) continue;
        const what: AsksWhat = {
          ...{ category, where: whereOfEntry(category, year), lists: null },
          ...(themes === undefined ? {} : { countGenres: true }),
        };
        const together = answers.whoIsAsked(what).find((one) => one.all.includes(id));
        const note = (): void => {
          said.set(category.id, new Set([...(said.get(category.id) ?? []), id]));
        };
        if (together === undefined) {
          // Its library hides what is asked, or its index is too old to answer. One without an index, or
          // whose lists nobody has read, says nothing.
          if (indexes.refOf(id) !== null && rail.categories(id).length > 0) note();
          continue;
        }
        if (together.first !== id) {
          // Its neighbour was asked before it, for both.
          if (said.get(category.id)?.has(together.first) === true) note();
          continue;
        }
        count += 1;
        try {
          const page = await answers
            .of(together, what, (genres) => {
              if (isOver() || genres === null) return;
              for (const theme of themes ?? []) {
                const has = (GENRES_OF[kind][theme] ?? []).some((genre) => genres.has(genre));
                if (has) found.add(salonCategory(kind, category.group, theme).id);
              }
            })
            .page(0, 1, signal);
          if (isOver()) return;
          note();
          if (page === null || page.total === 0) continue;
          found.add(category.id);
          if (server !== undefined && !proofs.has(server)) proofs.set(server, question);
        } catch {
          // Silent, or it refuses: nothing more is asked of it now.
          if (isOver()) return;
          break;
        }
      }
      if (found.size > before) changed();
    }
    if (count === 0) return;
    const ms = Math.round(clock.monotonic() - startedAt);
    log.info('Salon’s rail: the indexes have been asked', { questions: count, ms, kind });
  }

  return { now, ask };
}
