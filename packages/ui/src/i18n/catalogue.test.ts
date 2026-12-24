import { describe, expect, it } from 'vitest';
import { FSI, PDI, isolate, lineDir } from './bidi.ts';
import { combine } from './combine.ts';
import { en } from './en.ts';
import { fr } from './fr.ts';

const entries = (catalogue: object) => Object.entries(catalogue) as [string, unknown][];
const strings = (catalogue: object) =>
  entries(catalogue).filter((entry): entry is [string, string] => typeof entry[1] === 'string');

describe('the catalogues (04 §3.1; 07 §7.2 rule 4)', () => {
  it('French has every English key and no other, each of the same kind (US-61 AC2)', () => {
    // `satisfies Messages` checks this at compile time; this is the same check at run time.
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    for (const [key, message] of entries(en)) {
      expect(typeof (fr as Record<string, unknown>)[key], key).toBe(typeof message);
    }
  });

  it('keys are dot.case (04 §7.3) and no message is empty', () => {
    for (const key of Object.keys(en)) expect(key).toMatch(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/);
    const empty = [...strings(en), ...strings(fr)].filter(([, text]) => text.trim() === '');
    expect(empty).toEqual([]);
  });

  it('French puts a narrow no-break space before ? ! : ; and inside « » (05 §7.6)', () => {
    for (const [key, text] of strings(fr)) {
      expect(text, key).not.toMatch(/[^\u202f][?!:;]/);
      expect(text, key).not.toMatch(/«[^\u202f]|[^\u202f]»/);
    }
  });

  it('a part never replaces another part’s key', () => {
    expect(combine({ 'a.one': 'A' }, { 'b.one': 'B' })).toEqual({ 'a.one': 'A', 'b.one': 'B' });
    expect(() => combine({ 'a.one': 'A' }, { 'a.one': 'B' })).toThrow(/"a\.one"/);
    // Inherited names are not keys: a part may define `toString`-like keys without a false alarm.
    expect(combine({ 'a.tostring': 'A' })).toEqual({ 'a.tostring': 'A' });
  });
});

describe('isolate (US-61 AC4: provider text inside an interface sentence)', () => {
  it('wraps the text in a first-strong isolate, as <bdi> does', () => {
    expect(isolate('Tunisia تونس')).toBe(`${FSI}Tunisia تونس${PDI}`);
  });

  it('drops isolate controls inside the text, which would close the isolate early', () => {
    expect(isolate(`a${PDI}b\u2066c\u2067d${FSI}`)).toBe(`${FSI}abcd${PDI}`);
  });

  it('a line that is one name has its own direction; a line of ours, the interface’s', () => {
    const name = isolate('فيلم 2019');
    expect(lineDir(name)).toBe('auto');
    expect(lineDir(`${name} ne démarre pas`)).toBeUndefined();
    expect(lineDir(`Salon a essayé ${name}`)).toBeUndefined();
    expect(lineDir(`${name}, ${isolate('Maison')}`)).toBeUndefined();
    expect(lineDir('Bonsoir')).toBeUndefined();
    expect(lineDir('')).toBeUndefined();
  });
});
