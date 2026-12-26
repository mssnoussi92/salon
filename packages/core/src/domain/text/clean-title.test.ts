// Clean titles (US-29b; PRD US-29 AC1, AC3, AC4) over the invented test set of clean-title.names.ts,
// and the rules one by one. Every title here is invented (ADR-0001).
import { describe, expect, expectTypeOf, it } from 'vitest';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { MATCH_RULES } from '../matching/rules.ts';
import { processorTime } from '../processor-time.test-support.ts';
import { cleanTitle, type CleanTitle } from './clean-title.ts';
import { NAME_CASES, NAME_GROUPS, type NameCase } from './clean-title.names.ts';
import { foldWords } from './normalise.ts';
import { TITLE_RULES, type TitleRules } from './title-rules.ts';
import { areTags } from './title-tags.ts';

/** What a reader wants, title and year (AC4): the measure of the test set. */
const isClean = ({ raw, given, want, year }: NameCase): boolean => {
  const got = cleanTitle(raw, given);
  return got.title === want && got.year === year;
};
const titleOf = (raw: string, rules?: TitleRules): string =>
  cleanTitle(raw, undefined, rules).title;
/** The title when the provider's own year field says `year`. */
const titleIn = (year: number, raw: string): string => cleanTitle(raw, year).title;
const FILM = 'Umbrella Court';

describe('the test set (US-29 AC4)', () => {
  it('holds at least 200 names, each once', () => {
    expect(NAME_CASES.length).toBeGreaterThanOrEqual(200);
    // A year without brackets is another case with another year field.
    const keys = NAME_CASES.map(({ raw, given }) => `${raw}|${String(given)}`);
    expect(new Set(keys).size).toBe(NAME_CASES.length);
  });

  it.each(NAME_CASES.map((name) => [name.raw, name.given, name] as const))(
    '%j, %s',
    (raw, given, name) => {
      const { kept } = name;
      const got = cleanTitle(raw, given);
      expect(got.title).toBe(kept?.title ?? name.want);
      expect(got.year).toBe(kept === undefined ? name.year : kept.year);
      if (kept !== undefined) return;
      expect(got.tags).toStrictEqual(name.tags);
      expect(got.langTags).toStrictEqual(name.lang);
    },
  );

  it('is clean in 95 % of the names or more: the table of docs/briefs/US-29b.md §7', () => {
    const table = Object.fromEntries(
      Object.entries(NAME_GROUPS).map(([group, names]: [string, readonly NameCase[]]) => [
        group,
        `${names.filter(isClean).length} of ${names.length}`,
      ]),
    );
    expect(table).toStrictEqual({
      French: '51 of 53',
      English: '52 of 55',
      Arabic: '53 of 53',
      'Turkish and others': '21 of 21',
      'Must stay': '38 of 38',
      'Title is a code': '12 of 13',
      'Country kept': '5 of 5',
      'Bare year': '19 of 19',
      Marks: '12 of 14',
      'Added date': '15 of 17',
      'Date is title': '38 of 38',
      'Nothing left': '8 of 8',
    });
    expect(NAME_CASES.filter(isClean).length / NAME_CASES.length).toBeGreaterThanOrEqual(0.95);
  });

  it('says of every untidy name why it is one', () => {
    expect(NAME_CASES.filter((name) => !isClean(name))).toStrictEqual(
      NAME_CASES.filter(({ kept }) => kept !== undefined),
    );
  });
});

