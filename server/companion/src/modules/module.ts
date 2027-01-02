// What a companion module is (ADR-0010 §2, ADR-0016 §1): the routes under `/api/v1/<name>`, behind
// every guard and limit of app.ts, and the capabilities it turns on. Adding one is adding it to
// MODULES in modules/index.ts; `GET /capabilities` follows.
import type { ServerCapabilities } from '@salon/core/ports';
import type { FastifyInstance } from 'fastify';
import type { BuildInfo } from '../build-info.ts';
import type { CompanionConfig } from '../config.ts';
import type { TmdbKey } from '../tmdb-key.ts';
import type { People } from './people/people.ts';

export type FeatureName = keyof ServerCapabilities['features'];

export interface ModuleContext {
  readonly config: CompanionConfig;
  readonly build: BuildInfo;
  /** Epoch ms. */
  readonly now: () => number;
  /** The features of the modules that run in this process. */
  readonly features: ReadonlySet<FeatureName>;
  /** The film database's (CMP-06). Undefined: SALON_TMDB is off. */
  readonly tmdbKey: TmdbKey | undefined;
  /** The film database's answers about people (UI-23): for an index's routes, and for its own. */
  readonly people: People;
  /** What `health` counts (03 §6.7): a module adds its own number, and only a number, by name. */
  readonly counts: Map<string, () => number>;
}

export interface CompanionModule {
  /** The path under /api/v1, and the `module` of its log lines (03 §6.7). */
  readonly name: string;
  /** The flags that show the module's screens on the devices (03 §3.4.8). */
  readonly features?: readonly FeatureName[];
  /** Registers the routes on `app`, whose prefix is `/api/v1/<name>`. */
  readonly routes: (app: FastifyInstance, context: ModuleContext) => void;
}
