// The ID of a person (UI-23, A7): the film database's number, enciphered. Any number will do here.
import { createHmac } from 'node:crypto';
import { parsePersonId, type PersonId } from '@salon/core/domain';
import { expect, it } from 'vitest';
import { createPersonIds } from './person-id.ts';

const KEY = Buffer.alloc(32, 7);

it('is the same each time, another one for another person, and read back after a restart', () => {
  const ids = createPersonIds(KEY);
  const numbers = [1, 2, 287, 2 ** 31, 2 ** 32 - 1];
  const made = numbers.map((number) => ids.idOf(number));
  expect(new Set(made).size).toBe(numbers.length);
  expect(made.map((id) => parsePersonId(id))).toEqual(made);
  const later = createPersonIds(Buffer.from(KEY));
  expect(numbers.map((number) => later.idOf(number))).toEqual(made);
  expect(made.map((id) => later.numberOf(id))).toEqual(numbers);
});

it('says nothing of the number: two that follow each other have nothing in common', () => {
  const ids = createPersonIds(KEY);
  const [a, b] = [ids.idOf(1_000), ids.idOf(1_001)];
  const same = [...a].filter((letter, at) => letter === b[at]).length;
  expect(same).toBeLessThan(10);
  expect(a).not.toContain((1_000).toString(16).padStart(8, '0'));
});

it('one that we didn’t make is nobody’s: of another instance, guessed, or changed by a letter', () => {
  const ids = createPersonIds(KEY);
  const other = createPersonIds(Buffer.alloc(32, 8)).idOf(287);
  const ours = ids.idOf(287);
  const changed = `${ours.startsWith('0') ? '1' : '0'}${ours.slice(1)}` as PersonId;
  const indexId = createHmac('sha256', KEY).update('x').digest('hex').slice(0, 32) as PersonId;
  for (const one of [other, changed, indexId, '0'.repeat(32) as PersonId]) {
    expect(ids.numberOf(one)).toBeUndefined();
  }
});