describe('what never happens', () => {
  const known = new Set(
    [
      ...TITLE_RULES.atBothEnds,
      ...TITLE_RULES.atTheEnd,
      ...TITLE_RULES.betweenSeparators,
      ...MATCH_RULES.qualityWords,
      ...MATCH_RULES.versionWords,
      ...[CONTENT_LANGUAGE_RULES.prefixes, CONTENT_LANGUAGE_RULES.words].flatMap((phrases) =>
        Object.values(phrases).flat(),
      ),
    ].flatMap(foldWords),
  );

  const dated = NAME_GROUPS['Added date'].map(({ raw }) => raw);

  it.each(NAME_CASES)('$raw, $given, loses only tags and its year', ({ raw, given }) => {
    const { title, year } = cleanTitle(raw, given);
    const left = foldWords(title);
    // The title's words are the raw name's, in the same order: what is between them went.
    const gone = foldWords(raw).filter((word) => {
      if (word !== left[0]) return true;
      left.shift();
      return false;
    });
    expect(left).toStrictEqual([]);
    for (const word of gone) {
      const isTag = known.has(word) || known.has(word.replace(/\u0647$/, ''));
      if (dated.includes(raw) && /^(?:[0-3][0-9]|20[0-9]{2})$/.test(word)) continue;
      expect(isTag || word === String(year), `${word} went from ${raw}`).toBe(true);
    }
  });

  it('cleans a clean title no further, but for a second year in brackets or a second code', () => {
    for (const { raw, given } of NAME_CASES) {
      const { title } = cleanTitle(raw, given);
      if (/\(\d{4}\)|^(US|IT) /.test(title)) continue;
      expect(titleOf(title), raw).toBe(title);
    }
  });

  it('gives an empty title only for an empty name', () => {
    for (const { raw, given } of NAME_CASES) {
      expect(cleanTitle(raw, given).title === '', raw).toBe(raw === '');
    }
  });

  it('shows no private-use mark, in a title or in a tag', () => {
    // Every two of these, joined each way.
    const pieces = ['FR', 'US', 'It', '4K', '(Full [FR] HD)', '(UK [4K] HD)', '|FR|', '(US 2019)'];
    pieces.push('[MULTI [4K] SUB]', FILM, 'مترجم عربي', '2021', '\uE000', '\uE001', '\uE002');
    const raws = NAME_CASES.map(({ raw }) => raw);
    for (const joint of [' ', ' | ', '|', ' - ', ': ', '']) {
      for (const a of pieces) {
        for (const b of pieces) raws.push(a + joint + b, `${a}${joint}${FILM} ${b}`);
      }
    }
    for (const raw of raws) {
      const { title, tags } = cleanTitle(raw, 2021);
      // A name that comes back as it is keeps what the provider wrote.
      const shown = title === raw ? tags : [title, ...tags];
      expect(shown.join(), raw).not.toMatch(/[\uE000-\uF8FF]/);
    }
  });

  it('touches nothing of a name with nothing to take off, not even its spaces', () => {
    const raw = '  Umbrella   Court \u200F';
    expect(cleanTitle(raw)).toStrictEqual({ title: raw, tags: [], langTags: [] });
  });
});

