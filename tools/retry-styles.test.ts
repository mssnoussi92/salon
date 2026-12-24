// A stylesheet that didn't load is asked for again (tools/retry-styles.ts; CHORE-SIZE-18): the text
// of the helper in a real build. The second try itself was watched in a browser.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createLogger } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { forgetFailedStyles, retryStyles } from './retry-styles.ts';

let dir: string | undefined;
afterEach(() => {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

/** What a build of one page makes; `files` beside its main.js. */
async function built(files: Readonly<Record<string, string>>): Promise<string> {
  dir = mkdtempSync(join(tmpdir(), 'salon-retry-styles-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const made = await build({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    customLogger: createLogger('silent'),
    plugins: [retryStyles()],
    build: { write: false, minify: false, rollupOptions: { input: join(dir, 'main.js') } },
  });
  const { output } = made as { output: { type: string; code?: string }[] };
  return output.map((file) => file.code ?? '').join('\n');
}

describe('retryStyles', () => {
  it('changes the helper of the Vite in use: a failure is forgotten and its link goes', async () => {
    const code = await built({
      'main.js': "import('./screen.js').then((screen) => screen.show());",
      'screen.js': "import './screen.css';\nexport const show = () => document.title;",
      'screen.css': 'p { color: red }',
    });
    expect(code).toMatch(/delete seen\[href\];\s*throw err/);
    expect(code).toMatch(
      /if \(\w+\.type === "error"\) link\.remove\(\), rej\(|link\.remove\(\);\s*rej\(/,
    );
    // A stylesheet that came is still remembered.
    expect(code).toMatch(/seen\[href\] = void 0/);
  });

  it('stops a build that has no helper to change', async () => {
    await expect(built({ 'main.js': 'document.title = "";' })).rejects.toThrow('preload helper');
  });

  it('stops when a new Vite words it differently', () => {
    expect(() => forgetFailedStyles('seen.set(href, false); throw err;')).toThrow('0 times');
  });
});
