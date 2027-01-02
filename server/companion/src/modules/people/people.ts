// The film database, asked when a page opens (UI-23; US-75; ADR-0024 §9.2): who plays in a title, and
// what somebody plays in. Beside the passes, which ask about the catalogue at night (../tmdb):
//
// - On a connection of its own, 4 requests a second at most, and while an index is built too: one weighs
//   a few KB. A 429 stops them for the time it says.
// - Two who ask the same thing share one request. A question has 10 s in all, its wait included.
// - Answers stay in this process's memory alone: 7 days, 4 MB. The start of a build empties it, and
//   while one runs an answer stays for a minute, for the questions of the page that asked: the process
//   has little room then (search-index/DESIGN.md §12). So does each stretch of the passes, when it
//   starts and at each index file that it writes again. A failure is never kept, nor taken for "none".
// - Without the owner's key, or without the notice in About, nothing is asked and nothing stays.
//
// The log has numbers and codes, never whom or what somebody looked at.
import { Agent } from 'node:https';
import type { PersonId, Result, SmartKind } from '@salon/core/domain';
import type { CastMember, Clock, Logger } from '@salon/core/ports';
import type { TmdbKey } from '../../tmdb-key.ts';
import { giveMemoryBack } from '../search-index/collect-garbage.ts';
import { createTmdbClient, type TmdbClient, type TmdbFailure } from '../tmdb/client.ts';
import { playersOf, somebodyOf, type Player, type Somebody } from './credits.ts';
import { createKept } from './kept.ts';
import { createPersonIds } from './person-id.ts';

const DAY_MS = 24 * 60 * 60_000;
/** TMDB allows six months. Nobody needs a page's actors to be older than a week. */
export const KEEPS_MS = 7 * DAY_MS;
export const KEEPS_IN_BUILD_MS = 60_000;
export const KEEPS_BYTES = 4 * 1024 * 1024;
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
    /** One that it gave, and the film database has nobody of it any more, or marks them as adult. */
    | 'nobody';
}

export interface People {
  /** There is a key that TMDB hasn't refused, and About names TMDB. */
  isOn(): boolean;
  /** `film`: the film database's number of the title. */
  castOf(kind: SmartKind, film: number): Promise<Result<readonly CastMember[], Silence>>;
  personOf(person: PersonId): Promise<Result<Somebody, Silence | Nobody>>;
  /** Something else needs the process's memory now: what is kept goes. */
  makeRoom(): void;
  /** An index is built from now on: what is kept goes too. */
  buildStarts(): void;
  buildEnds(): void;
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
}

/** null: an answer too, that TMDB has nobody and nothing of that number. */
type Known = readonly Player[] | Somebody | null;
type Read<T> = Result<T | null, TmdbFailure>;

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
  const kept = createKept<Known>(KEEPS_BYTES, clock);
  /** What is being asked, by the name that its answer is kept under. */
  const asked = new Map<string, Promise<Result<Known, Silence>>>();
  const closing = new AbortController();
  let client: { readonly token: string; readonly of: TmdbClient } | undefined;
  /** TMDB's own word, on the clock that never goes back. */
  let notBefore = -Infinity;
  let isBuilding = false;
  /** As it comes, and not as it was asked for: a build may have started meanwhile. */
  const keepsFor = (): number => (isBuilding ? KEEPS_IN_BUILD_MS : KEEPS_MS);

  const makeRoom = (): void => {
    const held = kept.bytes();
    kept.clear();
    // Left to itself, the engine would keep it: this thread does next to nothing meanwhile.
    if (held >= WORTH_BYTES) giveMemoryBack();
  };

  const isOn = (): boolean => hasNotice && key?.state() === 'present' && !closing.signal.aborted;

  function clientFor(token: string): TmdbClient {
    if (client?.token === token) return client.of;
    client?.of.close();
    const { agent = new Agent({ keepAlive: true, maxSockets: 1, timeout: IDLE_MS }) } = deps;
    const of = createTmdbClient({ token, clock, agent, maxAnswerBytes: MAX_ANSWER_BYTES });
    client = { token, of };
    return of;
  }

  /** Why there is no answer: what the log and the device are told of it. */
  function problemOf(what: string, failure: TmdbFailure): Silence {
    if (failure.code === 'refused') key?.refused();
    log.warn('film database page question failed', { what, code: failure.code });
    if (failure.code !== 'limited') return { code: 'silent' };
    notBefore = Math.max(notBefore, clock.monotonic() + failure.waitMs);
    return { code: 'silent', retryAfterMs: failure.waitMs };
  }

  async function askFor<T extends Known>(
    what: string,
    name: string,
    token: string,
    read: (client: TmdbClient, signal: AbortSignal) => Promise<Read<T>>,
  ): Promise<Result<Known, Silence>> {
    const limit = new AbortController();
    const cancel = clock.after(QUESTION_MS, () => {
      limit.abort();
    });
    const from = clock.monotonic();
    try {
      const signal = AbortSignal.any([closing.signal, limit.signal]);
      const answer = await read(clientFor(token), signal);
      if (!answer.ok && answer.error.code !== 'not-found') {
        return { ok: false, error: problemOf(what, answer.error) };
      }
      key?.accepted();
      const value = answer.ok ? answer.value : null;
      kept.put(name, value, weightOf(value), keepsFor());
      const ms = Math.round(clock.monotonic() - from);
      log.info('film database page question answered', { what, ms });
      return { ok: true, value };
    } finally {
      cancel();
    }
  }

  /** What is known under this name, or what TMDB says now. */
  async function known<T extends Known>(
    what: string,
    number: number,
    read: (client: TmdbClient, signal: AbortSignal) => Promise<Read<T>>,
  ): Promise<Result<T | null, Silence>> {
    const name = `${what} ${number}`;
    const token = isOn() ? key?.read() : undefined;
    if (token === undefined) {
      // Taken away, or refused: what came by it goes too.
      kept.clear();
      return { ok: false, error: { code: 'silent' } };
    }
    const had = kept.get(name);
    if (had !== undefined) return { ok: true, value: had as T | null };
    const wait = notBefore - clock.monotonic();
    if (wait > 0) return { ok: false, error: { code: 'silent', retryAfterMs: wait } };
    let asking = asked.get(name);
    if (asking === undefined) {
      asking = askFor(what, name, token, read).finally(() => asked.delete(name));
      asked.set(name, asking);
    }
    return asking as Promise<Result<T | null, Silence>>;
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

  return {
    isOn,
    async castOf(kind, film) {
      const players = await known(kind, film, async (from, signal) => {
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
      const somebody = await known(
        'person',
        number,
        async (from, signal): Promise<Read<Somebody>> => {
          const params = { ...IN_ENGLISH, append_to_response: 'combined_credits' };
          const answer = await from.get(`person/${number}`, params, signal);
          if (!answer.ok) return answer;
          const read = somebodyOf(answer.value);
          return read === undefined ? BAD_ANSWER : { ok: true, value: read };
        },
      );
      if (!somebody.ok) return somebody;
      return somebody.value === null ? nobody('nobody') : { ok: true, value: somebody.value };
    },
    makeRoom,
    buildStarts() {
      isBuilding = true;
      makeRoom();
    },
    buildEnds() {
      isBuilding = false;
    },
    close() {
      closing.abort();
      client?.of.close();
      kept.clear();
    },
    bytes: () => kept.bytes(),
  };
}