describe('where a tag may go', () => {
  it.each(TITLE_RULES.atBothEnds)('%s: at both ends, with no separator', (tag) => {
    expect(titleOf(`${FILM} ${tag}`)).toBe(FILM);
    expect(titleOf(`${tag} ${FILM}`)).toBe(FILM);
    expect(titleOf(`Umbrella ${tag} Court`)).toBe(`Umbrella ${tag} Court`);
  });

  it.each(TITLE_RULES.atTheEnd)('%s: at the end, with no separator', (tag) => {
    const bare = tag.replace(/[[\]]/g, '');
    expect(titleOf(`${FILM} ${bare}`)).toBe(FILM);
    expect(titleOf(`${bare} ${FILM}`)).toBe(`${bare} ${FILM}`);
    expect(titleOf(`${bare} - ${FILM}`)).toBe(FILM);
  });

  it.each(TITLE_RULES.betweenSeparators)('%s: between separators', (tag) => {
    const written = tag.toUpperCase();
    expect(titleOf(`${FILM} - ${written}`)).toBe(FILM);
    expect(titleOf(`${written}: ${FILM}`)).toBe(FILM);
  });

  it.each(['VO', 'Sub', 'Subs', 'Dub', 'Subtitled', 'FR', 'EN'])(
    '%s: not with no separator',
    (tag) => {
      expect(titleOf(`${FILM} ${tag.toUpperCase()}`)).toBe(`${FILM} ${tag.toUpperCase()}`);
    },
  );

  it.each([
    ...TITLE_RULES.inCapitals.filter((word) => word !== 'Subs'),
    ...Object.values(CONTENT_LANGUAGE_RULES.prefixes).flat(),
  ])('%s: outside brackets, in capitals only', (word) => {
    const small = word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    expect(titleOf(`${word.toUpperCase()} - ${FILM}`)).toBe(FILM);
    expect(titleOf(`${small} - ${FILM}`)).toBe(`${small} - ${FILM}`);
    expect(titleOf(`${word.toUpperCase()} | ${FILM}`)).toBe(FILM);
    expect(titleOf(`${small} | ${FILM}`)).toBe(`${small} | ${FILM}`);
    expect(titleOf(`EN | ${small} | Season 2`)).toBe(`${small} | Season 2`);
    expect(titleOf(`EN | ${small} (2031)`)).toBe(small);
    expect(titleOf(`[${small}] ${FILM}`)).toBe(FILM);
  });

  it.each(Object.values(CONTENT_LANGUAGE_RULES.words).flat())(
    '%s, a language word: in brackets only',
    (word) => {
      expect(titleOf(`${FILM} (${word})`)).toBe(FILM);
      if (TITLE_RULES.atTheEnd.includes(word)) return; // VF, VFF: version words too.
      expect(titleOf(`EN | ${word} | Season 1`)).toBe(`${word} | Season 1`);
      expect(titleOf(`EN | ${word} (2031)`)).toBe(word);
      for (const kept of [`${word} | Season 1`, `|${word}| ${FILM}`, `${FILM} | ${word}`]) {
        expect(titleOf(kept)).toBe(kept);
      }
    },
  );

  it('takes one code before a title, in capitals too: the second may be the title', () => {
    expect(cleanTitle('EN | IT | 2031')).toMatchObject({ title: 'IT | 2031', langTags: ['en'] });
    expect(titleOf('EN: US: SEASON 2')).toBe('US: SEASON 2');
    expect(titleOf('EN|US|SEASON 2')).toBe('US|SEASON 2');
    expect(titleOf('EN | - US - SEASON 2')).toBe('US - SEASON 2');
    expect(titleOf('EN | - IT | SEASON 2')).toBe('IT | SEASON 2');
    expect(titleOf('EN - 4K | US HD | SEASON 2')).toBe('US | SEASON 2');
    expect(titleOf('EN | IT 4K SEASON 2')).toBe('IT 4K SEASON 2');
    expect(titleOf('[EN] IT - SEASON 2')).toBe('IT - SEASON 2');
    expect(titleOf('EN | FR | IT | SEASON 2')).toBe('FR | IT | SEASON 2');
    expect(titleOf('EN | FR - IT | SEASON 2')).toBe('FR - IT | SEASON 2');
    // The price: two codes that are two tags.
    expect(titleOf(`AR | EN | ${FILM}`)).toBe(`EN | ${FILM}`);
    // Codes together, in brackets, beside a marker or after the title are tags as before.
    for (const raw of [
      `AR/EN | ${FILM}`,
      `| AR, EN | ${FILM}`,
      `[AR] [EN] ${FILM}`,
      `|AR| |EN| ${FILM}`,
      `EN | FR SUBS | ${FILM}`,
      `AR | ${FILM} | EN`,
      `AR | ${FILM} | EN - FR`,
      `AR - ${FILM} - EN`,
    ]) {
      expect(titleOf(raw), raw).toBe(FILM);
    }
  });

  it('gives the raw name when only codes are left: any of them may be the title', () => {
    const raws = ['EN | IT', 'EN | IT (2031)', 'IT - FR (2031)', 'FR | US HD', '4K (US)'];
    // First in the name, a code tells no two series apart: it is a tag, and nothing is left.
    for (const raw of [...raws, 'US HD (2019)', 'UK 4K']) {
      expect(cleanTitle(raw)).toStrictEqual({ title: raw, tags: [], langTags: [] });
    }
  });

  it('knows in brackets every word the classifier and the matching take off', () => {
    const { markers, prefixes, words } = CONTENT_LANGUAGE_RULES;
    const tags = [
      ...[markers, prefixes, words].flatMap((phrases) => Object.values(phrases).flat()),
      ...MATCH_RULES.qualityWords,
      ...MATCH_RULES.versionWords,
      ...TITLE_RULES.qualityWords,
      ...TITLE_RULES.dubWords,
      ...Object.values(TITLE_RULES.markers).flat(),
    ];
    for (const tag of tags) {
      expect(titleOf(`${FILM} [${tag.replace(/[[\]]/g, '')}]`), tag).toBe(FILM);
    }
  });

  it('takes a word the rules give no place in brackets only', () => {
    expect(titleOf(`${FILM} [Backup]`)).toBe(FILM);
    for (const kept of [
      `French - ${FILM}`,
      `${FILM} - Backup`,
      `Backup | ${FILM}`,
      `${FILM} Arabic`,
    ]) {
      expect(titleOf(kept)).toBe(kept);
    }
  });

  it('keeps a bracket or a field with one word that is not a tag', () => {
    for (const kept of [`${FILM} (HD Remaster)`, `FR Nord - ${FILM}`, `${FILM} (2010-2014)`]) {
      expect(titleOf(kept)).toBe(kept);
    }
  });

  it('takes Ultra HD in its three spellings alike', () => {
    for (const tag of ['Ultra HD', 'Ultra-HD', 'UltraHD']) {
      for (const raw of [`${FILM} ${tag}`, `${FILM} [${tag}]`, `${FILM} - ${tag}`]) {
        expect(cleanTitle(raw)).toStrictEqual({ title: FILM, tags: [tag], langTags: [] });
      }
    }
  });

  it('keeps a tag after a word that wants one after it, or joined by & or +', () => {
    for (const kept of ['Filming in 4K', 'Le Multi', 'The HD', `${FILM} & HD`, `${FILM} + 4K`]) {
      expect(titleOf(kept)).toBe(kept);
    }
  });

  it('keeps a code that tells two series apart after a title, not before it', () => {
    expect(titleOf(`${FILM} (UK)`)).toBe(`${FILM} (UK)`);
    expect(titleOf(`${FILM} (2019) US`)).toBe(`${FILM} US`);
    expect(titleOf(`US - ${FILM}`)).toBe(FILM);
    expect(titleOf(`${FILM} [US]`)).toBe(FILM);
    expect(titleOf(`${FILM} | US`)).toBe(FILM);
  });

  it('keeps that code when other tags stand beside it, and takes them', () => {
    expect(cleanTitle(`${FILM} (HD, UK, 2019)`)).toStrictEqual({
      title: `${FILM} (UK)`,
      year: 2019,
      tags: ['HD'],
      langTags: [],
    });
    expect(cleanTitle(`${FILM} (EN UK)`)).toMatchObject({
      title: `${FILM} (UK)`,
      langTags: ['en'],
    });
    expect(titleOf(`${FILM} (US/UK)`)).toBe(`${FILM} (US/UK)`);
    expect(titleOf(`${FILM} - HD UK`)).toBe(`${FILM} - UK`);
    expect(titleOf(`${FILM} – UK HD – 4K`)).toBe(`${FILM} – UK`);
    expect(titleOf(`${FILM} 4K US`)).toBe(`${FILM} US`);
    expect(titleOf(`${FILM} [HD] UK - Part 2`)).toBe(`${FILM} UK - Part 2`);
    expect(titleOf(`${FILM} [HD] UK 4K Part 2`)).toBe(`${FILM} UK Part 2`);
    // After a pipe the code is a tag, with a dash after it too: it tells no two series apart.
    expect(titleOf(`${FILM} | US`)).toBe(FILM);
    expect(titleOf(`${FILM} | US - Part 2`)).toBe(`${FILM} | Part 2`);
    // Too many codes to tell which is which: all of it stays.
    expect(titleOf(`${FILM} HD FR EN - UK`)).toBe(`${FILM} HD FR EN - UK`);
    // Before the title, in square brackets, or the subtitles' language: a tag.
    expect(titleOf(`US HD - ${FILM}`)).toBe(FILM);
    expect(titleOf(`[4K] US - ${FILM}`)).toBe(FILM);
    expect(titleOf(`${FILM} [US 2019]`)).toBe(FILM);
    expect(titleOf(`${FILM} (US Subs)`)).toBe(FILM);
  });

  it('takes `مترجم عربي` and `مدبلج عربي` at the end after two title words or more', () => {
    for (const marker of ['مترجم عربي', 'مدبلج عربي']) {
      expect(titleOf(`${FILM} ${marker}`)).toBe(FILM);
      expect(titleOf(`${FILM} - ${marker}`)).toBe(FILM);
      expect(titleOf(`Umbrella ${marker}`)).toBe(`Umbrella ${marker}`);
    }
    expect(titleOf(`${FILM} عربي`)).toBe(`${FILM} عربي`);
  });
});

