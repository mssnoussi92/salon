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
// - **Few questions, one at a time,** 250 ms apart and 120 at most in one opening: the companion takes 600
//   a minute from a device, the pages of films among them. The next opening goes on where this one stopped.
//   An account is asked only what nobody has yet, one title a question; none in a language's "All genres"
//   is none in all that is narrower. Accounts with the same lists are asked once (./entry-answers.ts);
//   one that is silent for 3 s, or fails, is asked nothing more in that visit.
// - **What is known is kept by account,** with the index that gave it and what its library showed. When
//   either changes, that account alone is asked again, and what it had said stands until it has answered,
//   but for what its library hides now.
// - Logs carry counts and times: no entry, no account (rule 12).
import {
  DEFAULT_CONTENT_LANGUAGES,
  FILM_YEARS,
  GENRES_OF,
  salonCategory,
  salonCategoryOf,
  THEMES_OF,
  toAppError,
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
import {
  createEntryAnswers,
  type AsksWhat,
  type CountedGenres,
  type EntryAnswersDeps,
} from './entry-answers.ts';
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
  /** "All genres": the genres of its titles answer for the themes. */
  readonly countGenres?: true;
}

/** What one account's index has said: whether it has a title, by the entry's ID. */
interface Answers {
  /** Its server and its library: another one's answers say nothing. */
  readonly owner: string;
  /** The index that gave them, and what its library showed. */
  readonly from: string;
  readonly now: Map<SalonCategoryId, boolean>;
  /** Of the index or the library before: they stand until it has answered again. */
  readonly before: ReadonlyMap<SalonCategoryId, boolean>;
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
  const genres = THEMES_OF[kind].filter((theme) => GENRES_OF[kind][theme] !== undefined);
  /** The person's own pages go to the same server, which counts what a device asks in a minute. */
  const pause = (signal: AbortSignal): Promise<void> =>
    new Promise((resolve) => {
      const stop = clock.after(SALON_READING.railQuestionEveryMs, resolve);
      signal.addEventListener('abort', () => {
        stop();
        resolve();
      });
    });
  /** There before an index has said so: the years of OD-29, which the rail counts, and US-64's presets. */
  const isPreset = ({ group, about }: SalonCategory): boolean =>
    group === 'all'
      ? about === 'top' || typeof about === 'number'
      : group === 'ar' && about === 'dubbed';

  const known = new Map<AccountId, Answers>();

  /** Its index, and what its library shows; undefined while its choices are read, as at a switch. */
  function drawnFrom(id: AccountId): Pick<Answers, 'owner' | 'from'> | undefined {
    const one = account(id);
    if (one === undefined) return undefined;
    const { loaded, selection, showAdult, overrides } = languages.of(one.libraryKey).state.get();
    if (!loaded) return undefined;
    const byHand = overrides[kind].map((own) => `${own.categoryId} ${own.visibility}`).sort();
    const ref = indexes.refOf(id);
    return {
      owner: `${one.sourceKey} ${one.libraryKey}`,
      from: JSON.stringify([ref?.indexId, ref?.builtAt, selection, showAdult, byHand]),
    };
  }

  /** Each account by itself: what one of them has new says nothing of the others. */
  function refresh(): void {
    for (const id of known.keys()) if (account(id) === undefined) known.delete(id);
    for (const id of asked.get()) {
      const now = drawnFrom(id);
      const was = known.get(id);
      if (now === undefined || (was?.owner === now.owner && was.from === now.from)) continue;
      const before = was?.owner === now.owner ? new Map([...was.before, ...was.now]) : new Map();
      known.set(id, { ...now, now: new Map(), before });
    }
  }

  /** The account is known to show it: a language, or adult titles. */
  function shows(id: AccountId, { group, about }: SalonCategory): boolean {
    const libraryKey = account(id)?.libraryKey;
    if (libraryKey === undefined) return false;
    const { loaded, selection, showAdult } = languages.of(libraryKey).state.get();
    if (!loaded) return false;
    if (about === 'adult') return showAdult;
    const languagesOn = selection ?? DEFAULT_CONTENT_LANGUAGES;
    return !(group in languagesOn) || languagesOn[group as TrackLang];
  }
  const mayShow = (category: SalonCategory): boolean =>
    asked.get().some((id) => shows(id, category));

