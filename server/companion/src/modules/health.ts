// `GET /api/v1/health` (CMP-01; 03 §6.7; ADR-0010 §4; PRD §5.10: it can be opened in a browser).
// salon-activate reads `buildId` and waits until it is the build it has just started (docs/06
// §5.2); salon-healthcheck only wants a 200. No secret and no address.
// `counts` is what the modules hold: the open handoff codes (CMP-02), later the indexes (CMP-03a).
import { tmdbKeyState, type TmdbKeyState } from '../tmdb-key.ts';
import type { CompanionModule } from './module.ts';

interface HealthReport {
  readonly status: 'ok';
  readonly instance: string;
  readonly version: string;
  readonly buildId: string;
  readonly uptimeSeconds: number;
  /** Against the ADR-0011 §6 table: at most 100 MB resident while idle. */
  readonly memory: { readonly rssBytes: number; readonly heapUsedBytes: number };
  readonly counts: Readonly<Record<string, number>>;
  /** The film database's key, as it is now (CMP-06). Absent: SALON_TMDB is off. */
  readonly tmdbKey?: TmdbKeyState;
}

export const health: CompanionModule = {
  name: 'health',
  routes(app, { config, build, counts }) {
    app.get('', (): HealthReport => {
      const { rss, heapUsed } = process.memoryUsage();
      return {
        status: 'ok',
        instance: config.instance,
        version: build.version,
        buildId: build.buildId,
        uptimeSeconds: Math.floor(process.uptime()),
        memory: { rssBytes: rss, heapUsedBytes: heapUsed },
        counts: Object.fromEntries([...counts].map(([name, count]) => [name, count()])),
        ...(config.tmdb === undefined ? {} : { tmdbKey: tmdbKeyState(config.tmdb.tokenFile) }),
      };
    });
  },
};