describe('the separators', () => {
  it.each(['|', '│', '┃', '❘', '¦', '｜'])('%s is a pipe', (pipe) => {
    expect(titleOf(`FR ${pipe} ${FILM}`)).toBe(FILM);
    expect(titleOf(`${FILM} ${pipe}4K${pipe}`)).toBe(FILM);
    expect(titleOf(`FR ${pipe} ${FILM} ${pipe} Part 2`)).toBe(`${FILM} ${pipe} Part 2`);
  });

  it.each(['-', '‐', '–', '—', '−', '--'])('%s is a dash, with a space beside it', (dash) => {
    expect(titleOf(`FR ${dash} ${FILM}`)).toBe(FILM);
    expect(titleOf(`FR${dash} ${FILM}`)).toBe(FILM);
    expect(titleOf(`FR${dash}${FILM}`)).toBe(`FR${dash}${FILM}`);
    expect(titleOf(`${FILM} ${dash} 4K ${dash} Part 2 [HD]`)).toContain('4K');
  });

  it('closes the title over what went', () => {
    expect(titleOf(`${FILM} (2019) - Part 2`)).toBe(`${FILM} - Part 2`);
    expect(titleOf(`${FILM} - (2019) - Part 2`)).toBe(`${FILM} - Part 2`);
    expect(titleOf(`${FILM} (2019): Part 2`)).toBe(`${FILM}: Part 2`);
    expect(titleOf(`${FILM} | [FR] | Part 2`)).toBe(`${FILM} | Part 2`);
    expect(titleOf(`${FILM} [HD], Part 2`)).toBe(`${FILM}, Part 2`);
    expect(titleOf(`${FILM}, HD`)).toBe(FILM);
    expect(titleOf(`-- FR -- ${FILM} --`)).toBe(FILM);
    expect(titleOf(`[FR (VOSTFR)] ${FILM}`)).toBe(FILM);
  });

  it('keeps brackets that do not close, or close with another one', () => {
    for (const kept of [`${FILM} [HD`, `${FILM} (2019]`]) expect(titleOf(kept)).toBe(kept);
  });
});

