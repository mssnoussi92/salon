// What the saved accounts have together (US-67, US-69b; ADR-0020 §4, §10, §11): the composition
// root's part, in the first download. It answers whether Live TV is grouped (CORE-19d's setting,
// read with the view before the shell mounts: ./several-accounts.ts) and fetches the lists and the
// library across the accounts, a lazy chunk (./grouped-live-parts.ts, 04 B7), the first time a screen
// that shows them opens with two or more saved accounts: Live TV, a film's or a series' page, the
// player, and Home, Movies and Series as they come. With one, nothing loads and each is as before.
// The chunk also holds every saved server's content-language choices, which Settings → Content
// languages shows and changes (US-68): one instance, so no two screens disagree. The zap lists Live
// TV hands the player are kept with their rows in the root's `zap` (US-67b), for other sources and
// the list over the video.
// Films and series by language and by year (US-74) are there with one saved account too, for Movies and Series
// (`salonTitles`): they have the parts then, and no other screen changes.
// Salon's own categories of Live TV (US-72) are a chunk beside it (./salon-live-parts.ts), over the same
// parts, for every look; what the household chose about them is a third, which Settings has too.
// The actors (US-75) are a chunk over them as well (./people-parts.ts), with one saved account too.
import type {
  AcrossAccounts,
  GroupedLists,
  GroupedZapLists,
  LiveAccounts,
  LoadLanguageServers,
} from '@salon/ui';
import type { GroupedLiveSetting, People, SmartSettingDeps } from '@salon/core/app';
import type { GroupedParts, GroupedPartsDeps } from './grouped-live-parts.ts';
import type { PeopleHome, PeoplePartDeps } from './people-parts.ts';
import type { SalonChoicesPart } from './salon-choices.ts';
import type { SalonLiveDeps, SalonLiveParts } from './salon-live-parts.ts';
import type { SalonIndexes, SalonTitlesParts, SalonTitlesPartsDeps } from './salon-titles-parts.ts';

export interface GroupedLiveDeps extends GroupedPartsDeps {
  /** What Salon's own categories need besides. */
  readonly salon: Pick<SalonLiveDeps, 'replacedSince' | 'maxCategoryBytes'> &
    Pick<SmartSettingDeps, 'db'> &
    Pick<SalonTitlesPartsDeps, 'lifecycle'> & {
      /** The search's indexes, for films and series, and for the actors. Rejects when they didn't load. */
      readonly home: () => Promise<SalonIndexes & PeopleHome>;
      /** The home server knows where films were made (`features.titleOrigins`). */
      readonly offersOrigins: () => boolean;
    };
  /** CORE-19d: whether Live TV is grouped now. */
  readonly setting: Pick<GroupedLiveSetting, 'enabled'>;
  readonly view: GroupedPartsDeps['view'] & LiveAccounts['view'];
  /** Where Live TV keeps its grouped zap lists' rows (US-67b). */
  readonly zap: Pick<GroupedZapLists, 'keep'>;
}

export interface GroupedLiveSlot {
  /** Live TV's `accounts` dep. */
  readonly live: LiveAccounts;
  /** The lists once loaded (the player's list over the video, US-67b); null before. */
  readonly loaded: () => GroupedLists | null;
  /** Settings → Content languages' `servers`: null with one saved account. */
  readonly languages: LoadLanguageServers;
  /**
   * AppServices' `across` (US-69b): the household's library and the film and series rails too; for
   * the root's own, all the parts (Search, US-37).
   */
  readonly across: {
    readonly load: () => Promise<GroupedParts | null>;
    readonly loaded: () => GroupedParts | null;
  } & AcrossAccounts;
  /**
   * Salon's own films and series: null as `live.salon`, but with one saved account there too once the home
   * server knows where films were made, or did the last time. Never rejects.
   */
  readonly salonTitles: () => Promise<SalonTitlesParts | null>;
  /** They would be there when asked now: with one saved account, the home server says that it has the years. */
  readonly offersSalonTitles: () => boolean;
  /** The actors (US-75), made once: null when it didn't load, and the next page tries again. Never rejects. */
  readonly people: () => Promise<People | null>;
  /** Salon's own categories, as chosen. */
  readonly choices: {
    /** For Settings: null with one saved account, or when it didn't load. Never rejects. */
    readonly get: () => Promise<SalonChoicesPart | null>;
    /** Read again after an import; nothing when nobody has them yet. */
    readonly reload: () => Promise<void>;
  };
  /** The root's stop: the lists let go, before the library and the account services. */
  dispose(): void;
}

