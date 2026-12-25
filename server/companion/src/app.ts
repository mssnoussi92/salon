// The companion's HTTP app (CMP-01; ADR-0010 §2–§4, ADR-0016 §1; 03 §2.4): Fastify behind Caddy,
// the guards, the limits, the redacting log, and the modules under /api/v1. No socket is opened
// here (start.ts does), so the tests drive it with `inject()`.
import rateLimit from '@fastify/rate-limit';
import fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type { BuildInfo } from './build-info.ts';
import type { CompanionConfig } from './config.ts';
import { ApiError, toApiError, type ApiErrorCode } from './errors.ts';
import { createGuard } from './guards/guards.ts';
import { BODY_LIMIT, KEEP_ALIVE_MS, REQUESTS_PER_MINUTE, REQUEST_TIMEOUT_MS } from './limits.ts';
import { RequestLog, loggerOptions, type LogSink } from './log.ts';
import { MODULES } from './modules/index.ts';
import type { CompanionModule, FeatureName, ModuleContext } from './modules/module.ts';
import { compileSchema } from './schemas.ts';
import { createTmdbKey } from './tmdb-key.ts';

declare module 'fastify' {
  interface FastifyReply {
    /** Why the request was refused, for its log line. */
    refusal: ApiErrorCode | null;
  }
}

export interface AppOptions {
  readonly config: CompanionConfig;
  readonly build: BuildInfo;
  /** Where the log lines go: stdout, or a test. */
  readonly log: LogSink;
  /** Defaults to every module of this build. */
  readonly modules?: readonly CompanionModule[];
  readonly now?: () => number;
}

export async function createApp(options: AppOptions): Promise<FastifyInstance> {
  const { config, build, log, modules = MODULES, now = Date.now } = options;
  const guard = createGuard(config);
  const requestLog = new RequestLog();

  /**
   * A URL the router can't read (`/%zz`) never reaches the hooks, and Fastify's own answer quotes
   * it. Whoever asks gets this one 400: nothing of ours runs, so there is nothing to guard.
   */
  function refuseUnreadableUrl(_error: unknown, request: FastifyRequest, reply: FastifyReply) {
    const { statusCode, body } = new ApiError(400, 'bad-request');
    reply.refusal = body.error;
    void reply.code(statusCode).header('cache-control', 'no-store').send(body);
    requestLog.requestCompleted(null, request, reply);
  }

  const app = fastify({
    logger: loggerOptions(config.instance, log),
    logController: requestLog,
    trustProxy: [...config.trustedProxies],
    bodyLimit: BODY_LIMIT,
    requestTimeout: REQUEST_TIMEOUT_MS,
    keepAliveTimeout: KEEP_ALIVE_MS,
    frameworkErrors: refuseUnreadableUrl,
  });
  app.decorateReply('refusal', null);
  app.setValidatorCompiler(compileSchema);
  app.removeContentTypeParser('text/plain'); // JSON only

  // First of all hooks, so a refused request costs nothing more, not even a rate-limit entry.
  app.addHook('onRequest', (request, reply, done) => {
    // Answers are about this moment, and one of them will be an account (ADR-0012).
    reply.header('cache-control', 'no-store');
    done(guard(request));
  });

  app.setErrorHandler((error, request, reply) => {
    const { statusCode, body } = toApiError(error);
    reply.refusal = body.error;
    if (statusCode >= 500) request.log.error({ err: error }, 'request failed');
    return reply.code(statusCode).send(body);
  });

  await app.register(rateLimit, {
    max: REQUESTS_PER_MINUTE,
    timeWindow: 60_000,
    // The default counts an IPv6 /64 as one client, and a whole tailnet is inside one.
    ipv6Subnet: 128,
    errorResponseBuilder: () => new ApiError(429, 'rate-limited'),
  });
  app.setNotFoundHandler({ preHandler: app.rateLimit() }, () => {
    throw new ApiError(404, 'not-found');
  });

  const features = new Set<FeatureName>(modules.flatMap((module) => module.features ?? []));
  const tmdbKey = config.tmdb && createTmdbKey(config.tmdb.tokenFile);
  const context: ModuleContext = { config, build, now, features, tmdbKey, counts: new Map() };
  for (const { name, routes } of modules) {
    app.register(
      (scope, _options, done) => {
        routes(scope, context);
        done();
      },
      { prefix: `/api/v1/${name}` },
    );
  }
  return app;
}