describe('the year', () => {
  it('is one of 1900 to 2099, in brackets', () => {
    expect(cleanTitle(`${FILM} (1900)`).year).toBe(MATCH_RULES.yearMin);
    expect(cleanTitle(`${FILM} (2099)`).year).toBe(MATCH_RULES.yearMax);
    for (const kept of [`${FILM} (1899)`, `${FILM} (2100)`, `${FILM} (05.2019)`]) {
      expect(cleanTitle(kept)).toStrictEqual({ title: kept, tags: [], langTags: [] });
    }
  });

  it('is absent, not undefined, when the name has none', () => {
    expect(cleanTitle(`FR - ${FILM}`)).not.toHaveProperty('year');
    expect(cleanTitle(`FR - ${FILM}`, 2021)).not.toHaveProperty('year');
  });

  it('goes without brackets where the provider’s own year says the same (OD-19)', () => {
    for (const raw of [
      `${FILM} 2021`,
      `${FILM} – 2021 –`,
      `${FILM}, 2021`,
      `${FILM}: 2021`,
      `${FILM} ٢٠٢١`,
      `EN | ${FILM} | 2021 | HD`,
      `${FILM} 2021 [FR] VOSTFR`,
      `${FILM} HD 2021`,
    ]) {
      expect(cleanTitle(raw, 2021), raw).toMatchObject({ title: FILM, year: 2021 });
      for (const other of [undefined, 2020]) {
        expect(cleanTitle(raw, other), raw).not.toHaveProperty('year');
        expect(cleanTitle(raw, other).title, raw).toMatch(/2021|٢٠٢١/);
      }
    }
    // The field says another one: the title keeps it, whatever is before it.
    expect(cleanTitle(`${FILM} - 2021`, 2020)).toMatchObject({ title: `${FILM} - 2021` });
    expect(titleIn(2021, `${FILM} 2021 | Part 2`)).toBe(`${FILM} | Part 2`);
    expect(titleIn(2021, `${FILM} | 2021 | Part 2`)).toBe(`${FILM} | Part 2`);
  });

  it('goes alone in the last field when the provider’s own is empty (OD-34)', () => {
    for (const raw of [
      ...[`${FILM} - 2021`, `${FILM} -2021`, `${FILM} – ٢٠٢١`, `FR - ${FILM} - 2021`],
      ...[`${FILM} | 2021`, `| ${FILM} | 2021 |`, `${FILM} [HD] - 2021`, `${FILM} - 2021 ✅`],
    ]) {
      expect(cleanTitle(raw), raw).toMatchObject({ title: FILM, year: 2021 });
      expect(cleanTitle(raw, 2021), raw).toMatchObject({ title: FILM, year: 2021 });
    }
    // Not after a word, nor before anything, nor alone, nor a year that no list can have.
    for (const kept of [
      ...[`${FILM} 2021`, `${FILM}-2021`, `${FILM}: 2021`, `${FILM} - 2021 - Part 2`],
      ...['2021', '- 2021', `2021 - ${FILM}`, `${FILM} - 2077`, `${FILM} - 1821`],
      ...[`${FILM} - Class of 2021`, `${FILM} - 12021`, `${FILM} 2018 - 2021 -`],
    ]) {
      expect(cleanTitle(kept), kept).toStrictEqual({ title: kept, tags: [], langTags: [] });
    }
    // Nor the end of a run; but a year that isn't before it, or that is the title, starts none.
    for (const run of [
      ...[`${FILM} 2018 - 2021`, `${FILM} - 2018 - 2021`, `${FILM} | 2018 | 2021`],
    ]) {
      expect(cleanTitle(run), run).toStrictEqual({ title: run, tags: [], langTags: [] });
    }
    expect(cleanTitle(`${FILM} 2049 - 2021`)).toMatchObject({ title: `${FILM} 2049`, year: 2021 });
    expect(cleanTitle('1917 - 2021')).toMatchObject({ title: '1917', year: 2021 });
    // The one in brackets is the year, and the other the title's.
    expect(cleanTitle(`${FILM} - 2021 (2024)`)).toMatchObject({
      title: `${FILM} - 2021`,
      year: 2024,
    });
  });

  it('stays without brackets where it is not after the title, or is part of a word', () => {
    for (const kept of [
      '2021',
      `2021 - ${FILM}`,
      `2021 | ${FILM}`,
      `${FILM} 2021: Part 2`,
      `${FILM} - 2021 - Part 2`,
      `${FILM} 2021!`,
      `${FILM} "2021"`,
      `${FILM} (Part One 2021)`,
      `${FILM}-2021`,
      `${FILM} 2018-2021`,
      `${FILM} 05.2021`,
      `${FILM} & 2021`,
      `${FILM} 2021+`,
    ]) {
      expect(cleanTitle(kept, 2021)).toStrictEqual({ title: kept, tags: [], langTags: [] });
    }
    expect(cleanTitle('FR | 2021', 2021)).toMatchObject({ title: '2021', langTags: ['fr'] });
    // Nothing but a code is left: the raw name.
    expect(titleIn(2021, 'EN | US 2021')).toBe('EN | US 2021');
  });

  it('stays after a word that wants one after it', () => {
    for (const word of [...TITLE_RULES.leadingWords, ...TITLE_RULES.beforeYear]) {
      expect(titleIn(2021, `Umbrella ${word} 2021`)).toBe(`Umbrella ${word} 2021`);
    }
    expect(titleIn(2000, 'L’An 2000')).toBe('L’An 2000');
  });

  it('is the title’s where another says it: in brackets, or after it', () => {
    for (const raw of ['(2021)', '[2021]', '|2021|', '2021', '- 2021', '| 2021', '2021 [HD]']) {
      expect(cleanTitle(`Larkhollow 2021 ${raw}`, 2021), raw).toMatchObject({
        title: 'Larkhollow 2021',
        year: 2021,
      });
    }
  });
});

