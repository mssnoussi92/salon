// How a category's name says its language, version 2 against version 1 (CORE-18c; ADR-0019 §1). Every
// name is invented: the forms that providers use, with "Example" for the rest (ADR-0001).
import { describe, expect, it } from 'vitest';
import type { CatalogueKind } from '../catalogue.ts';
import { categoryKeyOf } from '../matching/category-key.ts';
import { classifyCategory, readItemSignals } from './classify.ts';
import { RULES_V1 } from './rules.test-support.ts';
import { CONTENT_LANGUAGE_RULES } from './rules.ts';

/** A name, the tags of version 1, those of version 2 (`-`: not sure), and its kind (else live). */
type Name = readonly [name: string, v1: string, v2: string, kind?: CatalogueKind];

const NAMES: Readonly<Record<string, readonly Name[]>> = {
  'read by version 1, and the same now': [
    ['|FR| EXAMPLE', 'fr', 'fr'],
    ['|TR| EXAMPLE', 'other', 'other'],
    ['US - Example', 'en', 'en'],
    ['TR | EXAMPLE', 'other', 'other'],
    ['fr | Example', 'fr', 'fr'],
    ['DE-EXAMPLE', 'other', 'other'],
    ['EU | UK | EXAMPLE', 'en', 'en'],
    ['EU | FRANCE | EXAMPLE', 'fr', 'fr'],
    ['AR-DUB • EXAMPLE', 'dub-ar', 'dub-ar', 'series'],
    ['AR SUB EXAMPLE', 'sub', 'sub', 'movie'],
    ['Example French Movies', 'fr', 'fr', 'movie'],
    ['Example تونس', 'ar', 'ar'],
  ],
  'another separator': [
    ['TR • EXAMPLE', '-', 'other'],
    ['DE • EXAMPLE', '-', 'other'],
    ['FR • EXAMPLE', '-', 'fr'],
    ['AR • EXAMPLE', '-', 'ar'],
    ['AR • قنوات مثال', '-', 'ar'],
    ['TR · EXAMPLE', '-', 'other', 'movie'],
    ['FR – EXAMPLE', '-', 'fr', 'movie'],
    ['TR — EXAMPLE', '-', 'other', 'series'],
    ['EN ⇒ EXAMPLE', '-', 'en'],
    ['PL → EXAMPLE', '-', 'other'],
    ['FR » EXAMPLE', '-', 'fr', 'movie'],
    ['«IT» EXAMPLE', '-', 'other', 'movie'],
    ['★ TR ★ EXAMPLE', '-', 'other'],
    ['═══ DE ═══', '-', 'other'],
    ['### FR ###', '-', 'fr'],
    ['ES ｜ EXAMPLE', '-', 'other'],
    ['NL │ EXAMPLE', '-', 'other'],
    ['[EN] EXAMPLE', '-', 'en', 'series'],
    ['🎬 FR 🎬 EXAMPLE', '-', 'fr', 'movie'],
    ['TR • EXAMPLE [مترجم]', 'sub', 'sub other', 'series'],
  ],
  'a kind, a region or a packaging before the code': [
    ['VOD | FR - EXAMPLE', '-', 'fr', 'movie'],
    ['SRS | FR - EXAMPLE', '-', 'fr', 'series'],
    ['VOD | TR - EXAMPLE', '-', 'other', 'movie'],
    ['EU | FR | EXAMPLE', '-', 'fr'],
    ['EU ⇒ PL ⇒ EXAMPLE', '-', 'other'],
    ['VIP • AR • EXAMPLE', '-', 'ar'],
    ['24/7 | EN | EXAMPLE', '-', 'en'],
    ['4K | DE | EXAMPLE', '-', 'other'],
    ['VOD | EU | IT | EXAMPLE', '-', 'other', 'movie'],
    ['CA | FR | EXAMPLE', '-', 'fr'],
    ['AF | AR | EXAMPLE', '-', 'ar'],
    ['VOD | FR', '-', 'fr', 'movie'],
  ],
  'a code in capitals, and only a space': [
    ['FR EXAMPLE HD', '-', 'fr'],
    ['TR EXAMPLE', '-', 'other', 'movie'],
    ['UK Example', '-', 'en', 'movie'],
    ['AR قنوات مثال', '-', 'ar'],
    ['EN Series', '-', 'en', 'series'],
    ['DE Example', '-', 'other', 'series'],
    ['EU | ESP EXAMPLE', '-', 'other'],
    ['FR HD | EXAMPLE', '-', 'fr'],
    ['TR', '-', 'other'],
  ],
  'a code or a country that version 1 lacked': [
    ['AT | EXAMPLE', '-', 'other'],
    ['ALB | EXAMPLE', '-', 'other'],
    ['EXYU EXAMPLE', '-', 'other'],
    ['EX-YU | EXAMPLE', '-', 'other'],
    ['SRB • EXAMPLE', '-', 'other'],
    ['RE | EXAMPLE', '-', 'fr'],
    ['AU | EXAMPLE', '-', 'en'],
    ['Example Serbia', '-', 'other'],
    ['Example Hongrie', '-', 'other'],
    ['Example Österreich', '-', 'other'],
    ['مثال السويد', '-', 'other'],
    ['Example Écosse', '-', 'en'],
    ['Example Émirats', '-', 'ar'],
  ],
  'not sure, so the category stays shown': [
    ['EU ⇒ MULTI EXAMPLE', '-', '-'],
    ['MULTI | DE | EXAMPLE', '-', '-', 'movie'],
    ['EU | EXAMPLE', '-', '-'],
    ['BE | EXAMPLE', '-', '-'],
    ['CH • EXAMPLE', '-', '-'],
    ['CA | EXAMPLE', '-', '-'],
    ['AF | EXAMPLE', '-', '-'],
    ['SW | EXAMPLE', '-', '-'],
    ['SU | EXAMPLE', '-', '-'],
    ['24/7 • EXAMPLE', '-', '-'],
    ['VIP | VOD | EU | FR | EXAMPLE', '-', '-', 'movie'],
    ['Latest Ar Example', '-', '-', 'movie'],
    ['EXAMPLE • FR • EXAMPLE', '-', '-', 'movie'],
    ['Example Belgique', '-', '-'],
    ['Example Georgia', '-', '-'],
    ['Example Serbia', '-', '-', 'movie'],
    ['مثال الأطفال', '-', '-'],
  ],
  'a trap: a word, an article or a name that looks like a code': [
    ['IT EXAMPLE', '-', '-', 'movie'],
    ['US EXAMPLE', '-', '-', 'movie'],
    ['NO EXAMPLE', '-', '-', 'movie'],
    ['IN EXAMPLE', '-', '-', 'movie'],
    ['AS EXAMPLE', '-', '-'],
    ['IS EXAMPLE', '-', '-', 'movie'],
    ['MA EXAMPLE', '-', '-', 'movie'],
    ['SE EXAMPLE', '-', '-', 'movie'],
    ['ES EXAMPLE', '-', '-'],
    ['DE EXAMPLE', '-', '-', 'movie'],
    ['EN EXAMPLE', '-', '-', 'movie'],
    ['EN 2024', '-', '-', 'movie'],
    ['PL EXAMPLE', '-', '-'],
    ['CN EXAMPLE', '-', '-'],
    ['CN', '-', '-'],
    ['Ar Example', '-', '-', 'movie'],
    ['Tr Example', '-', '-', 'movie'],
    ['FR & EN EXAMPLE', '-', '-', 'movie'],
    ['FR EN EXAMPLE', '-', '-', 'movie'],
    ['FR/EN | EXAMPLE', '-', '-', 'movie'],
    ['ES-EXAMPLE', 'other', '-'],
    ['En-Example', 'en', '-'],
    ['AT-EXAMPLE', '-', '-'],
    ['AZ-EXAMPLE', '-', '-'],
    ['SLO-MO EXAMPLE', '-', '-', 'movie'],
    ['TV-MA | EXAMPLE', '-', '-', 'series'],
    ['Col·Example', '-', '-', 'movie'],
    ['Sci-Fi EXAMPLE', '-', '-', 'movie'],
  ],
};

