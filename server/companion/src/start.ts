// Starts the companion and stops it cleanly (CMP-01; docs/06 §3.5): settings from the environment,
// the build's ID from the version.json beside the bundle, one loopback socket. systemd restarts it
// with SIGTERM on every deploy, and the API may be away for 5 s at most (PRD §5.5).
import type { AddressInfo } from 'node:net';
import { createApp } from './app.ts';
import { DEV_BUILD, readBuildInfo } from './build-info.ts';
import { ConfigError, loadConfig } from './config.ts';
import type { LogSink } from './log.ts';
import { createTmdbKey } from './tmdb-key.ts';

export interface StartOptions {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly log: LogSink;
  /** The version.json beside the running file. */
  readonly versionFile: URL;
}

export interface RunningCompanion {
  /** The port it listens on: SALON_LISTEN_PORT, or the one the system gave for 0. */
  readonly port: number;
  /** Ends the open requests, closes the idle connections, frees the port. */
  close(): Promise<void>;
  /** Logs an error nothing caught, without its message. */
  crashed(error: unknown): void;
}

export async function start({ env, log, versionFile }: StartOptions): Promise<RunningCompanion> {
  const config = loadConfig(env);
  const build = readBuildInfo(versionFile) ?? (config.instance === 'dev' ? DEV_BUILD : undefined);
  if (build === undefined) {
    throw new ConfigError(['version.json is missing beside server.mjs (pnpm build writes it)']);
  }
  const app = await createApp({ config, build, log });
  await app.listen({ host: config.listenHost, port: config.listenPort });
  app.log.info({ buildId: build.buildId }, 'companion started');
  if (config.tmdb !== undefined && createTmdbKey(config.tmdb.tokenFile).state() === 'missing') {
    app.log.warn({ module: 'tmdb' }, 'the key of the film database is missing: runbook step E3');
  }
  return {
    port: (app.server.address() as AddressInfo).port,
    close: () => app.close(),
    crashed(error) {
      app.log.fatal({ err: error }, 'companion crashed');
    },
  };
}