describe('a date added with the film (CHORE-NAMES-20)', () => {
  it('goes at the end, or in brackets anywhere, and is no year of the film', () => {
    for (const raw of [
      `${FILM} 12/2025`,
      `${FILM} - 12/2025`,
      `${FILM}: 12/2025`,
      `${FILM} | 12/2025 | HD`,
      `${FILM} 12/2025 [FR] VOSTFR`,
      `${FILM} HD 12/2025`,
      `[12-2025] ${FILM}`,
      `${FILM} [31.12]`,
      `[FR] [18-12] ${FILM}`,
      `${FILM} (12/18/2025)`,
    ]) {
      const { title, year, tags } = cleanTitle(raw);
      expect([title, year], raw).toEqual([FILM, undefined]);
      expect(tags.join(), raw).not.toMatch(/\d/);
    }
    // The provider's own year goes too, on either side of it.
    expect(cleanTitle(`${FILM} 2024 12/2025`, 2024)).toMatchObject({ title: FILM, year: 2024 });
    expect(cleanTitle(`${FILM} 12/2025 (2024)`)).toMatchObject({ title: FILM, year: 2024 });
    expect(cleanTitle(`${FILM} 12/2025`, 2025)).toMatchObject({ title: FILM, tags: [] });
  });

  it('goes only of a year when lists had such dates, and of a month and a day there are', () => {
    const { addedFrom, addedUntil } = TITLE_RULES;
    expect([addedFrom, addedUntil]).toEqual([2015, 2035]);
    // Every shape that holds a year.
    const datedIn = (year: number): string[] => [
      `${FILM} 12/${String(year)}`,
      `${FILM} (12/${String(year)})`,
      `${FILM} [12-${String(year)}]`,
      `${FILM} (18/12/${String(year)})`,
      `${FILM} [12.18.${String(year)}]`,
      `${FILM} [${String(year)}-12-18]`,
      `${FILM} [18.12.${String(year % 100)}]`,
      `${FILM} {12/18/${String(year % 100)}}`,
    ];
    for (const raw of [...datedIn(addedFrom), ...datedIn(addedUntil)]) {
      expect(titleOf(raw), raw).toBe(FILM);
    }
    for (const kept of [
      ...datedIn(addedFrom - 1),
      ...datedIn(addedUntil + 1),
      `${FILM} 10/2077`,
      `${FILM} [11.22.63]`,
      `${FILM} 00/2025`,
      `${FILM} [32-12]`,
      `${FILM} (13/13/2025)`,
      `${FILM} [2025-13-01]`,
    ]) {
      expect(titleOf(kept), kept).toBe(kept);
    }
  });

  it('in round brackets only with its year: a title may stand there', () => {
    for (const date of ['18-12', '18/12', '18-12-25', '12-2025', '05.2019']) {
      expect(titleOf(`${FILM} (${date})`)).toBe(`${FILM} (${date})`);
      expect(titleOf(`${FILM} [${date}]`)).toBe(FILM);
    }
  });

  it('stays after a word that wants one after it', () => {
    const { leadingWords, beforeYear, beforeDate } = TITLE_RULES;
    for (const word of [...leadingWords, ...beforeYear, ...beforeDate]) {
      expect(titleOf(`Umbrella ${word} 12/2025`)).toBe(`Umbrella ${word} 12/2025`);
    }
    // A year is another matter: `The Day After 2021` is a film of 2021.
    for (const word of beforeDate) expect(titleIn(2021, `Day ${word} 2021`)).toBe(`Day ${word}`);
  });
});