  /**
   * Nobody is known to show it, but an account's choices are still being read, as at a switch: what the
   * rail has of a language stays. Adult titles don't: they come back once the household is known to show
   * them, as the rail's adult lists do.
   */
  const isUnread = ({ about }: SalonCategory): boolean =>
    about !== 'adult' &&
    asked.get().some((id) => {
      const libraryKey = account(id)?.libraryKey;
      return libraryKey !== undefined && !languages.of(libraryKey).state.get().loaded;
    });

  /** What the account said last, also before its index or its library changed. */
  function lastSaid(id: AccountId, about: SalonCategoryId): boolean | undefined {
    const one = known.get(id);
    return one?.now.get(about) ?? one?.before.get(about);
  }
  const isFound = (category: SalonCategory): boolean =>
    asked
      .get()
      .some(
        (id) =>
          lastSaid(id, category.id) === true && indexes.refOf(id) !== null && shows(id, category),
      );
  /** Every account that is asked has said that it has none. */
  const isNowhere = (about: SalonCategoryId): boolean =>
    asked.get().every((id) => lastSaid(id, about) === false);
  /** By an index and a library of now: nobody else is asked whether it is there. */
  const isSure = (about: SalonCategoryId): boolean =>
    asked.get().some((id) => known.get(id)?.now.get(about) === true);

  function now(): ReturnType<IndexEntries['now']> {
    refresh();
    const canAsk = answers.isThere() && asked.get().some((id) => indexes.refOf(id) !== null);
    const drawn = new Map<SalonCategoryId, 'there' | 'may' | 'no'>();
    return (id) => {
      let is = drawn.get(id);
      if (is === undefined) {
        const category = salonCategoryOf(id);
        if (category === undefined) is = 'no';
        else if (!mayShow(category)) is = isUnread(category) ? 'may' : 'no';
        else {
          const isThere = isFound(category) || (isPreset(category) && !isNowhere(id));
          is = canAsk && isThere ? 'there' : 'may';
        }
        drawn.set(id, is);
      }
      return is;
    };
  }

  const yearsOf = (year: FilmYear): readonly FilmYear[] =>
    kind === 'movie' ? Array.from({ length: FILM_YEARS }, (_, n) => year - n) : [];

  /** What has no title either when this has none. */
  function narrowerThan({ group, about }: SalonCategory, year: FilmYear): readonly SalonCategory[] {
    const years = yearsOf(year);
    if (group === 'all') {
      const isYear = typeof about === 'number';
      return isYear ? LANGUAGES.map((one) => salonCategory(kind, one, about)) : [];
    }
    const those: readonly (ThemeId | FilmYear)[] =
      about === 'general'
        ? ['new', ...genres, ...(group === 'ar' ? ['dubbed' as const] : []), ...years]
        : about === 'new'
          ? years
          : [];
    return those.map((one) => salonCategory(kind, group, one));
  }

  /** What the account's index says, with all that follows from it. `counted`: for "All genres". */
  function note(
    id: AccountId,
    category: SalonCategory,
    has: boolean,
    year: FilmYear,
    counted: CountedGenres | null = null,
  ): void {
    const own = known.get(id)?.now;
    if (own === undefined) return;
    own.set(category.id, has);
    if (!has) for (const one of narrowerThan(category, year)) own.set(one.id, false);
    if (!has || counted === null) return;
    for (const theme of genres) {
      const is = (GENRES_OF[kind][theme] ?? []).some((genre) => counted.has(genre));
      own.set(salonCategory(kind, category.group, theme).id, is);
    }
  }

