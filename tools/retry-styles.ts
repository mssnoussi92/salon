// tools/retry-styles: a stylesheet that didn't load is asked for again (docs/04 §1.5 B7;
// CHORE-SIZE-18). Vite's helper around `import()` loads a chunk's stylesheets first and remembers
// each address for good, also one that failed, whose `<link>` stays in the page. So after a refused
// request, Try again brought the screen back without its styles. This plugin changes two places of
// that helper: a failure is forgotten, and its link leaves the page. The next try then waits for
// the stylesheet as the first one did. Vite's own text is what it looks for: when a new version
// words it differently the build stops here, and either it does this itself by then or the two
// lines below follow it.
import type { Plugin } from 'vite';

/** Vite's own module, `\0vite/preload-helper.js`. */
const HELPER = /vite\/preload-helper\.js$/;

const CHANGES: readonly (readonly [RegExp, string])[] = [
  [/seen\[href\]\s*=\s*(?:void 0|undefined);(\s*throw\b)/g, 'delete seen[href];$1'],
  [
    /if\s*\((\w+)\.type\s*===?\s*(["'`])error\2\)\s*(?=\w+\()/g,
    'if ($1.type === "error") link.remove(), ',
  ],
];

export function forgetFailedStyles(helper: string): string {
  return CHANGES.reduce((code, [found, change]) => {
    const times = code.match(found)?.length ?? 0;
    if (times !== 1) {
      throw new Error(
        `tools/retry-styles: ${found.source} is in Vite's preload helper ${String(times)} times, not once: see the top of tools/retry-styles.ts`,
      );
    }
    return code.replace(found, change);
  }, helper);
}

/** A build that never meets the helper stops too: its name can change as well as its text. */
export function retryStyles(): Plugin {
  let done = false;
  return {
    name: 'salon:retry-styles',
    apply: 'build',
    transform: {
      filter: { id: HELPER },
      handler(code) {
        done = true;
        return { code: forgetFailedStyles(code), map: null };
      },
    },
    generateBundle() {
      if (!done)
        throw new Error('tools/retry-styles: no module of this build is Vite’s preload helper');
    },
  };
}
