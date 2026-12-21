// The companion's entry (CMP-01), bundled as dist/companion/server.mjs and run by
// salon-companion@<instance>.service (docs/06 §3.5). `pnpm companion:dev` runs the same code.
import { ConfigError } from './config.ts';
import { describeError } from './log.ts';
import { start } from './start.ts';

/** Open requests are short; one that hangs must not hold up a restart. */
const STOP_WITHIN_MS = 4_000;

const starting = start({
  env: process.env,
  log: process.stdout,
  versionFile: new URL('./version.json', import.meta.url),
});

function stop(): void {
  setTimeout(() => process.exit(1), STOP_WITHIN_MS).unref();
  void starting.then((companion) => companion.close()).then(() => process.exit(0));
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);

try {
  const companion = await starting;
  // Unhandled rejections come here too. Node's own report would print the error's message.
  process.once('uncaughtException', (error) => {
    companion.crashed(error);
    process.exit(1);
  });
} catch (error) {
  const reason =
    error instanceof ConfigError ? error.message : JSON.stringify(describeError(error));
  process.stderr.write(`companion: not started: ${reason}\n`);
  process.exit(1);
}
