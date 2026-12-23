// The index builds over HTTP (CMP-03a; ADR-0011 §1; US-37 AC3, AC4; DESIGN.md §2): a device sends an
// account's login once, and asks how the build goes; the login ends with the build. It turns no
// feature on: `searchIndex` comes with the search (CMP-03b), and no device calls this before.
import { parseIndexId } from '@salon/core/domain';
import type { LogFields } from '@salon/core/ports';
import { IndexBuildRequestSchema } from '@salon/core/schemas';
import { splitXtreamAccount } from '@salon/core/sources/xtream';
import { ApiError } from '../../errors.ts';
import type { CompanionModule } from '../module.ts';
import { addressRuleOf } from './address.ts';
import { createIndexBuilds } from './builds.ts';
import { systemClock } from './clock.ts';
import { createIndexFiles } from './index-files.ts';
import { createStartBuild } from './run-build.ts';
import type { BuildRequest } from './types.ts';

/** An address and a login, each at its limit. */
export const BUILD_BODY_LIMIT = 2 * 1024;
export const BUILDS_PER_MINUTE = 10;
/** A build takes one to two minutes, most of it the provider's download. */
export const RETRY_AFTER_S = 15;

interface OfIndex {
  readonly Params: { readonly indexId: string };
}

export const index: CompanionModule = {
  name: 'index',
  routes(app, { config, now, counts }) {
    const { dir, budgetBytes, hmacKey } = config.index;
    const lineOf = (level: 'info' | 'warn') => (message: string, fields?: LogFields) => {
      app.log[level]({ module: 'index', ...fields }, message);
    };
    const log = { info: lineOf('info'), warn: lineOf('warn') };
    const files = createIndexFiles({ dir, budgetBytes, now });
    const builds = createIndexBuilds({
      key: hmacKey,
      rule: addressRuleOf(config),
      files,
      startBuild: createStartBuild({ clock: systemClock, log }),
      now,
      log,
    });
    counts.set('indexes', () => files.count());
    counts.set('indexBuilds', () => builds.count());
    app.addHook('onReady', () => builds.open());
    // Before the open requests are waited for: one of them may be the build's own `cancel`.
    app.addHook('preClose', () => builds.close());

    app.post<{ Body: BuildRequest }>(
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
        const answer = builds.ask({ type: 'xtream', ...account.value });
        if (answer === undefined) {
          reply.header('retry-after', RETRY_AFTER_S);
          throw new ApiError(503, 'build-running');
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

    // Whatever the ID: the device wants no build of it to run, and none does.
    app.post<OfIndex>('/builds/:indexId/cancel', async ({ params }, reply) => {
      const indexId = parseIndexId(params.indexId);
      if (indexId !== null) await builds.stop(indexId);
      return reply.code(204).send();
    });
  },
};