const ALL = Object.values(NAMES).flat();
const tagsOf = ([name, , , kind = 'live']: Name, rules = CONTENT_LANGUAGE_RULES): string =>
  classifyCategory(name, kind, rules).tags.join(' ') || '-';

describe('names read by version 1 and by version 2', () => {
  for (const [form, names] of Object.entries(NAMES)) {
    it.each(names)(`${form}: %s`, (...name) => {
      expect(tagsOf(name, RULES_V1), 'version 1').toBe(name[1]);
      expect(tagsOf(name), 'version 2').toBe(name[2]);
    });
  }

  it('the figures of the brief', () => {
    const read = (rules = CONTENT_LANGUAGE_RULES): number =>
      ALL.filter((name) => tagsOf(name, rules) !== '-').length;
    expect({ names: ALL.length, v1: read(RULES_V1), v2: read() }).toEqual({
      names: 111,
      v1: 15,
      v2: 66,
    });
  });
});

describe('what a name keeps to match by (ADR-0020 §2.1)', () => {
  const read = (name: string, kind: CatalogueKind = 'live') =>
    classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);
  const keyOf = (name: string, kind: CatalogueKind = 'live') =>
    categoryKeyOf({ kind, name, adult: false, langTags: read(name, kind).tags });

  it.each([
    ['FR • SPORTS', 'live'],
    ['FR SPORTS', 'live'],
    ['[FR] SPORTS', 'live'],
    ['EU | FR | SPORTS', 'live'],
    ['LIVE | FR | SPORTS', 'live'],
    ['VOD | FR - SPORTS', 'movie'],
    ['SRS | FR - SPORTS', 'series'],
  ] as const)('%s is FR | SPORTS of another account', (name, kind) => {
    expect(read(name, kind).unclaimed).toEqual(['sports']);
    expect(keyOf(name, kind)).toBe(keyOf('FR | SPORTS', kind));
  });

  it.each([
    // A tag doesn't say which language, or which country.
    ['TR • SPORTS', 'DE • SPORTS', 'live'],
    ['MA • SPORTS', 'EG • SPORTS', 'live'],
    ['US • SPORTS', 'UK • SPORTS', 'live'],
    ['AU | SPORTS', 'UK | SPORTS', 'live'],
    ['SRB | SPORTS', 'CRO | SPORTS', 'live'],
    ['Serbia', 'Croatia', 'live'],
    // The word before the code says something.
    ['CA | FR | SPORTS', 'FR | SPORTS', 'live'],
    ['4K | FR | SPORTS', 'FR | SPORTS', 'live'],
    ['24/7 | FR | SPORTS', 'FR | SPORTS', 'live'],
    // Films in Live TV are channels of films.
    ['MOVIES | FR | EXAMPLE', 'FR | EXAMPLE', 'live'],
  ] as const)('%s and %s stay apart', (a, b, kind) => {
    expect(keyOf(a, kind)).not.toBe(keyOf(b, kind));
  });

  it('a name that version 1 read has the key it had', () => {
    for (const [name, v1, , kind = 'live'] of ALL) {
      if (v1 === '-' || tagsOf([name, '', '', kind]) !== v1) continue;
      // `UK | …` after a region: the region goes with the code now.
      if (name.startsWith('EU | UK')) continue;
      const before = classifyCategory(name, kind, RULES_V1);
      expect(read(name, kind), name).toEqual(before);
    }
  });
});

describe('what stays as version 1 reads it', () => {
  it('an item’s name: only the first form, and no code of version 2', () => {
    for (const { name } of ALL.map(([text]) => ({ name: text }))) {
      expect(readItemSignals(name, CONTENT_LANGUAGE_RULES), name).toEqual(
        readItemSignals(name, RULES_V1),
      );
    }
  });
});

describe('speed (loose bound: never flaky)', () => {
  it('reads 5,000 names of every form well within a second', () => {
    const names = Array.from({ length: 5000 }, (_, i) => `${ALL[i % ALL.length]?.[0] ?? ''} ${i}`);
    const start = Date.now();
    for (const name of names) classifyCategory(name, 'live', CONTENT_LANGUAGE_RULES);
    // About 70 ms on the laptop under load.
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it('a very long name costs no more than its length', () => {
    const start = Date.now();
    for (const text of ['-', ' -', '• ', 'FR ', 'VOD | ']) {
      classifyCategory(text.repeat(20_000), 'movie', CONTENT_LANGUAGE_RULES);
    }
    expect(Date.now() - start).toBeLessThan(3000);
  });
});
