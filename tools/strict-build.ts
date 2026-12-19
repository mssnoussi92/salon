// tools/strict-build: the web build passes with no warnings (docs/04 §7.6 G8; FND-07). One of them
// is top-level await, which Oxc can't lower for Chromium 79 and only reports as a warning; 04 §1.6
// (layer 3) makes it an error. Vite prints such warnings through its logger, and Rolldown's
// `onwarn` hook never sees them, so this logger counts every warning and the plugin fails the
// build once the bundle is written.
import { createLogger, type Logger, type Plugin } from 'vite';

export function strictBuild(base: Logger = createLogger()): { logger: Logger; plugin: Plugin } {
  let warnings = 0;
  const logger: Logger = {
    get hasWarned() {
      return base.hasWarned;
    },
    info: (msg, options) => base.info(msg, options),
    warn(msg, options) {
      warnings++;
      base.warn(msg, options);
    },
    warnOnce(msg, options) {
      warnings++;
      base.warnOnce(msg, options);
    },
    error: (msg, options) => base.error(msg, options),
    clearScreen: (type) => base.clearScreen(type),
    hasErrorLogged: (error) => base.hasErrorLogged(error),
  };
  const plugin: Plugin = {
    name: 'salon:no-build-warnings',
    apply: 'build',
    closeBundle() {
      if (warnings > 0) {
        throw new Error(
          `the build logged ${warnings} warning(s) (above); 04 §7.6 G8 allows none, and top-level await is an error (04 §1.6)`,
        );
      }
    },
  };
  return { logger, plugin };
}
