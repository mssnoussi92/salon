// The RouteSelector (US-43; PRD US-43 AC1–AC3, US-28 AC1–AC4; 03 §3.4.5, §3.7; ADR-0005 §3, §4;
// DESIGN.md §17): which way a source plays on this device, and the playability answer a card or a
// detail page reads before Play (MOV-04). It takes the capability table's first matching rule
// (PLT-03's data, `selectRule`) and refines its routes at run time, in this order:
//   1. Prerequisites. A `direct` route whose engine can't run here is dropped (no hls.js without
//      Media Source Extensions: `PlayerEngineFactory.isAvailable`), and a `relay` route unless the
//      server offers it (`features.relay`, Later).
//   2. The native fallback. When step 1 dropped every in-app route the rule listed and the
//      element says it may play the container (`canPlayType` 'maybe' or 'probably'), the built-in
//      `<video>` takes the dropped engine's place (US-43 AC1: "the built-in player when it can
//      play the stream type"), as `unknown`.
//   3. Demotions. A route moves behind every other one, never out of the list (US-28 AC4: the
//      user can always try): a route that failed here before with a format error (a learned
//      failure, US-28 AC3), and an `html5` route the element says it can't play (`canPlayType`
//      answers '' for the container; a `verified` route keeps its place). A demoted route is
//      `unknown`.
// `canPlayType` never promotes a route: Chromium answers 'maybe' for HLS (desktop Chrome with its
// native HLS, Chrome on Android), and the table, not the probe, keeps live on hls.js there
// (OD-08): the owner's paths (the Fold 4 and desktop Chrome: live through hls.js, MP4 through
// html5; Firefox the same) keep their routes.
//
// Learned failures are `CapabilityMemo` records in `salon-library/capabilityMemo`, keyed by
// profile, container, codecs and engine. A codec the source didn't carry is '' and stands for any
// codec of that container: `resolvePlayback` gives no codecs today, so a memo covers the container
// on that engine, and the grid and the detail page (which may know the codecs) agree. Live is
// never remembered: its container is always HLS, and one channel's failure would demote hls.js
// for every channel (PLY-01d brief §11, TL). A memo from another `dataVersion` is ignored, so a
// data fix isn't hidden by an old failure. `forgetFailure` drops a memo once the same container
// and engine played (the controller calls it at the first frame), so one broken file doesn't mark
// its container for good. The memos load once at start (`load()`): `routes()` is synchronous.
// Without the library they last for the page.
//
// Nothing here reads, keeps, logs or stores a URL (03 §6.6): a memo holds the container, the
// codecs, the engine and two numbers; the logs name the container and the engine only.
import { mimeOf, selectRule, type MediaFacts } from '../../capabilities/index.ts';
import { toAppError, type ItemSummary, type MovieDetail } from '../../domain/index.ts';
import {
  ENGINE_IDS,
  writable,
  type BadgeCode,
  type CapabilityMemo,
  type CapabilityProfile,
  type CapabilityRule,
  type Clock,
  type Db,
  type DeviceInfo,
  type EngineId,
  type ExternalKind,
  type Logger,
  type PlaybackRoute,
  type PlaybackSource,
  type PlayerEngineFactory,
  type ReadableStore,
  type RouteSelector,
  type ServerCapabilities,
} from '../../ports/index.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import type { ForgetsFailures } from './types.ts';

/** Every v0.1 live route plays HLS: `PlaybackPrefs.liveFormat` is `m3u8` (DESIGN.md §6.1). */
const LIVE_CONTAINER = 'm3u8';
const STORE = LIBRARY_STORES.capabilityMemo;

/**
 * Before Play, on this device (US-28; UX §4.7, §4.8): `plays`; `may-not-play` (a badge that warns:
 * "Likely no sound: AC-3", the element doubts the container); `wont-play` here (another app comes
 * first, or nothing in the app can play it). Never blocking: Play or "Try here anyway" always
 * tries the in-app routes (US-28 AC4).
 */
export type PlayabilityVerdict = 'plays' | 'may-not-play' | 'wont-play';

