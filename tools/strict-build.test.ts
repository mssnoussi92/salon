import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createLogger, type Logger } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strictBuild } from './strict-build.ts';

let dir: string | undefined;
afterEach(() => {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

async function buildModule(code: string): Promise<void> {
  dir = mkdtempSync(join(tmpdir(), 'salon-strict-build-'));
  writeFileSync(join(dir, 'index.html'), '<script type="module" src="/main.js"></script>');
  writeFileSync(join(dir, 'main.js'), code);
  const strict = strictBuild(createLogger('silent'));
  await build({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    customLogger: strict.logger,
    plugins: [strict.plugin],
    build: {
      outDir: join(dir, 'out'),
      target: ['chrome79'],
      // As apps/web/vite.config.ts: only the advice about slow plugins is off, real warnings still fail.
      rolldownOptions: { checks: { bundlerTimings: false } },
    },
  });
}

describe('strictBuild', () => {
  it('passes a build with no warnings', async () => {
    await expect(buildModule('document.title = "Salon";\n')).resolves.toBeUndefined();
  });

  it('fails a build that uses top-level await, which Chromium 79 lacks (04 §1.6)', async () => {
    await expect(buildModule('await Promise.resolve();\n')).rejects.toThrow('04 §7.6 G8');
  });

  it('counts warnOnce and passes every other call to the base logger', () => {
    const [info, warn, warnOnce, error, clearScreen] = [
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
    ];
    const base: Logger = {
      hasWarned: true,
      info,
      warn,
      warnOnce,
      error,
      clearScreen,
      hasErrorLogged: () => false,
    };
    const { logger, plugin } = strictBuild(base);
    logger.info('i');
    logger.error('e');
    logger.clearScreen('info');
    expect(logger.hasErrorLogged(new Error('x'))).toBe(false);
    expect(logger.hasWarned).toBe(true);
    expect(info).toHaveBeenCalledWith('i', undefined);
    expect(error).toHaveBeenCalledWith('e', undefined);
    expect(clearScreen).toHaveBeenCalledWith('info');
    // The hook doesn't use `this`; called here without a plugin context.
    const close = () => (plugin.closeBundle as (this: void) => void)();
    expect(close).not.toThrow();
    logger.warnOnce('w');
    expect(warnOnce).toHaveBeenCalledWith('w', undefined);
    expect(close).toThrow('logged 1 warning(s)');
    expect(warn).not.toHaveBeenCalled();
  });
});