describe('the marks around a name (CHORE-NAMES-20; channel-name.test.ts has the signs)', () => {
  it('go first, so a tag or a year beside them goes as if they weren’t there', () => {
    expect(cleanTitle(`✅ FR | ${FILM} ★ 4K ✅`)).toStrictEqual({
      title: FILM,
      tags: ['4K'],
      langTags: ['fr'],
    });
    expect(cleanTitle(`${FILM} 2021 ✅`, 2021)).toMatchObject({ title: FILM, year: 2021 });
    expect(cleanTitle(`★☆★ ${FILM} ★☆★`)).toStrictEqual({ title: FILM, tags: [], langTags: [] });
  });

  it('come back with the raw name when nothing else is left', () => {
    for (const raw of ['✅ 4K', '★ FR - HD', '★ (2019)', '✅']) expect(titleOf(raw)).toBe(raw);
  });

  it.each([
    ['Quill 5★ (2019)', 'Quill 5★'],
    ['Quill 5 ★ (2019)', 'Quill 5 ★'],
    ['Quill 8.2★ 4K', 'Quill 8.2★'],
    ['FR | Quill 8/10 ⭐\uFE0F', 'Quill 8/10 ⭐\uFE0F'],
    ['Quill ٥★', 'Quill ٥★'],
    ['★ 7,5 | Quill', '★ 7,5 | Quill'],
    ['EN - Quill | ⭐ 8', 'Quill | ⭐ 8'],
    // The other marks go still.
    ['🔴 Quill 5★', 'Quill 5★'],
  ])('%s: a star beside a number stays, or the number would be the title’s', (raw, title) => {
    expect(titleOf(raw)).toBe(title);
  });

  it.each([
    ['Quill 5 ✅', 'Quill 5'],
    ['★ Quill 5', 'Quill 5'],
    ['Quill 5 [HD] ★', 'Quill 5'],
    ['1917 ★', '1917'],
    ['★ 3D Quill', '3D Quill'],
    ['★ 4K Quill', 'Quill'],
    ['Quill HDR10 ★ (2019)', 'Quill'],
    ['Quill x265 ★', 'Quill'],
    ['Quill 12/2025 ★', 'Quill'],
  ])('%s: a mark that rates nothing goes', (raw, title) => {
    expect(titleOf(raw)).toBe(title);
  });

  it('leave a film whose name looks like a heading: only channels have them', () => {
    expect(titleOf(`##### ${FILM} #####`)).toBe(`##### ${FILM} #####`);
  });
});

