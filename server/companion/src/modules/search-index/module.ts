// The search index over HTTP (CMP-03a, CMP-03b, CMP-05, US-64; ADR-0011 §1, §2, §7; US-37, US-26 AC5;
// DESIGN.md §2, §12): a device sends an account's login once, and asks how the build goes; the login
// ends with the build. Then it searches, a request for each account, asks for a smart category's
// titles in the same way, and reads a category that is too large for it, a page at a time. It may also
// ask who plays in one title, and for the titles with one of them (UI-23; ADR-0024 §9.2). Neither the
// query nor a filter nor a title nor a person is logged.
import { rm } from 'node:fs/promises';
import { CATALOGUE_KINDS, foldWords, parseIndexId, type Result } from '@salon/core/domain';
import type {
  Cast,
  CastRequest,
  LogFields,
  SearchRequest,
  SearchResults,
  ShelvesRequest,
  TitlesRequest,
} from '@salon/core/ports';
import {
  CastRequestSchema,
  CategoryPageQuerySchema,
  IndexBuildRequestSchema,
  SearchRequestSchema,
  ShelvesRequestSchema,
  TitlesRequestSchema,
} from '@salon/core/schemas';
import { splitXtreamAccount } from '@salon/core/sources/xtream';
import type { FastifyReply } from 'fastify';
import { ApiError } from '../../errors.ts';
import type { CompanionModule } from '../module.ts';
import { silence } from '../people/module.ts';
import { createFilmDatabase, startAfterPause } from '../tmdb/index.ts';
import { addressRuleOf } from './address.ts';
import { createIndexBuilds } from './builds.ts';
import { systemClock } from './clock.ts';
import { createIndexFiles } from './index-files.ts';
import { pageIn } from './pages.ts';
import { createResidents, type IndexFor } from './residents.ts';
import { createStartBuild } from './run-build.ts';
import { searchIn } from './search.ts';
import { shelvesIn } from './shelves.ts';
import { filmOf } from './title-film.ts';
import { titlesIn } from './titles.ts';
import { createServerDays } from './server-days.ts';
import type { BuildRequest, ReadProblem } from './types.ts';

/** An address and a login, each at its limit. */
export const BUILD_BODY_LIMIT = 2 * 1024;
export const BUILDS_PER_MINUTE = 10;
/** A build takes one to two minutes, most of it the provider's download. */
const RETRY_AFTER_S = 15;

/**
 * 03 §7.5. The excluded categories fill it: 458 of the largest account measured take 5 KB, and it
 * has room for 6,500 with IDs of 7 digits. A smart category's request has the same list, of one kind.
 */
export const SEARCH_BODY_LIMIT = 64 * 1024;
/**
 * A device searches each of its accounts at each letter: this is 90 letters a minute in 20 of them,
 * faster than a person types one by one. Measured with letters, all of it takes 9 s of the minute. A long
 * text that is pasted takes some five times as long as a letter (DESIGN.md §12). A loop is stopped.
 */
export const SEARCHES_PER_MINUTE = 1_800;
/**
 * The pages of a filter's titles, and the shelves of a rail, each counted by itself. A row that the
 * focus rests on asks every account that has something in it: 40 rows in a minute are 880 pages with 22
 * accounts, twice that with a second page of each. A page costs 5 to 30 ms (DESIGN.md §12).
 */
export const TITLES_PER_MINUTE = 1_800;
/** The longest list a device keeps is 189 pages (32 MB: core/data/index-pages.ts): nine of them. */
export const PAGES_PER_MINUTE = 1_800;

const MB = 1024 * 1024;

interface OfIndex {
  readonly Params: { readonly indexId: string };
}

interface OfCategory {
  readonly Params: OfIndex['Params'] & { readonly kind: string; readonly categoryId: string };
  readonly Querystring: { readonly offset: number; readonly limit: number };
}

