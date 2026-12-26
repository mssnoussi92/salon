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
// Salon's own categories of Live TV (US-72) are a chunk beside it (./salon-live-parts.ts), over the same
// parts: only a look that draws them asks for it.
import type {
  AcrossAccounts,
  GroupedLists,
  GroupedZapLists,
  LiveAccounts,
  LoadLanguageServers,
  SalonLive,
} from '@salon/ui';
import type { GroupedLiveSetting } from '@salon/core/app';
import type { GroupedParts, GroupedPartsDeps } from './grouped-live-parts.ts';
import type { SalonLiveDeps, SalonLiveParts } from './salon-live-parts.ts';

export interface GroupedLiveDeps extends GroupedPartsDeps {
  /** What Salon's own categories need besides. */
  readonly salon: Pick<SalonLiveDeps, 'replacedSince' | 'db' | 'maxCategoryBytes'>;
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
  ) => Promise<SalonLiveParts>;
}>;

const loadSalonLive: LoadSalonLive = () => import('./salon-live-parts.ts');

export function createGroupedLiveSlot(
  deps: GroupedLiveDeps,
  load: LoadGroupedParts = loadParts,
  loadSalon: LoadSalonLive = loadSalonLive,
): GroupedLiveSlot {
  let parts: GroupedParts | null = null;
  let making: Promise<GroupedParts | null> | null = null;
  let salon: SalonLiveParts | null = null;
  let makingSalon: Promise<SalonLive | null> | null = null;
  let disposed = false;
  const several = (): boolean => deps.accounts.get().length >= 2;
  /** The chunk's parts, made once; null with one saved account, or when it didn't load. */
  function made(): Promise<GroupedParts | null> {
    if (parts !== null) return Promise.resolve(parts);
    if (disposed || !several()) return Promise.resolve(null);
    making ??= load().then(
      (chunk) => {
        if (disposed) return null;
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
  /** Salon's own categories over the same parts, made once; null as `made`. */
  async function makeSalon(): Promise<SalonLive | null> {
    const grouped = await made();
    if (grouped === null) return null;
    try {
      const chunk = await loadSalon();
      const live = await chunk.createSalonLive({ ...deps, ...deps.salon }, grouped);
      if (disposed) {
        live.dispose();
        return null;
      }
      salon = live;
      return live;
    } catch (caught) {
      deps.log.warn('grouped live: Salon’s categories did not load', {
        kind: caught instanceof Error ? caught.name : typeof caught,
      });
      return null;
    }
  }
  function madeSalon(): Promise<SalonLive | null> {
    if (salon !== null) return Promise.resolve(salon);
    makingSalon ??= makeSalon().finally(() => (makingSalon = null));
    return makingSalon;
  }
  return {
    live: {
      view: deps.view,
      grouped: deps.setting.enabled,
      several,
      zap: deps.zap,
      lists: () => made().then((each) => each?.live ?? null),
      salon: madeSalon,
    },
    loaded: () => parts?.live ?? null,
    languages: () => made().then((each) => each?.languages ?? null),
    across: { load: made, loaded: () => parts, missing: () => parts === null && several() },
    dispose() {
      disposed = true;
      salon?.dispose();
      salon = null;
      parts?.dispose();
      parts = null;
    },
  };
}