/**
 * Why the verdict isn't `plays`. `container`: the table's rule for the container (MKV on the
 * iPhone); `codec`: a codec rule matched a codec the detail filled (AC-3, DTS; US-28 AC2);
 * `device`: the element says it can't play the container (`canPlayType` answers ''); `failed-before`:
 * a learned failure on this device (US-28 AC3); `no-engine`: the engine the table names can't run
 * here (hls.js without Media Source Extensions).
 */
export type PlayabilityReason = 'container' | 'codec' | 'device' | 'failed-before' | 'no-engine';

/** The playability answer for one item (US-28 badge, US-45a external actions). */
export interface Playability {
  readonly verdict: PlayabilityVerdict;
  /** Absent when it plays. */
  readonly reason?: PlayabilityReason;
  /** What `RouteSelector.badge` answers: null = no badge (US-28 AC3: unknown shows none). */
  readonly badge: BadgeCode | null;
  /** Lower case, for "MKV · Plays in VLC"; '' when the item names none. */
  readonly container: string;
  /** The codec a codec rule matched, lower case, for "Likely no sound: AC-3" (US-28 AC2). */
  readonly codec?: string;
  /** The refined routes in order: the first is the main action (UX §4.8 action row). */
  readonly routes: readonly PlaybackRoute[];
  /** The engine Play (or "Try here anyway") starts with; absent when no in-app route is left. */
  readonly engine?: EngineId;
  /**
   * The other apps the table lists for it, in order, once each: "Open in VLC" (US-28 AC1), "Copy
   * stream link" (US-45a). What this device really offers is `PlaybackController.externalOptions`.
   */
  readonly external: readonly ExternalKind[];
  /** Another app comes before every in-app route: "Open in …" is the main action (US-28 AC1). */
  readonly externalFirst: boolean;
}

/**
 * What `playability` reads besides the item: the container of a summary the item lacked, and the
 * codecs a detail filled. A `MovieDetail` is one, and so is an `Episode` (US-28: episode rows).
 */
export type PlayabilityFacts = Pick<MovieDetail, 'summary' | 'codecs'>;

/** The read side the screens use (`AppServices.playability`): no URL, so a card can ask. */
export interface PlayabilityService {
  /** For a film or an episode its container and the detail's codecs; a live channel is HLS. */
  playability(item: ItemSummary, detail?: PlayabilityFacts): Playability;
  /** Bumped when the learned failures load or change: what a badge shown earlier must redraw on. */
  readonly changes: ReadableStore<number>;
}

export interface RouteSelectorDeps {
  /** `engine.major` for the rules' engine ranges, `canPlayType`, and the engines' `isAvailable`. */
  readonly device: DeviceInfo;
  /** This device's profile: the memos' `profileId`, and the rules `playability` reads. */
  readonly profile: CapabilityProfile;
  /** `CapabilityTable.dataVersion`: a memo from another one is ignored. */
  readonly dataVersion: number;
  /** The controller's engine factories: a route whose engine isn't here, or can't run, is dropped. */
  readonly engines: readonly PlayerEngineFactory[];
  readonly clock: Clock;
  readonly log: Logger;
  /** `salon-library`; absent (it didn't open) = the memos last for the page. */
  readonly db?: Db;
  /** For `playability`'s relay routes (v0.2). Default: no server. */
  readonly server?: ReadableStore<ServerCapabilities | null>;
}

/** What `createRouteSelector` gives: the frozen RouteSelector, the playability read side, `load`. */
export interface RouteSelectorHandle extends RouteSelector, PlayabilityService, ForgetsFailures {
  /** Reads this profile's memos from `salon-library`. Never rejects: a failed read logs and goes on. */
  load(): Promise<void>;
}

type Demotion = 'device' | 'failed-before';

interface Refined {
  readonly rule: CapabilityRule | undefined;
  readonly routes: readonly PlaybackRoute[];
  /** Why each demoted route went to the back (the moved copies, by identity). */
  readonly demoted: ReadonlyMap<PlaybackRoute, Demotion>;
  /** A `direct` route the rule listed was dropped: its engine can't run here. */
  readonly engineMissing: boolean;
}

