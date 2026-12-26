// tools/check-pr-title: gate G18 (docs/04 §7.4, §7.6; ADR-0015 §8). Pull requests are squash-merged,
// so the title becomes the commit message on main and git-cliff reads it at release time. It must be
// Conventional Commits with Salon's types and scopes. A short script instead of commitlint.
//
//   node tools/check-pr-title.ts "feat(ui): add the zapping banner"
//   PR_TITLE="…" node tools/check-pr-title.ts      (CI passes the title through the environment)

export const TYPES: readonly string[] = [
  'feat',
  'fix',
  'perf',
  'refactor',
  'test',
  'docs',
  'build',
  'ci',
  'chore',
  'revert',
];

/** Package names (04 §7.4). The scope is optional, as in Conventional Commits. */
export const SCOPES: readonly string[] = [
  'core',
  'focus',
  'ui',
  'platform-android',
  'platform-web',
  'web',
  'launcher',
  'companion',
  'fixtures',
  'e2e',
  'tools',
  'infra',
  'docs',
  'deps',
];

export type TitleCheck = { ok: true } | { ok: false; reason: string };

const SHAPE = /^(?<type>[^(!:\s]+)(?:\((?<scope>[^()]*)\))?(?<breaking>!)?: (?<description>.*)$/u;
const EXAMPLE = 'for example "feat(ui): add the zapping banner" or "fix!: drop the old key map"';

export function checkPrTitle(title: string): TitleCheck {
  const groups = SHAPE.exec(title)?.groups;
  if (groups === undefined) {
    return { ok: false, reason: `expected "<type>(<scope>)!: <description>", ${EXAMPLE}` };
  }
  const { type = '', scope, description = '' } = groups;
  if (!TYPES.includes(type)) {
    return { ok: false, reason: `unknown type "${type}"; use one of ${TYPES.join(', ')}` };
  }
  if (scope !== undefined && !SCOPES.includes(scope)) {
    return { ok: false, reason: `unknown scope "${scope}"; use one of ${SCOPES.join(', ')}` };
  }
  if (description.trim() === '' || description !== description.trimStart()) {
    return { ok: false, reason: `the description after ": " is missing, ${EXAMPLE}` };
  }
  return { ok: true };
}

/** The command line. Returns the exit code: 0 accepted, 1 rejected, 2 no title given. */
export function main(args: readonly string[], env: Readonly<Record<string, string | undefined>>) {
  const title = args[0] ?? env['PR_TITLE'];
  if (title === undefined) {
    process.stderr.write('usage: node tools/check-pr-title.ts "<title>"  (or set PR_TITLE)\n');
    return 2;
  }
  const result = checkPrTitle(title);
  if (result.ok) {
    process.stdout.write(`PR title OK: ${title}\n`);
    return 0;
  }
  process.stderr.write(`PR title rejected: ${result.reason}\n  title: ${title}\n`);
  return 1;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2), process.env);
