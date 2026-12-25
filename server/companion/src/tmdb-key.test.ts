// The key of the film database (CMP-06; docs/06 §3.8): where it is, and what TMDB said of it. The key
// is invented.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTmdbKey } from './tmdb-key.ts';

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-tmdb-key-'));
  file = join(dir, 'tmdb.token');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('the key', () => {
  it.each(['A.B.C', 'A.B.C\n', 'A.B.C\r\n', '  A.B.C \n\n'])(
    'is read without the line end of its file: %j',
    (text) => {
      writeFileSync(file, text);
      expect(createTmdbKey(file).read()).toBe('A.B.C');
    },
  );

  it('is missing without a file, with an empty one, and with one of blanks', () => {
    const key = createTmdbKey(file);
    expect([key.state(), key.read()]).toEqual(['missing', undefined]);
    writeFileSync(file, '');
    expect([key.state(), key.read()]).toEqual(['missing', undefined]);
    writeFileSync(file, ' \n');
    expect([key.state(), key.read()]).toEqual(['missing', undefined]);
    // Typed since, without a restart.
    writeFileSync(file, 'A.B.C\n');
    expect([key.state(), key.read()]).toEqual(['present', 'A.B.C']);
  });

  it('refused by TMDB says so, until TMDB takes it, and missing comes first', () => {
    writeFileSync(file, 'A.B.C\n');
    const key = createTmdbKey(file);
    key.refused();
    expect([key.state(), key.read()]).toEqual(['refused', 'A.B.C']);
    key.accepted();
    expect(key.state()).toBe('present');
    key.refused();
    rmSync(file);
    expect(key.state()).toBe('missing');
  });
});