/** The parts of a source or an item a memo is matched on, lower case; a missing codec is ''. */
interface Facts {
  readonly container: string;
  readonly video: string;
  readonly audio: string;
}

const lower = (value: string | undefined): string =>
  value === undefined ? '' : value.toLowerCase();

const factsOf = (media: MediaFacts): Facts => ({
  container: lower(media.container),
  video: lower(media.codecs?.video),
  audio: lower(media.codecs?.audio),
});

const keyOf = (m: CapabilityMemo): string =>
  JSON.stringify([m.profileId, m.container, m.video, m.audio, m.engine]);

/** The store's key path (library-db.ts, version 1): `[profileId, container, video, audio, engine]`. */
const storeKey = (m: CapabilityMemo): readonly string[] => [
  m.profileId,
  m.container,
  m.video,
  m.audio,
  m.engine,
];

/** A memo's codec '' was learned without one: it stands for any codec of the container. */
const codecMatches = (learned: string, given: string): boolean =>
  learned === '' || learned === given;

/** The memo covers this profile, engine, container and codecs. */
const covers = (memo: CapabilityMemo, profileId: string, facts: Facts, engine: EngineId): boolean =>
  memo.profileId === profileId &&
  memo.engine === engine &&
  memo.container === facts.container &&
  codecMatches(memo.video, facts.video) &&
  codecMatches(memo.audio, facts.audio);

const isInApp = (route: PlaybackRoute): boolean => route.via !== 'external';

/** A stored record as a CapabilityMemo, checked field by field; undefined when it isn't one. */
function memoOf(row: unknown): CapabilityMemo | undefined {
  if (typeof row !== 'object' || row === null) return undefined;
  const { profileId, dataVersion, container, video, audio, engine, failedAt } = row as Record<
    string,
    unknown
  >;
  if (
    typeof profileId !== 'string' ||
    typeof dataVersion !== 'number' ||
    typeof container !== 'string' ||
    typeof video !== 'string' ||
    typeof audio !== 'string' ||
    typeof failedAt !== 'number' ||
    !(ENGINE_IDS as readonly unknown[]).includes(engine)
  ) {
    return undefined;
  }
  return { profileId, dataVersion, container, video, audio, engine: engine as EngineId, failedAt };
}

/** The external kinds of `routes`, in order, once each. */
function externalKinds(routes: readonly PlaybackRoute[]): readonly ExternalKind[] {
  const kinds: ExternalKind[] = [];
  for (const route of routes) {
    if (route.via === 'external' && !kinds.includes(route.external)) kinds.push(route.external);
  }
  return kinds;
}

/** The codec a codec rule matched (it matches only codecs the detail filled), lower case. */
function codecOf(rule: CapabilityRule | undefined, media: MediaFacts): string | undefined {
  if (rule === undefined) return undefined;
  const { audio, video } = media.codecs ?? {};
  if (rule.when.audio !== undefined && audio !== undefined) return audio.toLowerCase();
  if (rule.when.video !== undefined && video !== undefined) return video.toLowerCase();
  return undefined;
}

/** The answer for a series: it isn't played itself, its episodes are (US-33). */
const NOTHING_TO_PLAY: Playability = {
  verdict: 'plays',
  badge: null,
  container: '',
  routes: [],
  external: [],
  externalFirst: false,
};