/** The chunk's loader; a test gives its own. */
export type LoadGroupedParts = () => Promise<{
  readonly createGroupedParts: (deps: GroupedPartsDeps) => GroupedParts;
}>;

const loadParts: LoadGroupedParts = () => import('./grouped-live-parts.ts');

/** The same of Salon's own categories. */
export type LoadSalonLive = () => Promise<{
  readonly createSalonLive: (
    deps: SalonLiveDeps,
    parts: Pick<GroupedParts, 'languages' | 'turns'>,
  ) => SalonLiveParts;
}>;

const loadSalonLive: LoadSalonLive = () => import('./salon-live-parts.ts');

/** The same of films and series. */
export type LoadSalonTitles = () => Promise<{
  readonly createSalonTitlesParts: (
    deps: SalonTitlesPartsDeps,
    parts: GroupedParts,
    home: SalonIndexes,
  ) => SalonTitlesParts | Promise<SalonTitlesParts>;
}>;

const loadSalonTitles: LoadSalonTitles = () => import('./salon-titles-parts.ts');

/** And of the actors. */
export type LoadPeople = () => Promise<{
  readonly createPeoplePart: (
    deps: PeoplePartDeps,
    parts: GroupedParts,
    home: PeopleHome,
  ) => People;
}>;

const loadPeople: LoadPeople = () => import('./people-parts.ts');

/** And of what the household chose about them. */
export type LoadSalonChoices = () => Promise<{
  readonly createSalonChoicesPart: (deps: SmartSettingDeps) => Promise<SalonChoicesPart>;
}>;

const loadSalonChoices: LoadSalonChoices = () => import('./salon-choices.ts');

