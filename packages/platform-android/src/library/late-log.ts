// The storage opens before the page has its Logger (the Logger's own buffer is in a database): what is
// said until then waits for it.
import type { LogFields, Logger } from '@salon/core/ports';

export function lateLog(): { readonly log: Logger; readonly logTo: (log: Logger) => void } {
  let to: Logger | undefined;
  let waiting: ((log: Logger) => void)[] = [];
  const at =
    (level: keyof Logger) =>
    (message: string, fields?: LogFields): void => {
      const line = (log: Logger): void => log[level](message, fields);
      if (to === undefined) waiting.push(line);
      else line(to);
    };
  return {
    log: { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') },
    logTo(log) {
      to = log;
      for (const line of waiting) line(log);
      waiting = [];
    },
  };
}