/** The verdict, reason and badge for refined routes (DESIGN.md §17.2). */
function judge(refined: Refined, media: MediaFacts): Playability {
  const { rule, routes, demoted, engineMissing } = refined;
  const external = externalKinds(routes);
  const first = routes[0];
  const firstInApp = routes.find(isInApp);
  const codec = codecOf(rule, media);
  const ruled: PlayabilityReason = codec === undefined ? 'container' : 'codec';
  const engine =
    firstInApp === undefined || firstInApp.via === 'external' ? undefined : firstInApp.engine;
  const base = {
    container: lower(media.container),
    routes,
    external,
    externalFirst: first?.via === 'external',
    ...(engine === undefined ? {} : { engine }),
    ...(codec === undefined ? {} : { codec }),
  };
  if (firstInApp === undefined) {
    return {
      ...base,
      verdict: 'wont-play',
      reason: engineMissing ? 'no-engine' : ruled,
      badge: rule?.badge ?? (external.length > 0 ? 'plays-in-external' : 'format-unsupported'),
    };
  }
  const why = demoted.get(firstInApp);
  if (first?.via === 'external') {
    // The table put another app first (MKV on the iPhone), or a demotion moved the app behind it.
    return rule?.routes[0]?.via === 'external' || why === undefined
      ? { ...base, verdict: 'wont-play', reason: ruled, badge: rule?.badge ?? 'plays-in-external' }
      : { ...base, verdict: 'wont-play', reason: why, badge: 'plays-in-external' };
  }
  if (why === 'failed-before') {
    return { ...base, verdict: 'wont-play', reason: why, badge: 'format-unsupported' };
  }
  if (rule?.badge === 'format-unsupported') {
    return { ...base, verdict: 'wont-play', reason: ruled, badge: rule.badge };
  }
  if (rule?.badge !== undefined) {
    return { ...base, verdict: 'may-not-play', reason: ruled, badge: rule.badge };
  }
  if (why === 'device') {
    return { ...base, verdict: 'may-not-play', reason: why, badge: 'may-not-play' };
  }
  return { ...base, verdict: 'plays', badge: null };
}

/**
 * The app's RouteSelector (US-43). The composition root makes one with the controller's engines
 * and the `salon-library` Db, starts `load()`, hands it to the controller as `routes`, and to the
 * screens as `AppServices.playability`.
 */
