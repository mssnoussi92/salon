// The film database, asked when a page opens (UI-23; US-75; ADR-0024 §9.2): who plays in a title, what
// somebody plays in, and their photo. Beside the passes, which ask about the catalogue at night (../tmdb):
//
// - On a connection of its own, 4 requests a second at most, and while an index is built too: one weighs
//   a few KB. A 429 stops them for the time it says. The photos have connections of their own, to
//   another host (photo-client.ts), which has its own word to wait.
// - Two who ask the same thing share one request. Whoever asks has an answer after 10 s, whatever it
//   took: its wait, and two requests where one isn't enough.
// - Answers stay in this process's memory alone: 7 days, 4 MB, and 4 MB of photos. The start of a build
//   empties it, and while one runs an answer stays for a minute, for the questions of the page that
//   asked: the process has little room then (search-index/DESIGN.md §12). Each stretch of the passes
//   empties it too, when it starts and at each index file that it writes again. No photo is kept while
//   either runs. A failure is never kept, nor taken for "none".
// - Without the owner's key, or without the notice in About, nothing is asked and nothing stays. A key
//   that TMDB refuses gives a quick "silent" for an hour. Then one question tries it again for the whole
//   house, and only another no costs another hour: one odd answer doesn't take the actors away until the
//   passes have asked something.
//
// The log has numbers and codes, never whom or what somebody looked at.
import { Agent } from 'node:https';
import type { PersonId, Result, SmartKind } from '@salon/core/domain';
import type { CastMember, Clock, Logger, PhotoSize } from '@salon/core/ports';
import type { TmdbKey } from '../../tmdb-key.ts';
import { giveMemoryBack } from '../search-index/collect-garbage.ts';
import { createTmdbClient, type TmdbClient, type TmdbFailure } from '../tmdb/client.ts';
import { faceOf, playersOf, somebodyOf, type Face, type Player, type Somebody } from './credits.ts';
import { createKept, type Kept } from './kept.ts';
import { createPersonIds } from './person-id.ts';
import { createPhotoClient, type PhotoClientDeps } from './photo-client.ts';

const DAY_MS = 24 * 60 * 60_000;
/** A key that was refused: how long until a page tries it again. */
export const TRIES_AGAIN_MS = 60 * 60_000;
/** TMDB allows six months. Nobody needs a page's actors to be older than a week. */
export const KEEPS_MS = 7 * DAY_MS;
export const KEEPS_IN_BUILD_MS = 60_000;
export const KEEPS_BYTES = 4 * 1024 * 1024;
/** Some 400 photos of a row (UNVERIFIED): the faces of twenty pages. */
export const KEEPS_PHOTO_BYTES = 4 * 1024 * 1024;
/** The device waits for 12 (`FILM_DATABASE_TIMEOUT_MS`, core/app/companion). */
export const QUESTION_MS = 10_000;
/** A series of a thousand episodes, or an actor with a thousand titles, is more than the pass reads. */
const MAX_ANSWER_BYTES = 2 * 1024 * 1024;
/** Then the connection goes: the next page may open in an hour. */
const IDLE_MS = 15_000;
/** As `CAST` has them: names and roles aren't translated there. */
const IN_ENGLISH = { language: 'en-US' };
/** Less than this isn't worth a collection, which stops the thread for some 20 ms. */
const WORTH_BYTES = 1024 * 1024;

/** No answer, or no key. `retryAfterMs`: the film database said for how long. */
export interface Silence {
  readonly code: 'silent';
  readonly retryAfterMs?: number;
}
export interface Nobody {
  readonly code:
    /** An ID that this instance never gave. */
    | 'not-ours'
    /**
     * One that it gave, and the film database has nobody of it any more, or marks them as adult. Of a
     * photo: there is none.
     */
    | 'nobody';
}

export interface People {
  /** There is a key, and About names TMDB. A key that TMDB refuses is one too: it is silent then. */
  isOn(): boolean;
  /** `film`: the film database's number of the title. */
  castOf(kind: SmartKind, film: number): Promise<Result<readonly CastMember[], Silence>>;
  personOf(person: PersonId): Promise<Result<Somebody, Silence | Nobody>>;
  /** A JPEG. */
  photoOf(person: PersonId, size: PhotoSize): Promise<Result<Buffer, Silence | Nobody>>;
  /** Something else needs the process's memory now: what is kept goes. */
  makeRoom(): void;
  /** An index is built from now on: what is kept goes too. */
  buildStarts(): void;
  buildEnds(): void;
  /** The same for a stretch of the passes, where the answers stay but for the photos. */
  stretchStarts(): void;
  stretchEnds(): void;
  /** What is asked stops, and nothing is asked any more. */
  close(): void;
  /** For `health`. */
  bytes(): number;
}