export const index: CompanionModule = {
  name: 'index',
  features: ['searchIndex', 'titles', 'salonTitles', 'titleOrigins'],
  routes(app, { config, build, now, counts, tmdbKey, people }) {
    const { dir, budgetBytes, hmacKey } = config.index;
    const logOf = (module: string) => {
      const lineOf = (level: 'info' | 'warn') => (message: string, fields?: LogFields) => {
        app.log[level]({ module, ...fields }, message);
      };
      return { info: lineOf('info'), warn: lineOf('warn') };
    };
    const log = logOf('index');
    const files = createIndexFiles({ dir, budgetBytes, now });
    // Production alone has the memory for a build beside the indexes that stay (ADR-0011 §6).
    const isRoomy = config.instance === 'prod';
    /** A build runs, and there is no room for two indexes beside it. */
    const isShort = (): boolean => !isRoomy && builds.count() > 0;
    const residents = createResidents({ dir, files, isOnlyOneAllowed: isShort, log });
    const films = createFilmDatabase({
      config,
      key: tmdbKey,
      hasNotice: build.hasTmdbNotice === true,
      files,
      clock: { ...systemClock, now },
      log: logOf('tmdb'),
    });
    // A build and a stretch of the film database are never in memory together.
    const startBuild = startAfterPause(
      createStartBuild({ clock: systemClock, log }),
      () => films.pause(),
      (part) => rm(part, { force: true }),
    );
    const builds = createIndexBuilds({
      key: hmacKey,
      rule: addressRuleOf(config),
      files,
      days: createServerDays({ dir, now, log }),
      startBuild(input, onStep) {
        people.buildStarts();
        if (!isRoomy) residents.clear();
        return startBuild(input, onStep);
      },
      onOver: (built) => {
        people.buildEnds();
        films.resume(built);
      },
      now,
      log,
    });
    counts.set('indexes', () => files.count());
    counts.set('indexBuilds', () => builds.count());
    counts.set('residentIndexes', () => residents.count());
    counts.set('residentIndexMb', () => Math.round(residents.bytes() / MB));
    app.addHook('onReady', async () => {
      await builds.open();
      await films.open();
    });
    // Not `onClose`: that one waits for the open requests first, and these two for nobody.
    app.addHook('preClose', async () => {
      await Promise.all([builds.close(), films.close()]);
    });

    /**
     * What `read` makes of the index, whatever its state says: a refresh, a failure and a stop all
     * keep the last good file. 404 without one, or when `read` finds nothing it could answer from.
     * Otherwise it is a use: the file stays another 30 days.
     */
    async function answerFrom<For extends keyof IndexFor, T>(
      { indexId: given }: OfIndex['Params'],
      what: For,
      read: (index: IndexFor[For]) => Promise<Result<T | undefined, ReadProblem>>,
    ): Promise<T> {
      const indexId = parseIndexId(given);
      const answer = indexId === null ? undefined : await residents.use(indexId, what, read);
      if (indexId === null || answer === undefined) throw new ApiError(404, 'not-found');
      files.used(indexId);
      return answer;
    }

    /**
     * What the person of `where` plays in. **Before any index is asked for:** the film database may take
     * 10 s, and a question that waited for it among the indexes would hold every search and rail.
     */
    async function playedBy(
      { indexId: given }: OfIndex['Params'],
      { kind, where }: TitlesRequest,
      reply: FastifyReply,
    ): Promise<ReadonlySet<number> | undefined> {
      if (where?.person === undefined) return undefined;
      const indexId = parseIndexId(given);
      // Nothing is asked for an index that isn't there.
      if (indexId === null || files.get(indexId) === undefined) {
        throw new ApiError(404, 'not-found');
      }
      const somebody = await people.personOf(where.person);
      if (somebody.ok) return somebody.value.titles[kind];
      const { error } = somebody;
      if (error.code === 'silent') throw silence(reply, error);
      // A 404 would say that the index isn't there.
      if (error.code === 'not-ours') throw new ApiError(400, 'invalid-body', ['where.person']);
      // No title has somebody who is gone: an empty page, and true.
      return new Set();
    }

    /** The answer to a search without a word, from an index that stays closed. */
    function nothingFor(
      { indexId: given }: OfIndex['Params'],
      { kinds }: SearchRequest,
    ): SearchResults {
      const indexId = parseIndexId(given);
      if (indexId === null || files.get(indexId) === undefined) {
        throw new ApiError(404, 'not-found');
      }
      return { scope: 'full', groups: Object.fromEntries(kinds.map((kind) => [kind, []])) };
    }

    app.post<{ Body: BuildRequest & { readonly onceADay?: true } }>(
      '/builds',
      {
        bodyLimit: BUILD_BODY_LIMIT,
        config: { rateLimit: { max: BUILDS_PER_MINUTE, timeWindow: 60_000 } },
        schema: { body: IndexBuildRequestSchema },
      },
      ({ body }, reply) => {
        const account = splitXtreamAccount({ ...body.config, ...body.secrets });
        if (!account.ok) {
          const fields = account.error.map(({ field }) =>
            field === 'baseUrl' ? `config.${field}` : `secrets.${field}`,
          );
          throw new ApiError(400, 'invalid-body', fields);
        }
        const onceADay = body.onceADay === true;
        const answer = builds.ask({ type: 'xtream', ...account.value }, { onceADay });
        if (answer === undefined) {
          reply.header('retry-after', RETRY_AFTER_S);
          throw new ApiError(503, 'build-running');
        }
        if ('dayLeftMs' in answer) {
          reply.header('retry-after', Math.ceil(answer.dayLeftMs / 1_000));
          throw new ApiError(409, 'server-day-used');
        }
        return reply.code(answer.state === 'building' ? 202 : 200).send(answer);
      },
    );

    app.get<OfIndex>('/:indexId', ({ params }) => {
      const indexId = parseIndexId(params.indexId);
      const answer = indexId === null ? undefined : builds.answerFor(indexId);
      if (answer === undefined) throw new ApiError(404, 'not-found');
      return answer;
    });

    app.post<OfIndex & { Body: SearchRequest }>(
      '/:indexId/search',
      {
        bodyLimit: SEARCH_BODY_LIMIT,
        config: { rateLimit: { max: SEARCHES_PER_MINUTE, timeWindow: 60_000 } },
        schema: { body: SearchRequestSchema },
      },
      ({ params, body }) => {
        // No word yet: Search has opened on a device, and the index with it, before the first letter.
        // Not while there is no room, where each account's would only push out the one before.
        if (isShort() && foldWords(body.q).length === 0) return nothingFor(params, body);
        return answerFrom(params, 'search', (index) => searchIn(index, body));
      },
    );

    app.post<OfIndex & { Body: TitlesRequest }>(
      '/:indexId/titles',
      {
        bodyLimit: SEARCH_BODY_LIMIT,
        config: { rateLimit: { max: TITLES_PER_MINUTE, timeWindow: 60_000 } },
        schema: { body: TitlesRequestSchema },
      },
      async ({ params, body }, reply) => {
        const played = await playedBy(params, body, reply);
        return answerFrom(params, 'titles', (index) => titlesIn(index, body, played));
      },
    );

    app.post<OfIndex & { Body: ShelvesRequest }>(
      '/:indexId/shelves',
      {
        bodyLimit: SEARCH_BODY_LIMIT,
        config: { rateLimit: { max: TITLES_PER_MINUTE, timeWindow: 60_000 } },
        schema: { body: ShelvesRequestSchema },
      },
      ({ params, body }) => answerFrom(params, 'titles', (index) => shelvesIn(index, body)),
    );

    app.post<OfIndex & { Body: CastRequest }>(
      '/:indexId/cast',
      { schema: { body: CastRequestSchema } },
      async ({ params, body: { kind, itemId } }, reply): Promise<Cast> => {
        // The index first, and let go: its answer takes a few ms, the film database's seconds.
        const { film } = await answerFrom(params, 'titles', async (index) => {
          if (index.facts === undefined) return { ok: true, value: undefined };
          const found = await filmOf(index, kind, itemId);
          return found.ok ? { ok: true, value: { film: found.value } } : found;
        });
        if (film === undefined) return { people: [], isSorted: false };
        if (film === 0) return { people: [] };
        const cast = await people.castOf(kind, film);
        if (cast.ok) return { people: cast.value };
        throw silence(reply, cast.error);
      },
    );

    app.get<OfCategory>(
      '/:indexId/categories/:kind/:categoryId/items',
      {
        config: { rateLimit: { max: PAGES_PER_MINUTE, timeWindow: 60_000 } },
        schema: { querystring: CategoryPageQuerySchema },
      },
      ({ params, query }) => {
        const kind = CATALOGUE_KINDS.find((one) => one === params.kind);
        if (kind === undefined) throw new ApiError(404, 'not-found');
        return answerFrom(params, 'titles', (index) =>
          pageIn(index, kind, params.categoryId, query),
        );
      },
    );

    // Whatever the ID: the device wants no build of it to run, and none does.
    app.post<OfIndex>('/builds/:indexId/cancel', async ({ params }, reply) => {
      const indexId = parseIndexId(params.indexId);
      if (indexId !== null) await builds.stop(indexId);
      return reply.code(204).send();
    });
  },
};