export function createRouteSelector(deps: RouteSelectorDeps): RouteSelectorHandle {
  const { device, profile, dataVersion, clock, log, db } = deps;
  const memos = new Map<string, CapabilityMemo>();
  /** Keys learned or forgotten before `load()` read the library: the newer answer stays. */
  const touched = new Set<string>();
  let loaded = false;
  const changes = writable(0);
  const changed = (): void => changes.update((n) => n + 1);

  const runs = new Map<EngineId, boolean>();
  /** The engine is one of the app's and can run on this device (asked once per engine). */
  function canRun(engine: EngineId): boolean {
    let answer = runs.get(engine);
    if (answer === undefined) {
      answer = deps.engines.some((f) => f.id === engine && f.isAvailable(device));
      runs.set(engine, answer);
    }
    return answer;
  }

  const answers = new Map<string, '' | 'maybe' | 'probably'>();
  /** The element's `canPlayType` for the container; undefined for a container with no MIME row. */
  function elementSays(container: string): '' | 'maybe' | 'probably' | undefined {
    const mime = mimeOf(container);
    if (mime === undefined) return undefined;
    let answer = answers.get(mime);
    if (answer === undefined) {
      answer = device.canPlayType(mime);
      answers.set(mime, answer);
    }
    return answer;
  }

  function failedHere(profileId: string, facts: Facts, engine: EngineId): boolean {
    for (const memo of memos.values()) if (covers(memo, profileId, facts, engine)) return true;
    return false;
  }

  function demotion(
    route: PlaybackRoute,
    profileId: string,
    facts: Facts,
    says: string | undefined,
  ): Demotion | undefined {
    if (route.via !== 'direct') return undefined;
    if (failedHere(profileId, facts, route.engine)) return 'failed-before';
    if (route.engine === 'html5' && route.confidence !== 'verified' && says === '') return 'device';
    return undefined;
  }

  function refine(
    media: MediaFacts,
    rules: CapabilityProfile,
    server: ServerCapabilities | null,
  ): Refined {
    const rule = selectRule(rules, media, device.engine.major);
    const facts = factsOf(media);
    /** Where the first route dropped for its engine was: the native fallback takes its place. */
    let missingAt = -1;
    const kept: PlaybackRoute[] = [];
    for (const route of rule?.routes ?? []) {
      if (route.via === 'direct' && !canRun(route.engine)) {
        if (missingAt === -1) missingAt = kept.length;
      } else if (route.via !== 'relay' || server?.features.relay === true) {
        kept.push(route);
      }
    }
    const says = elementSays(facts.container);
    if (
      missingAt !== -1 &&
      !kept.some(isInApp) &&
      (says === 'maybe' || says === 'probably') &&
      canRun('html5')
    ) {
      kept.splice(missingAt, 0, { via: 'direct', engine: 'html5', confidence: 'unknown' });
    }
    const front: PlaybackRoute[] = [];
    const back: PlaybackRoute[] = [];
    const demoted = new Map<PlaybackRoute, Demotion>();
    for (const route of kept) {
      const why = demotion(route, rules.id, facts, says);
      if (why === undefined) {
        front.push(route);
      } else {
        const moved: PlaybackRoute = { ...route, confidence: 'unknown' };
        back.push(moved);
        demoted.set(moved, why);
      }
    }
    return { rule, routes: [...front, ...back], demoted, engineMissing: missingAt !== -1 };
  }

  function playability(item: ItemSummary, detail?: PlayabilityFacts): Playability {
    if (item.kind === 'series') return NOTHING_TO_PLAY;
    const live = item.kind === 'live';
    const container = live ? LIVE_CONTAINER : (item.container ?? detail?.summary?.container ?? '');
    const codecs = live ? undefined : detail?.codecs;
    const media: MediaFacts =
      codecs === undefined
        ? { mode: live ? 'live' : 'vod', container }
        : { mode: 'vod', container, codecs };
    return judge(refine(media, profile, deps.server?.get() ?? null), media);
  }

  /** Writes or deletes in the library; a failure logs its code and is otherwise ignored. */
  function store(write: (db: Db) => Promise<void>, what: string): Promise<void> {
    if (db === undefined) return Promise.resolve();
    return write(db).catch((caught: unknown) => {
      log.warn(`routes: could not ${what} a learned failure`, {
        code: toAppError(caught, 'save-library').code,
      });
    });
  }

  return {
    changes,

    async load() {
      if (db === undefined || loaded) return;
      loaded = true;
      let rows: unknown[];
      try {
        rows = await db.query<unknown>(STORE);
      } catch (caught) {
        log.warn('routes: could not read the learned failures', {
          code: toAppError(caught, 'start').code,
        });
        return;
      }
      let count = 0;
      for (const row of rows) {
        const memo = memoOf(row);
        if (memo === undefined || memo.profileId !== profile.id) continue;
        if (memo.dataVersion !== dataVersion || touched.has(keyOf(memo))) continue;
        memos.set(keyOf(memo), memo);
        count += 1;
      }
      log.info('routes: learned failures read', { count });
      if (count > 0) changed();
    },

    routes(source, rules, server) {
      // The rule reads the mode, the container and the codecs; never the URL.
      return [...refine(source, rules, server).routes];
    },

    badge(item, detail) {
      return playability(item, detail).badge;
    },

    playability,

    rememberFailure(source, engine) {
      const facts = factsOf(source);
      if (source.mode === 'live' || facts.container === '') {
        log.debug('routes: failure not remembered', { mode: source.mode, engine });
        return Promise.resolve();
      }
      const memo: CapabilityMemo = {
        profileId: profile.id,
        dataVersion,
        ...facts,
        engine,
        failedAt: clock.now(),
      };
      memos.set(keyOf(memo), memo);
      touched.add(keyOf(memo));
      changed();
      log.info('routes: format failure remembered', { container: facts.container, engine });
      return store((library) => library.put(STORE, memo), 'store');
    },

    forgetFailure(source: PlaybackSource, engine: EngineId) {
      if (source.mode === 'live') return Promise.resolve();
      const facts = factsOf(source);
      const gone = [...memos.values()].filter((memo) => covers(memo, profile.id, facts, engine));
      if (gone.length === 0) return Promise.resolve();
      for (const memo of gone) {
        memos.delete(keyOf(memo));
        touched.add(keyOf(memo));
      }
      changed();
      log.info('routes: learned failure forgotten', { container: facts.container, engine });
      return store(
        (library) =>
          library.tx([STORE], 'readwrite', async (t) => {
            for (const memo of gone) await t.delete(STORE, storeKey(memo));
          }),
        'forget',
      );
    },
  };
}
