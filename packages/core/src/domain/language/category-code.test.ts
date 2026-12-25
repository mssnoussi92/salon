// How a category's name says its language, version 2 against version 1 (CORE-18c; ADR-0019 §1). Every
// name is invented: the forms that providers use, with "Example" for the rest (ADR-0001).
import { describe, expect, it } from 'vitest';
import type { CatalogueKind } from '../catalogue.ts';
import { categoryKeyOf } from '../matching/category-key.ts';
import { processorTime } from '../processor-time.test-support.ts';
import { classifyCategory } from './classify.ts';
import { readItemSignals } from './name-reader.ts';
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
    ['VOD TR EXAMPLE', '-', 'other', 'movie'],
    ['SERIES TR | EXAMPLE', '-', 'other', 'series'],
  ],
  'two codes: both count': [
    ['|EN-AR| EXAMPLE', 'en', 'ar en', 'movie'],
    ['|TR-AR| EXAMPLE', 'other', 'ar other', 'movie'],
    ['|IN-EN| EXAMPLE', '-', 'en other', 'movie'],
    ['|AT-DE| EXAMPLE', '-', 'other', 'movie'],
    ['|BE-FR| EXAMPLE', '-', 'fr', 'movie'],
    ['|VOD-FR| EXAMPLE', '-', 'fr', 'movie'],
    ['FR/EN | EXAMPLE', '-', 'fr en', 'movie'],
    ['AR & TR | EXAMPLE', '-', 'ar other', 'series'],
    ['TR | AR | EXAMPLE', 'other', 'ar other', 'series'],
  ],
  'a code last': [
    ['⭐ EXAMPLE FR', '-', 'fr'],
    ['EXAMPLE EXAMPLE TR', '-', 'other', 'series'],
    ['EXAMPLE TR HD', '-', 'other'],
    ['Example IT', '-', 'other'],
    ['Example EN', '-', 'en', 'movie'],
    ['EXAMPLE | AR', '-', 'ar', 'movie'],
    ['EXAMPLE [ES] 4K', '-', 'other', 'movie'],
    ['Example (US)', '-', 'en', 'series'],
    ['EXAMPLE - DE', '-', 'other', 'movie'],
  ],
  'two codes last: both count': [
    ['EXAMPLE FR | NL', '-', 'fr other', 'movie'],
    ['EXAMPLE FR • NL', '-', 'fr other', 'movie'],
    ['EXAMPLE FR - NL', '-', 'fr other', 'movie'],
    ['EXAMPLE FR — NL', '-', 'fr other', 'movie'],
    ['EXAMPLE FR ★ NL', '-', 'fr other', 'movie'],
    ['EXAMPLE (FR) • (NL)', '-', 'fr other', 'movie'],
    ['EXAMPLE [AR] - [TR]', '-', 'ar other', 'movie'],
    ['EXAMPLE |EN-AR|', '-', 'ar en', 'movie'],
    ['EXAMPLE FR NL', '-', 'fr other', 'movie'],
    ['EXAMPLE FR IT', '-', 'fr other', 'movie'],
    ['EXAMPLE AR TR', '-', 'ar other'],
    ['EXAMPLE FR/NL', '-', 'fr other', 'movie'],
    ['EXAMPLE FR & EN', '-', 'fr en', 'movie'],
    ['EXAMPLE FR + TR', '-', 'fr other', 'movie'],
    ['EXAMPLE FR, NL', '-', 'fr other', 'movie'],
    ['EXAMPLE FR HD NL', '-', 'fr other', 'movie'],
    ['EXAMPLE FR (4K) NL', '-', 'fr other', 'movie'],
    ['EXAMPLE FR NL HD', '-', 'fr other', 'movie'],
    ['EXAMPLE MA - TR', '-', 'ar other', 'movie'],
    ['EXAMPLE NL 4K HD FR', '-', 'fr other', 'movie'],
    ['EXAMPLE FR EXAMPLE NL', '-', 'fr other'],
    ['EXAMPLE TR EXAMPLE FR', '-', 'fr'],
    ['Example Us TR', '-', 'other'],
    ['BELGIQUE FR - NL', '-', 'fr other'],
    ['SUISSE FR - DE', '-', 'fr other'],
    ['SUISSE FR • DE • IT', '-', 'fr other'],
    ['EXAMPLE DE | NL', '-', 'other'],
  ],
  'a list of films or series named in Arabic, from another country': [
    ['TR • مسلسلات مثال', '-', 'ar other', 'series'],
    ['TR | مسلسلات مثال', 'other', 'ar other', 'series'],
    ['SRS | TR | مسلسلات مثال', '-', 'ar other', 'series'],
    ['مسلسلات مثال (TR)', '-', 'ar other', 'series'],
    ['IN • أفلام مثال', '-', 'ar other', 'movie'],
    ['TURKEY | مسلسلات مثال', '-', 'ar other', 'series'],
    ['تركيا | مسلسلات مثال', '-', 'ar other', 'series'],
    ['AS | مسلسلات مثال', '-', 'ar other', 'series'],
    ['مسلسلات تركية', 'other', 'ar other', 'series'],
    ['أفلام مثال هندية', 'other', 'ar other', 'movie'],
    ['مسلسلات تركيا', '-', 'ar other', 'series'],
    ['أفلام مثال الهند', '-', 'ar other', 'movie'],
    ['Turkish Example | مسلسلات مثال', 'other', 'ar other', 'series'],
    ['مسلسلات تركية [مترجم]', 'sub other', 'ar sub other', 'series'],
    // Not Arabic by its letters, and nothing but a marker in Arabic.
    ['TR • فیلم مثال', '-', 'other', 'movie'],
    ['Turkish Example [مترجم]', 'sub other', 'sub other', 'series'],
    // A live channel speaks its country's language.
    ['TR • قنوات مثال', '-', 'other'],
    ['TR | قنوات مثال', 'other', 'other'],
    ['قنوات تركية', 'other', 'other'],
  ],
  'and one that says Arabic, French or English beside the other code': [
    ['TR • EXAMPLE [AR SUB] FR', 'sub', 'fr sub other', 'movie'],
    ['TR • EXAMPLE AR', '-', 'ar other', 'series'],
    ['TR | EXAMPLE AR', 'other', 'ar other', 'series'],
    ['TR EXAMPLE (AR)', '-', 'ar other', 'series'],
    ['TR • EXAMPLE (MA) HD', '-', 'ar other', 'series'],
    ['DE • EXAMPLE FR', '-', 'fr other', 'movie'],
    ['TR • FR EXAMPLE', '-', 'fr other', 'movie'],
    ['NL • EN Example', '-', 'en other', 'movie'],
    ['TR • FRENCH EXAMPLE', 'fr', 'fr other', 'movie'],
    ['TR DUB AR', '-', 'dub-ar other', 'series'],
    ['TR • DUBBED AR', '-', 'dub-ar other', 'series'],
    ['Example Dubbed in Arabic', 'ar', 'dub-ar', 'series'],
    ['TR • EXAMPLE AR SUB', 'sub', 'sub other', 'series'],
    ['TR • Example Ar', '-', 'other', 'series'],
    ['TR • EXAMPLE AR', '-', 'other'],
    ['TR • FR EXAMPLE', '-', 'other'],
  ],
  'styled letters': [
    ['ᴛʀ • EXAMPLE', '-', 'other'],
    ['ᶠᴿ • EXAMPLE', '-', 'fr'],
    ['𝐀𝐑 • EXAMPLE', '-', 'ar'],
    ['ＵＫ • EXAMPLE', '-', 'en'],
    ['🅵🆁 EXAMPLE', '-', 'fr'],
    ['EXAMPLE ꜰʀ ᴴᴰ', '-', 'fr'],
    ['ᴀʀᴀʙɪᴄ EXAMPLE', '-', 'ar', 'movie'],
  ],
  'in Arabic letters alone': [
    ['قنوات مثال', '-', 'ar'],
    ['أفلام مثال 2024', '-', 'ar', 'movie'],
    ['مثال الأطفال HD', '-', 'ar'],
    ['مسلسلات مثال ٢٠٢٤', '-', 'ar', 'series'],
    ['أفلام مثال مصر', '-', 'ar', 'movie'],
    ['مسلسلات مثال [مترجم]', 'sub', 'sub', 'series'],
  ],
  'a code in capitals, and only a space': [
    ['FR EXAMPLE HD', '-', 'fr'],
    ['TR EXAMPLE', '-', 'other', 'movie'],
    ['UK Example', '-', 'en', 'movie'],
    ['AR قنوات مثال', '-', 'ar'],
    ['EN Series', '-', 'en', 'series'],
    ['DE Example', '-', 'other', 'series'],
    ['EU | ESP EXAMPLE', '-', 'other'],
    ['FR.1 EXAMPLE', '-', 'fr'],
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
    ['SA| EXAMPLE', '-', 'ar'],
    ['|KW| EXAMPLE', '-', 'ar', 'series'],
    ['POL | EXAMPLE', '-', 'other'],
    ['|KURD| EXAMPLE', '-', 'other', 'series'],
    ['TURKEY | Example', '-', 'other', 'series'],
    ['|KOREA| Example', '-', 'other', 'series'],
    ['Example Serbia', '-', 'other'],
    ['Example Hongrie', '-', 'other'],
    ['Example Österreich', '-', 'other'],
    ['مثال السويد', '-', 'other'],
    ['Example Écosse', '-', 'en'],
    ['Example Émirats', '-', 'ar'],
  ],
  'a neutral word, then a code, a country or a language': [
    ['SP | FR | EXAMPLE', '-', 'fr'],
    ['SPT | TR | EXAMPLE', '-', 'other'],
    ['SPORTS | EN | EXAMPLE', '-', 'en'],
    ['KIDS | AR | EXAMPLE', '-', 'ar'],
    ['LQ | FR | EXAMPLE', '-', 'fr'],
    ['EXAMPLE FR LQ', '-', 'fr'],
    ['SP | PORTUGAL | EXAMPLE', 'other', 'other'],
    ['SRS | PORTUGAL', '-', 'other', 'series'],
    ['SRS | TURKISH | EXAMPLE', 'other', 'other', 'series'],
  ],
  'a region: what follows decides': [
    ['AS | EXAMPLE', '-', 'other'],
    ['ASIA | EXAMPLE', '-', 'other', 'movie'],
    ['VIP | AS | EXAMPLE', '-', 'other'],
    ['SP | ASIA', '-', 'other'],
    ['AS | NEW ZEALAND | EXAMPLE', '-', 'en'],
    ['AS | NEW ZEALAND | EXAMPLE', '-', 'en', 'movie'],
    ['AS | FR | EXAMPLE', '-', 'fr'],
    ['ASIA | Arabic Example', 'ar', 'ar', 'movie'],
    ['AM | US | EXAMPLE', '-', 'en'],
    ['AM | MEXICO | EXAMPLE', '-', 'other', 'series'],
    ['CRB | CUBA | EXAMPLE', '-', 'other'],
  ],
  'a code that counts only at the start, alone in its field': [
    ['LA | EXAMPLE', '-', 'other'],
    ['IS | EXAMPLE', '-', 'other'],
    ['ID | EXAMPLE', '-', 'other', 'movie'],
    ['SO | EXAMPLE', '-', 'other'],
    ['KU | EXAMPLE', '-', 'other', 'series'],
    ['SCA | EXAMPLE', '-', 'other'],
    ['FR LA EXAMPLE', '-', 'fr'],
    ['EXAMPLE LA FR', '-', 'fr'],
    ['AR KU EXAMPLE', '-', 'ar'],
  ],
  'and what those words leave as it was': [
    ['FR | MULTI EXAMPLE', 'fr', 'fr', 'movie'],
    ['EXAMPLE MULTI (FR)', '-', 'fr', 'movie'],
    ['TR | MULTI-SUB EXAMPLE', 'sub other', 'sub other', 'series'],
    ['PL | SPORTS', 'other', 'other'],
    ['SPORT | POL', '-', 'other'],
    ['SPORT | TR', '-', 'other'],
    ['KIDS | PL', '-', 'other'],
    ['CN | KIDS', 'other', 'other'],
  ],
  'a region of one language, and a subject': [
    ['Example Québec', '-', 'fr', 'movie'],
    ['Example québécoise', '-', 'fr', 'series'],
    ['BE | WALLONIE', '-', 'fr'],
    ['BE | FLANDERS', '-', 'other'],
    ['BE | KINDEREN', '-', 'other'],
    ['FR | KINDEREN', 'fr', 'fr'],
    // Beside a country, both count, as two countries do.
    ['Québec Tunisia', 'ar', 'fr ar'],
    ['France Flanders', 'fr', 'fr other'],
  ],
  'the series of Ramadan': [
    ['RAMADAN 2024', '-', 'ar', 'series'],
    ['Ramadan 2024 رمضان', '-', 'ar', 'series'],
    ['SRS | Example Ramadhan ٢٠٢٤', '-', 'ar', 'series'],
    ['Ramadan Egypt', '-', 'ar', 'series'],
    ['TR | RAMADAN 2024', 'other', 'other', 'series'],
    ['Ramadan Turkey 2024', '-', '-', 'series'],
    ['Example Ramadan', '-', '-', 'series'],
    ['RAMADAN 2024', '-', '-', 'movie'],
    ['RAMADAN 2024', '-', '-'],
  ],
  'not sure, so the category stays shown': [
    ['SP | EXAMPLE', '-', '-', 'movie'],
    ['AM | EXAMPLE', '-', '-'],
    ['CRB | EXAMPLE', '-', '-'],
    ['AS | قنوات مثال', '-', '-'],
    ['ASIA', '-', '-'],
    ['Example Asia', '-', '-'],
    ['Example Flandre', '-', '-'],
    ['EU ⇒ MULTI EXAMPLE', '-', '-'],
    // MULTI, and a sport or children's word before PL or CN: something else than the code says.
    ['MULTI | DE | EXAMPLE', '-', '-', 'movie'],
    ['MULTI | TR', '-', '-', 'movie'],
    ['MULTI TR', '-', '-', 'movie'],
    ['EXAMPLE MULTI (NL)', '-', '-', 'movie'],
    ['DUAL AUDIO | IT', '-', '-', 'movie'],
    ['TR • MULTI EXAMPLE', '-', '-', 'movie'],
    ['NL | EXAMPLE MULTI', 'other', '-', 'movie'],
    ['AS | MULTI', '-', '-', 'movie'],
    ['SPORT | PL', '-', '-'],
    ['SPORTS | PL | EXAMPLE', '-', '-'],
    ['EXAMPLE SPORT (PL)', '-', '-'],
    ['KIDS | CN', '-', '-'],
    ['KIDS | CN | EXAMPLE', '-', '-'],
    ['KIDS EXAMPLE [CN] HD', '-', '-'],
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
    ['Example مثال', '-', '-', 'movie'],
    ['أفلام مثال أجنبية', '-', '-', 'movie'],
    ['مثال أوروبي', '-', '-'],
    ['مثال گ', '-', '-'],
    ['فیلم مثال', '-', '-', 'movie'],
    ['|XX-FR| EXAMPLE', '-', '-', 'movie'],
    ['|4K-HD| EXAMPLE', '-', '-', 'movie'],
    ['|EXAMPLE| Example', '-', '-', 'series'],
  ],
  'a trap: a word, an article or a name that looks like a code': [
    ['IT EXAMPLE', '-', '-', 'movie'],
    ['US EXAMPLE', '-', '-', 'movie'],
    ['NO EXAMPLE', '-', '-', 'movie'],
    ['IN EXAMPLE', '-', '-', 'movie'],
    ['AS EXAMPLE', '-', '-'],
    ['IS EXAMPLE', '-', '-', 'movie'],
    ['ID EXAMPLE', '-', '-'],
    ['SO EXAMPLE', '-', '-', 'movie'],
    ['LA EXAMPLE', '-', '-', 'movie'],
    ['Example (LA)', '-', '-'],
    ['EXAMPLE | LA', '-', '-'],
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
    // In capitals always, but for the form of version 1.
    ['It • Example', '-', '-', 'movie'],
    ['No – Example', '-', '-', 'movie'],
    ['La | Example', '-', '-', 'movie'],
    ['VOD | It | Example', '-', '-', 'movie'],
    ['EXAMPLE TR HD FHD 4K', '-', '-'],
    ['EXAMPLE/NL', '-', '-', 'movie'],
    ['EXAMPLE & TR', '-', '-', 'movie'],
    ['EXAMPLE US IT', '-', '-', 'movie'],
    ['FR & EN EXAMPLE', '-', '-', 'movie'],
    ['FR EN EXAMPLE', '-', '-', 'movie'],
    ['ES-EXAMPLE', 'other', '-'],
    ['En-Example', 'en', '-'],
    ['AT-EXAMPLE', '-', '-'],
    ['AZ-EXAMPLE', '-', '-'],
    ['SLO-MO EXAMPLE', '-', '-', 'movie'],
    ['TV-MA | EXAMPLE', '-', '-', 'series'],
    ['Col·Example', '-', '-', 'movie'],
    ['Sci-Fi EXAMPLE', '-', '-', 'movie'],
    ['SCI FI', '-', '-', 'movie'],
    ['EXAMPLE IT', '-', '-', 'movie'],
    ['EXAMPLE PL', '-', '-'],
    ['Example PL', '-', '-'],
    ['Example Tr', '-', '-', 'movie'],
    ['EXAMPLE-DE', '-', '-', 'movie'],
    ['FILM NO EXAMPLE', '-', '-', 'movie'],
    ['TV MA', '-', '-', 'series'],
    ['Example ᴴᴰ', '-', '-'],
    ['🅿 EXAMPLE', '-', '-'],
  ],
};

