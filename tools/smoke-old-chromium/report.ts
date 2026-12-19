// PASS/FAIL lines for the tooling checks (GZ-04). One line per check, then the verdict.
import { homedir } from 'node:os';

export interface CheckResult {
  readonly label: string;
  readonly pass: boolean;
  /** One line: what was seen, or what was wrong. */
  readonly detail: string;
  /** Recorded for the results file only; it doesn't count towards the verdict. */
  readonly info?: true;
}

/**
 * Formats the results. The check passes when it has at least one counted result and every
 * counted result passes; `info` results are printed as INFO and never change the verdict.
 */
export function formatReport(
  title: string,
  results: readonly CheckResult[],
): { pass: boolean; text: string } {
  const counted = results.filter((result) => result.info !== true);
  const pass = counted.length > 0 && counted.every((result) => result.pass);
  const lines = results.map((result) => {
    const status = result.info === true ? 'INFO' : result.pass ? 'PASS' : 'FAIL';
    return `  ${status}  ${result.label}: ${result.detail}`;
  });
  return { pass, text: [...lines, `${title} ${pass ? 'PASS' : 'FAIL'}`, ''].join('\n') };
}

/** Prints a path under the home folder as `~/…`, so pasted output carries no user name. */
export function tildify(path: string, home: string = homedir()): string {
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}