describe('the languages and the tags', () => {
  it('gives a marker’s language to the subtitles or the dubbing, never to the sound', () => {
    expect(cleanTitle(`${FILM} [FR Subs]`).langTags).toStrictEqual(['sub']);
    expect(cleanTitle(`${FILM} [AR DUB]`).langTags).toStrictEqual(['dub-ar']);
    expect(cleanTitle(`${FILM} [FR-DUB]`)).toMatchObject({ langTags: ['fr'], tags: ['DUB'] });
  });

  it('lists each tag once, in the order of the name', () => {
    const { tags } = cleanTitle(`4K - ${FILM} [4k] (HDR) HEVC`);
    expect(tags).toStrictEqual(['4K', 'HDR', 'HEVC']);
  });

  it('writes a tag with another inside as one', () => {
    expect(cleanTitle(`4K (Full [FR] HD) ${FILM}`)).toStrictEqual({
      title: FILM,
      tags: ['4K', 'Full HD'],
      langTags: ['fr'],
    });
  });
});

describe('the rules are data', () => {
  it('is typed, and is dataVersion 6', () => {
    expectTypeOf(TITLE_RULES).toEqualTypeOf<TitleRules>();
    expectTypeOf(cleanTitle).returns.toEqualTypeOf<CleanTitle>();
    expect(TITLE_RULES.dataVersion).toBe(6);
  });

  it('takes a new word where the rules let it, and only there', () => {
    const source: TitleRules = {
      ...TITLE_RULES,
      qualityWords: [...TITLE_RULES.qualityWords, 'WEB-DL'],
    };
    expect(titleOf(`${FILM} [WEB-DL]`)).toBe(`${FILM} [WEB-DL]`);
    expect(titleOf(`${FILM} [WEB-DL]`, source)).toBe(FILM);
    expect(titleOf(`${FILM} WEB-DL`, source)).toBe(`${FILM} WEB-DL`);
    const atTheEnd = { ...source, atTheEnd: [...TITLE_RULES.atTheEnd, 'WEB-DL'] };
    expect(titleOf(`${FILM} WEB-DL x265`, atTheEnd)).toBe(FILM);
  });
});

describe('speed (loose bounds: a shared laptop and CI)', () => {
  it('cleans a category of 5,000 films', () => {
    const spent = processorTime();
    for (let at = 0; at < 5000; at += 1) {
      const { raw, given } = NAME_CASES[at % NAME_CASES.length] as NameCase;
      cleanTitle(raw, given);
    }
    expect(spent()).toBeLessThan(3000);
  });

  it('gives back a name longer than a title, and is not kept busy by a hostile one', () => {
    const long = `FR - ${'Umbrella '.repeat(40)}`;
    expect(titleOf(long)).toBe(long);
    const spent = processorTime();
    for (const piece of [
      '- ',
      ' -',
      '| ',
      '(',
      '[]',
      ':FR ',
      '4K :',
      'FR - ',
      ' - a',
      ' HD|',
      ' 2021',
      '2021|',
      '12/2025 ',
      ' [18-12]',
      '★ 4K ',
      '- ★ ',
      '| 5 ★ ',
    ]) {
      cleanTitle(piece.repeat(150).slice(0, 300), 2021);
    }
    expect(spent()).toBeLessThan(1000);
  });
});

describe('the tags among the words of a search', () => {
  const tagsIn = (typed: string): string[] => {
    const words = foldWords(typed);
    return words.filter((_, at) => areTags(words)[at]);
  };

  it('knows them in any case, wherever they stand', () => {
    expect(tagsIn('fr larkhollow vf 4k')).toEqual(['fr', 'vf', '4k']);
    expect(tagsIn('LARKHOLLOW Multi vostfr')).toEqual(['multi', 'vostfr']);
    expect(tagsIn('بحيرة مترجم')).toEqual(['مترجم']);
  });

  it('knows a tag of several words by all of them', () => {
    expect(tagsIn('larkhollow full hd')).toEqual(['full', 'hd']);
    expect(tagsIn('larkhollow full moon')).toEqual([]);
    expect(tagsIn('larkhollow h.264')).toEqual(['h', '264']);
  });

  it('leaves the words that are tags only in brackets, and the years', () => {
    expect(tagsIn('the french teapot 2019')).toEqual([]);
    expect(areTags([])).toEqual([]);
  });
});
