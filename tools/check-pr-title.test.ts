import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { checkPrTitle, main } from './check-pr-title.ts';

describe('checkPrTitle', () => {
  it.each([
    'feat(ui): add the zapping banner',
    'fix(core): keep the lease when a retry fails',
    'feat(platform-web)!: drop the old engine contract',
    'chore(tools): lint, format and test gates (FND-04, FND-05, FND-06)',
    'docs: fix a typo in the brief template',
    'refactor!: rename the data worker entry',
    'revert: feat(ui): add the zapping banner',
    'build(deps): monthly upgrade (2027-01)',
  ])('accepts %j', (title) => {
    expect(checkPrTitle(title)).toEqual({ ok: true });
  });

  it.each([
    ['infra: finish the bootstrap', 'unknown type "infra"'],
    ['Feat(ui): add the banner', 'unknown type "Feat"'],
    ['feature(ui): add the banner', 'unknown type "feature"'],
    ['chore(workspace): empty pnpm workspace', 'unknown scope "workspace"'],
    ['feat(UI): add the banner', 'unknown scope "UI"'],
    ['feat(core,ui): two scopes', 'unknown scope "core,ui"'],
    ['feat(): empty scope', 'unknown scope ""'],
    ['feat(ui):add the banner', 'expected'],
    ['feat(ui) add the banner', 'expected'],
    ['add the zapping banner', 'expected'],
    ['feat(ui): ', 'description'],
    ['feat(ui):  two spaces', 'description'],
    ['feat (ui): space before the scope', 'expected'],
    ['', 'expected'],
  ])('rejects %j', (title, reason) => {
    const result = checkPrTitle(title);
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.reason).toContain(reason);
  });
});

describe('main', () => {
  it('takes the title from the arguments, then from PR_TITLE', () => {
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(main(['fix(ui): one'], {})).toBe(0);
    expect(main([], { PR_TITLE: 'fix(ui): one' })).toBe(0);
    expect(main([], { PR_TITLE: 'Fix the thing' })).toBe(1);
    expect(main([], {})).toBe(2);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('PR title rejected'));
    out.mockRestore();
    err.mockRestore();
  });

  it('runs as a script with Node and sets the exit code', () => {
    const script = fileURLToPath(new URL('./check-pr-title.ts', import.meta.url));
    const run = (title: string) =>
      spawnSync(process.execPath, [script, title], { encoding: 'utf8' });
    expect(run('test(tools): cover the PR-title check').status).toBe(0);
    const rejected = run('Update stuff');
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain('PR title rejected');
  });
});