export interface PeopleDeps {
  /** Undefined: SALON_TMDB is off. */
  readonly key: TmdbKey | undefined;
  readonly hasNotice: boolean;
  /** The one of the index IDs (config.ts). */
  readonly idKey: Buffer;
  readonly clock: Clock;
  readonly log: Pick<Logger, 'info' | 'warn'>;
  /** A test's: it connects to a server of its own. */
  readonly agent?: Agent;
  /** The same for the photos: where their server is. */
  readonly photosFrom?: PhotoClientDeps['to'];
}

/** null: an answer too, that TMDB has nobody and nothing of that number. */
type Known = readonly Player[] | Somebody | Face | null;
type Read<T> = Result<T | null, TmdbFailure>;

/** One of its two servers: what it is asked, what is kept of it, and its word to wait. */
interface Source<K> {
  readonly kept: Kept<K | null>;
  /** What is being asked, by the name that its answer is kept under. */
  readonly asked: Map<string, Promise<Result<K | null, Silence>>>;
  readonly weightOf: (known: K | null) => number;
  /** How long an answer that comes now stays. 0: not at all. */
  readonly keepsFor: () => number;
  /** On the clock that never goes back. */
  notBefore: number;
}

const SILENT = { ok: false, error: { code: 'silent' } } as const;
const BAD_ANSWER = { ok: false, error: { code: 'bad-answer' } } as const;
const nobody = (code: Nobody['code']) => ({ ok: false, error: { code } }) as const;

/** Text is counted as two bytes a letter, and what holds it, generously. */
const weightOf = (known: Known): number =>
  known !== null && 'titles' in known
    ? 400 + (known.titles.movie.size + known.titles.series.size) * 40
    : 200 + JSON.stringify(known).length * 2;

