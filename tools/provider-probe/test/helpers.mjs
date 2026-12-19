// Test helpers: fake account files in a temp dir and the probe as a child process.
// HOME points at the temp dir, so the default paths can never reach a real file.

import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROBE = join(dirname(fileURLToPath(import.meta.url)), '..', 'probe.mjs');

export function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'salon-provider-probe-test-'));
  if (t) t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function writeAccountFile(dir, text, mode = 0o600) {
  const file = join(dir, 'fake-account.env');
  writeFileSync(file, text, { mode });
  return file;
}

export function runProbe(args, { home } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [PROBE, ...args], {
      env: { PATH: process.env.PATH, HOME: home || tmpdir() },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

/** Runs the probe on a fake file pointing at the mock. Returns the result and the out dir. */
export async function runOnMock(t, mock, accounts, extraArgs = [], fileText = null) {
  const dir = tempDir(t);
  const text =
    fileText ??
    accounts
      .map(
        (a, i) =>
          `SALON_QA_SERVER_${i + 1}=${mock.base}\nSALON_QA_USERNAME_${i + 1}=${a.user}\nSALON_QA_PASSWORD_${i + 1}=${a.pass}\n`,
      )
      .join('');
  const file = writeAccountFile(dir, text);
  const out = join(dir, 'out');
  const r = await runProbe(
    ['--account-file', file, '--out-dir', out, '--test-timing', ...extraArgs],
    { home: dir },
  );
  return { ...r, dir, out, file };
}

export function runFolders(out) {
  try {
    return readdirSync(out).map((name) => {
      const dir = join(out, name);
      const files = readdirSync(dir);
      return {
        name,
        dirMode: statSync(dir).mode & 0o777,
        files: Object.fromEntries(
          files.map((f) => [
            f,
            { mode: statSync(join(dir, f)).mode & 0o777, text: readFileSync(join(dir, f), 'utf8') },
          ]),
        ),
      };
    });
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

/** Asserts-free scan: which of the given values appear in the text (plain substring). */
export function valuesFound(text, values) {
  return values.filter((v) => v && text.includes(v));
}