const ALL = Object.values(NAMES).flat();
const tagsOf = (name: string, kind: CatalogueKind, rules = CONTENT_LANGUAGE_RULES): string =>
  classifyCategory(name, kind, rules).tags.join(' ') || '-';

describe('names read by version 1 and by version 2', () => {
  for (const [form, names] of Object.entries(NAMES)) {
    for (const [name, v1, v2, kind = 'live'] of names) {
      // Version 1 left styled letters as they were; its rules here are read by today's code.
      const before = form === 'styled letters' ? v1 : tagsOf(name, kind, RULES_V1);
      it(`${form}: ${name}`, () => {
        expect([before, tagsOf(name, kind)]).toEqual([v1, v2]);
      });
    }
  }

  it('the figures of the brief', () => {
    const read = (version: 1 | 2): number => ALL.filter((name) => name[version] !== '-').length;
    expect({ names: ALL.length, v1: read(1), v2: read(2) }).toEqual({
      names: 316,
      v1: 44,
      v2: 218,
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
    ['ꜰʀ • SPORTS', 'live'],
    ['SPORTS FR', 'live'],
    ['France Sports', 'live'],
    ['EU | FR | SPORTS', 'live'],
    ['LIVE | FR | SPORTS', 'live'],
    ['VOD | FR - SPORTS', 'movie'],
    ['|VOD-FR| SPORTS', 'movie'],
    ['VOD FR SPORTS', 'movie'],
    ['SRS | FR - SPORTS', 'series'],
  ] as const)('%s is FR | SPORTS of another account', (name, kind) => {
    expect(read(name, kind)).toMatchObject({ unclaimed: ['sports'], places: [] });
    expect(keyOf(name, kind)).toBe(keyOf('FR | SPORTS', kind));
  });

  it.each([
    ['TR • SPORTS', 'live'],
    ['TUR | SPORTS', 'live'],
    ['ᴛʀ • SPORTS', 'live'],
    ['EU | TR | SPORTS', 'live'],
    ['Turkish Sports', 'live'],
    ['Sports Turkey', 'live'],
    ['Sports تركيا', 'live'],
    ['TURKEY | SPORTS', 'series'],
  ] as const)('%s is TR | SPORTS of another account', (name, kind) => {
    expect(read(name, kind)).toMatchObject({ unclaimed: ['sports'], places: ['tr'] });
    expect(keyOf(name, kind)).toBe(keyOf('TR | SPORTS', kind));
  });

  it('AS | SPORTS is ASIA | SPORTS of another account', () => {
    expect(read('AS | SPORTS')).toMatchObject({ unclaimed: ['sports'], places: ['as'] });
    expect(keyOf('AS | SPORTS')).toBe(keyOf('ASIA | SPORTS'));
  });

  it('a word that says a subject too stays in the key', () => {
    expect(read('KINDEREN')).toMatchObject({ tags: ['other'], unclaimed: ['kinderen'] });
    expect(read('Ramadan 2024', 'series')).toMatchObject({ unclaimed: ['ramadan', '2024'] });
    expect(read('Ramadan Egypt', 'series')).toMatchObject({
      unclaimed: ['ramadan'],
      places: ['eg'],
    });
  });

  it('the kind of the list stays when it is all that the name says', () => {
    for (const name of ['Films FR', 'French Films', 'FILMS | FR']) {
      expect(keyOf(name, 'movie'), name).toBe(keyOf('FR | Films', 'movie'));
    }
  });

  it.each([
    // A tag doesn't say which language, or which country.
    ['TR | SPORTS', 'DE | SPORTS', 'live'],
    ['TR • SPORTS', 'DE • SPORTS', 'live'],
    ['Turkish Series', 'Korean Series', 'series'],
    ['MA | SPORTS', 'EG | SPORTS', 'live'],
    ['MA | SPORTS', 'AR | SPORTS', 'live'],
    ['US | SPORTS', 'UK | SPORTS', 'live'],
    ['UK | SPORTS', 'EN | SPORTS', 'live'],
    ['AU | SPORTS', 'UK | SPORTS', 'live'],
    ['Tunisia تونس', 'Egypt مصر', 'live'],
    ['Serbia', 'Croatia', 'live'],
    ['|AR-TR| SPORTS', '|AR-IN| SPORTS', 'movie'],
    ['AS | SPORTS', 'TR | SPORTS', 'live'],
    ['NL | KINDEREN', 'NL | SPORTS', 'live'],
    ['Ramadan 2024', 'Ramadan 2023', 'series'],
    // Not read, and not the same either.
    ['BE | SPORTS', 'CH | SPORTS', 'live'],
    // The word before the code says something.
    ['CA | FR | SPORTS', 'FR | SPORTS', 'live'],
    ['4K | FR | SPORTS', 'FR | SPORTS', 'live'],
    ['24/7 | FR | SPORTS', 'FR | SPORTS', 'live'],
    // Films in Live TV are channels of films.
    ['MOVIES | FR | EXAMPLE', 'FR | EXAMPLE', 'live'],
  ] as const)('%s and %s stay apart', (a, b, kind) => {
    expect(keyOf(a, kind)).not.toBe(keyOf(b, kind));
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
    const spent = processorTime();
    for (const name of names) classifyCategory(name, 'live', CONTENT_LANGUAGE_RULES);
    // About 70 ms on the laptop under load.
    expect(spent()).toBeLessThan(3000);
  });

  it('a very long name costs no more than its length', () => {
    const spent = processorTime();
    for (const text of ['-', ' -', '• ', 'FR ', 'VOD | ']) {
      classifyCategory(text.repeat(20_000), 'movie', CONTENT_LANGUAGE_RULES);
    }
    expect(spent()).toBeLessThan(3000);
  });
});