export function createPeople(deps: PeopleDeps): People {
  const { key, hasNotice, idKey, clock, log } = deps;
  const ids = createPersonIds(idKey);
  const closing = new AbortController();
  let client: { readonly token: string; readonly of: TmdbClient } | undefined;
  let isBuilding = false;
  let isStretching = false;
  /**
   * On the clock that never goes back: from when a page tries a refused key again. One that a pass found
   * refused is tried by the next page, and this is for what that one hears.
   */
  let triesAt = -Infinity;
  /** The one question that tries it now. */
  let trial: Promise<Result<unknown, Silence>> | undefined;
  // As an answer comes, and not as it was asked for: a build may have started meanwhile.
  const facts: Source<NonNullable<Known>> = {
    ...{ kept: createKept<Known>(KEEPS_BYTES, clock), asked: new Map(), weightOf },
    ...{ keepsFor: () => (isBuilding ? KEEPS_IN_BUILD_MS : KEEPS_MS), notBefore: -Infinity },
  };
  const photos: Source<Buffer> = {
    ...{ kept: createKept<Buffer | null>(KEEPS_PHOTO_BYTES, clock), asked: new Map() },
    weightOf: (photo) => 200 + (photo?.byteLength ?? 0),
    ...{ keepsFor: () => (isBuilding || isStretching ? 0 : KEEPS_MS), notBefore: -Infinity },
  };
  const photoClient = createPhotoClient({
    ...{ clock, idleMs: IDLE_MS },
    ...(deps.photosFrom && { to: deps.photosFrom }),
  });
  const clear = (): void => {
    facts.kept.clear();
    photos.kept.clear();
  };

  const bytes = (): number => facts.kept.bytes() + photos.kept.bytes();
  const makeRoom = (): void => {
    const held = bytes();
    clear();
    // Left to itself, the engine would keep it: this thread does next to nothing meanwhile.
    if (held >= WORTH_BYTES) giveMemoryBack();
  };

  const isOn = (): boolean =>
    hasNotice && !closing.signal.aborted && key !== undefined && key.state() !== 'missing';

  function clientFor(token: string): TmdbClient {
    if (client?.token === token) return client.of;
    client?.of.close();
    const { agent = new Agent({ keepAlive: true, maxSockets: 1, timeout: IDLE_MS }) } = deps;
    const of = createTmdbClient({ token, clock, agent, maxAnswerBytes: MAX_ANSWER_BYTES });
    client = { token, of };
    return of;
  }

  /** Why there is no answer: what the log and the device are told of it. */
  function problemOf(what: string, failure: TmdbFailure, source: { notBefore: number }): Silence {
    if (failure.code === 'refused') {
      key?.refused();
      triesAt = clock.monotonic() + TRIES_AGAIN_MS;
    }
    log.warn('film database page question failed', { what, code: failure.code });
    if (failure.code !== 'limited') return { code: 'silent' };
    source.notBefore = Math.max(source.notBefore, clock.monotonic() + failure.waitMs);
    return { code: 'silent', retryAfterMs: failure.waitMs };
  }

  async function askFor<K>(
    source: Source<K>,
    what: string,
    name: string,
    until: number,
    read: (signal: AbortSignal) => Promise<Read<K>>,
  ): Promise<Result<K | null, Silence>> {
    const from = clock.monotonic();
    const limit = new AbortController();
    const cancel = clock.after(until - from, () => {
      limit.abort();
    });
    try {
      const answer = await read(AbortSignal.any([closing.signal, limit.signal]));
      if (!answer.ok && answer.error.code !== 'not-found') {
        return { ok: false, error: problemOf(what, answer.error, source) };
      }
      const value = answer.ok ? answer.value : null;
      const keepsMs = source.keepsFor();
      if (keepsMs > 0) source.kept.put(name, value, source.weightOf(value), keepsMs);
      const ms = Math.round(clock.monotonic() - from);
      log.info('film database page question answered', { what, ms });
      return { ok: true, value };
    } finally {
      cancel();
    }
  }

  /** What somebody else asked already, for as long as this one can wait: it may have more time. */
  async function within<K>(
    asking: Promise<Result<K | null, Silence>>,
    until: number,
  ): Promise<Result<K | null, Silence>> {
    let cancel = (): void => undefined;
    const late = new Promise<Result<never, Silence>>((resolve) => {
      cancel = clock.after(until - clock.monotonic(), () => {
        resolve(SILENT);
      });
    });
    return Promise.race([asking, late]).finally(cancel);
  }

  /** What is known under this name, or what the film database says now. */
  async function known<K>(
    source: Source<K>,
    what: string,
    name: string,
    /** On the clock that never goes back: when whoever asks has to have an answer. */
    until: number,
    read: (token: string, signal: AbortSignal) => Promise<Read<K>>,
  ): Promise<Result<K | null, Silence>> {
    // A refused key is being tried: what comes of it is everybody's answer, so a page has one and not two.
    const tried = trial && (await within(trial, until));
    if (tried?.ok === false) return tried;
    const others = source.asked.get(name);
    if (others !== undefined) return within(others, until);
    const isRefused = key?.state() === 'refused';
    const token = isOn() ? key?.read() : undefined;
    // Taken away, or refused: what came by it goes too.
    if (token === undefined || isRefused) clear();
    if (token === undefined) return SILENT;
    const had = source.kept.get(name);
    if (had !== undefined) return { ok: true, value: had };
    const wait = source.notBefore - clock.monotonic();
    if (wait > 0) return { ok: false, error: { code: 'silent', retryAfterMs: wait } };
    if (isRefused && clock.monotonic() < triesAt) return SILENT;
    const asking = askFor(source, what, name, until, (signal) => read(token, signal)).finally(
      () => {
        source.asked.delete(name);
        if (isRefused) trial = undefined;
      },
    );
    source.asked.set(name, asking);
    if (isRefused) trial = asking;
    return asking;
  }

  /** One of its facts, by a number. `T` is what `read` makes of `what`, and no other name has it. */
  async function fact<T extends Known>(
    what: string,
    number: number,
    read: (client: TmdbClient, signal: AbortSignal) => Promise<Read<T>>,
    until = clock.monotonic() + QUESTION_MS,
  ): Promise<Result<T | null, Silence>> {
    const answer = await known(facts, what, `${what} ${number}`, until, async (token, signal) => {
      const said = await read(clientFor(token), signal);
      if (said.ok || said.error.code === 'not-found') key?.accepted();
      return said;
    });
    return answer as Result<T | null, Silence>;
  }

  async function playersIn(
    from: TmdbClient,
    path: string,
    signal: AbortSignal,
  ): Promise<Read<readonly Player[]>> {
    const answer = await from.get(path, IN_ENGLISH, signal);
    if (!answer.ok) return answer;
    const players = playersOf(answer.value);
    return players === undefined ? BAD_ANSWER : { ok: true, value: players };
  }

  const aboutPerson = async <T>(
    from: TmdbClient,
    number: number,
    params: Readonly<Record<string, string>>,
    read: (answer: unknown) => T | null | undefined,
    signal: AbortSignal,
  ): Promise<Read<T>> => {
    const answer = await from.get(`person/${number}`, { ...IN_ENGLISH, ...params }, signal);
    if (!answer.ok) return answer;
    const value = read(answer.value);
    return value === undefined ? BAD_ANSWER : { ok: true, value };
  };

  /** What an answer that is kept says of their photo. undefined: none speaks of them. */
  function keptFaceOf(number: number): Face | null | undefined {
    for (const what of ['person', 'face']) {
      const own = facts.kept.get(`${what} ${number}`);
      if (own !== undefined) return own as Somebody | Face | null;
    }
    // A row asks for its photos right after its cast: some hundred casts are looked through at the most.
    for (const cast of facts.kept.values()) {
      const its =
        Array.isArray(cast) && (cast as readonly Player[]).find((one) => one.number === number);
      if (its) return its;
    }
    return undefined;
  }

  return {
    isOn,
    async castOf(kind, film) {
      const players = await fact(kind, film, async (from, signal) => {
        if (kind === 'movie') return playersIn(from, `movie/${film}/credits`, signal);
        // Every season's. Of a series too long for that, those of its last season.
        const all = await playersIn(from, `tv/${film}/aggregate_credits`, signal);
        const isTooLarge = !all.ok && all.error.code === 'too-large';
        return isTooLarge ? playersIn(from, `tv/${film}/credits`, signal) : all;
      });
      if (!players.ok) return players;
      const cast = (players.value ?? []).map(({ number, name, role, photo }) => ({
        ...{ person: ids.idOf(number), name },
        ...(role === undefined ? {} : { role }),
        hasPhoto: photo !== undefined,
      }));
      return { ok: true, value: cast };
    },
    async personOf(person) {
      const number = ids.numberOf(person);
      if (number === undefined) return nobody('not-ours');
      const somebody = await fact('person', number, (from, signal) =>
        aboutPerson(from, number, { append_to_response: 'combined_credits' }, somebodyOf, signal),
      );
      if (!somebody.ok) return somebody;
      return somebody.value === null ? nobody('nobody') : { ok: true, value: somebody.value };
    },
    async photoOf(person, size) {
      const number = ids.numberOf(person);
      if (number === undefined) return nobody('not-ours');
      const until = clock.monotonic() + QUESTION_MS;
      // A device may have the row for longer than we have its cast: a restart, a build, seven days.
      // While the key is refused nothing is given that came by it, and a photo says nothing of the key.
      const had = key?.state() === 'present' ? keptFaceOf(number) : undefined;
      const face: Result<Face | null, Silence> =
        had === undefined
          ? await fact(
              'face',
              number,
              (from, signal) => aboutPerson(from, number, {}, faceOf, signal),
              until,
            )
          : { ok: true, value: had };
      if (!face.ok) return face;
      const path = face.value?.photo;
      if (path === undefined) return nobody('nobody');
      const photo = await known(
        photos,
        'photo',
        `${size} ${path}`,
        until,
        async (_token, signal) => {
          const answer = await photoClient.get(path, size, signal);
          if (!answer.ok) return answer;
          // A small one shares its memory with others, and would hold theirs for as long as it is kept.
          const own = Buffer.allocUnsafeSlow(answer.value.byteLength);
          answer.value.copy(own);
          return { ok: true, value: own };
        },
      );
      if (!photo.ok) return photo;
      return photo.value === null ? nobody('nobody') : { ok: true, value: photo.value };
    },
    makeRoom,
    buildStarts() {
      isBuilding = true;
      makeRoom();
    },
    buildEnds() {
      isBuilding = false;
    },
    stretchStarts() {
      isStretching = true;
      makeRoom();
    },
    stretchEnds() {
      isStretching = false;
    },
    close() {
      closing.abort();
      client?.of.close();
      photoClient.close();
      clear();
    },
    bytes,
  };
}