export function createGroupedLiveSlot(
  deps: GroupedLiveDeps,
  load: LoadGroupedParts = loadParts,
  loadSalon: LoadSalonLive = loadSalonLive,
  loadChoices: LoadSalonChoices = loadSalonChoices,
  loadTitles: LoadSalonTitles = loadSalonTitles,
  loadActors: LoadPeople = loadPeople,
): GroupedLiveSlot {
  let parts: GroupedParts | null = null;
  let making: Promise<GroupedParts | null> | null = null;
  let choosing: Promise<SalonChoicesPart | null> | null = null;
  let disposed = false;
  const several = (): boolean => deps.accounts.get().length >= 2;
  /** Made for one saved account: for its films by language alone. */
  let areOnes = false;
  const loaded = (): GroupedParts | null => {
    if (several()) areOnes = false;
    return areOnes ? null : parts;
  };
  /** The chunk's parts, made once; null with one saved account, or when it didn't load. */
  const made = (): Promise<GroupedParts | null> =>
    several() || loaded() !== null ? makeParts() : Promise.resolve(null);
  function makeParts(): Promise<GroupedParts | null> {
    if (parts !== null || disposed) return Promise.resolve(parts);
    making ??= load().then(
      (chunk) => {
        if (disposed) return null;
        areOnes = !several();
        parts = chunk.createGroupedParts(deps);
        return parts;
      },
      (caught: unknown) => {
        // A chunk that didn't load (the server updated, the network): the account in use's
        // Live TV, library and choices; the next opening tries again.
        making = null;
        deps.log.warn('grouped live: the lists did not load', {
          kind: caught instanceof Error ? caught.name : typeof caught,
        });
        return null;
      },
    );
    return making;
  }
  const didNotLoad = (caught: unknown): null => {
    deps.log.warn('grouped live: a part of Salon’s did not load', {
      kind: caught instanceof Error ? caught.name : typeof caught,
    });
    return null;
  };
  const choices = (): Promise<SalonChoicesPart | null> =>
    several() ? chosen() : Promise.resolve(null);
  function chosen(): Promise<SalonChoicesPart | null> {
    if (disposed) return Promise.resolve(null);
    choosing ??= loadChoices()
      .then((chunk) =>
        chunk.createSalonChoicesPart({ db: deps.salon.db, clock: deps.clock, log: deps.log }),
      )
      .catch((caught: unknown) => {
        choosing = null;
        return didNotLoad(caught);
      });
    return choosing;
  }
  /** One of Salon's own over the same parts, made once; null as `made`. */
  function oneOfSalon<T extends { dispose(): void }>(
    load: () => Promise<(grouped: GroupedParts, chosen: SalonChoicesPart) => T | Promise<T>>,
  ) {
    let part: T | null = null;
    let makingPart: Promise<T | null> | null = null;
    async function makePart(alsoForOne: boolean): Promise<T | null> {
      try {
        if (alsoForOne && !several() && !deps.salon.offersOrigins()) {
          if (!(await years()).value.get()) return null;
        }
        const grouped = await (alsoForOne ? makeParts() : made());
        if (grouped === null) return null;
        const [make, choice] = await Promise.all([load(), chosen()]);
        if (choice === null) return null;
        const one = await make(grouped, choice);
        if (disposed) {
          one.dispose();
          return null;
        }
        part = one;
        return one;
      } catch (caught) {
        return didNotLoad(caught);
      }
    }
    return {
      get: (alsoForOne = false): Promise<T | null> => {
        if (!alsoForOne && !several() && loaded() === null) return Promise.resolve(null);
        if (part !== null) return Promise.resolve(part);
        makingPart ??= makePart(alsoForOne).finally(() => (makingPart = null));
        return makingPart;
      },
      dispose() {
        part?.dispose();
        part = null;
      },
    };
  }
  const salonLive = oneOfSalon(async () => {
    const { createSalonLive } = await loadSalon();
    return (grouped, chosen) =>
      createSalonLive({ ...deps, ...deps.salon, choices: chosen }, grouped);
  });
  const years = async () =>
    (await import('./salon-years.ts')).openYears({ ...deps, db: deps.salon.db });
  const salonTitles = oneOfSalon(async () => {
    const [chunk, home, hadYears] = await Promise.all([loadTitles(), deps.salon.home(), years()]);
    return (grouped, chosen) =>
      chunk.createSalonTitlesParts(
        { ...deps, ...deps.salon, choices: chosen, hadYears },
        grouped,
        home,
      );
  });
  let people: People | undefined;
  return {
    live: {
      view: deps.view,
      grouped: deps.setting.enabled,
      several,
      zap: deps.zap,
      lists: () => made().then((each) => each?.live ?? null),
      salon: () => salonLive.get(),
    },
    loaded: () => loaded()?.live ?? null,
    languages: () => made().then((each) => each?.languages ?? null),
    across: { load: made, loaded, missing: () => parts === null && several() },
    salonTitles: () => salonTitles.get(true),
    offersSalonTitles: () => several() || deps.salon.offersOrigins(),
    async people() {
      try {
        const [chunk, home, grouped] = await Promise.all([
          loadActors(),
          deps.salon.home(),
          makeParts(),
        ]);
        if (disposed || grouped === null) return null;
        return (people ??= chunk.createPeoplePart({ ...deps, ...deps.salon }, grouped, home));
      } catch (caught) {
        return didNotLoad(caught);
      }
    },
    choices: { get: choices, reload: async () => (await choosing)?.load() },
    dispose() {
      disposed = true;
      people?.dispose();
      salonLive.dispose();
      salonTitles.dispose();
      parts?.dispose();
      parts = null;
    },
  };
}