  /**
   * What the rail lacks. The years first, which are there before anybody has said so; then what it would
   * show first, but a language's "All genres" before what is narrower: none there answers for them.
   */
  function questionsOf(
    hasList: (id: SalonCategoryId) => boolean,
    year: FilmYear,
    pass: 'years' | 'rest',
  ): readonly Question[] {
    const years = yearsOf(year);
    /** Not asked for a group whose lists say nothing: every title without a mark would answer. */
    const groups: readonly SalonGroup[] = [
      ...LANGUAGES,
      ...(['sub', 'unsaid'] as const).filter((group) =>
        THEMES_OF[kind].some((theme) => hasList(salonCategory(kind, group, theme).id)),
      ),
    ];
    const isLacking = (group: SalonGroup, about: ThemeId | FilmYear): boolean => {
      const category = salonCategory(kind, group, about);
      return !hasList(category.id) && !isSure(category.id) && mayShow(category);
    };
    const ask = (group: SalonGroup, about: ThemeId | FilmYear): Question => ({
      category: salonCategory(kind, group, about),
    });
    if (pass === 'years') {
      return years.filter((one) => isLacking('all', one)).map((one) => ask('all', one));
    }
    return [
      ...(isLacking('all', 'top') ? [ask('all', 'top')] : []),
      ...groups.flatMap((group) => [
        ...(['general' as const, ...genres].some((theme) => isLacking(group, theme))
          ? [{ ...ask(group, 'general'), countGenres: true as const }]
          : []),
        ...(isLacking(group, 'new') ? [ask(group, 'new')] : []),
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
    const startedAt = clock.monotonic();
    let count = 0;
    /**
     * By server, a question that an account had titles for. Its neighbour is asked it too, though the
     * answer is known: the same one proves that both have the same lists, and then it is asked no more.
     */
    const proofs = new Map<SourceKey, Question>();
    /** Silent, or they refuse: nothing more is asked of them in this visit. */
    const failing = new Set<AccountId>();

    /** One account, what nobody has yet. False: nobody is asked anything more. */
    async function askOne(id: AccountId, pass: 'years' | 'rest'): Promise<boolean> {
      const own = known.get(id);
      if (own === undefined || failing.has(id)) return true;
      const isSame = (): boolean => {
        const now = drawnFrom(id);
        return known.get(id) === own && now?.from === own.from && now.owner === own.owner;
      };
      const server = account(id)?.sourceKey;
      const proof = server && proofs.get(server);
      const lacking = questionsOf(hasList, year, pass);
      const all = proof === undefined || lacking.length === 0 ? lacking : [proof, ...lacking];
      for (const { category, countGenres } of all) {
        if (own.now.has(category.id)) continue;
        const what: AsksWhat = {
          ...{ category, where: whereOfEntry(category, year), lists: null },
          ...(countGenres === undefined ? {} : { countGenres }),
        };
        const together = answers.whoIsAsked(what).find((one) => one.all.includes(id));
        if (together === undefined) {
          // Its library hides what is asked, or its index is too old to answer. One without an index, or
          // whose lists nobody has read, says nothing.
          if (indexes.refOf(id) !== null && rail.categories(id).length > 0) {
            note(id, category, false, year);
          }
          continue;
        }
        if (together.first !== id) {
          // Its neighbour was asked before it, for both.
          const theirs = known.get(together.first)?.now;
          const has = theirs?.get(category.id);
          if (has === undefined) continue;
          note(id, category, has, year);
          for (const { id: one } of has ? narrowerThan(category, year) : []) {
            const is = theirs?.get(one);
            if (is !== undefined) own.now.set(one, is);
          }
          continue;
        }
        if (count >= SALON_READING.railQuestions) return false;
        if (count > 0) await pause(signal);
        if (signal.aborted) return false;
        if (!isSame()) return true;
        count += 1;
        let counted: CountedGenres | null = null;
        try {
          const asks = answers.of(together, what, (genresOf) => {
            counted = genresOf;
          });
          const page = await asks.page(0, 1, signal);
          if (signal.aborted) return false;
          if (!isSame()) return true;
          const has = page !== null && page.total > 0;
          note(id, category, has, year, counted);
          if (has && server !== undefined && !proofs.has(server)) {
            proofs.set(server, { category, ...(countGenres === undefined ? {} : { countGenres }) });
          }
        } catch (caught) {
          if (signal.aborted) return false;
          failing.add(id);
          // "Later" is as true for the others.
          return toAppError(caught, 'search').retryAfterMs === undefined;
        }
      }
      return true;
    }

    function said(): void {
      if (count === 0) return;
      const ms = Math.round(clock.monotonic() - startedAt);
      log.info('Salon’s rail: the indexes have been asked', { questions: count, ms, kind });
    }

    for (const pass of ['years', 'rest'] as const) {
      for (const id of asked.get()) {
        const before = count;
        const goesOn = await askOne(id, pass);
        if (signal.aborted) return;
        if (count > before) changed();
        if (!goesOn) return said();
      }
    }
    said();
  }

  return { now, ask, haveSameLists: (a, b) => answers.haveSameLists(kind, a, b) };
}
