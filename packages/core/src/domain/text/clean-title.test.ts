// Clean titles (US-29b; PRD US-29 AC1, AC3, AC4) over the invented test set of clean-title.names.ts,
// and the rules one by one. Every title here is invented (ADR-0001).
import { describe, expect, expectTypeOf, it } from 'vitest';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { MATCH_RULES } from '../matching/rules.ts';
import { cleanTitle, type CleanTitle } from './clean-title.ts';
import { NAME_CASES, NAME_GROUPS, type NameCase } from './clean-title.names.ts';
import { foldWords } from './normalise.ts';
import { TITLE_RULES, type TitleRules } from './title-rules.ts';

/** What a reader wants, title and year (AC4): the measure of the test set. */
const isClean = ({ raw, want, year }: NameCase): boolean => {
  const got = cleanTitle(raw);
  return got.title === want && got.year === year;
};
const titleOf = (raw: string, rules?: TitleRules): string => cleanTitle(raw, rules).title;
const FILM = 'Umbrella Court';

describe('the test set (US-29 AC4)', () => {
  it('holds at least 200 names, each once', () => {
    expect(NAME_CASES.length).toBeGreaterThanOrEqual(200);
    expect(new Set(NAME_CASES.map(({ raw }) => raw)).size).toBe(NAME_CASES.length);
  });

  it.each(NAME_CASES.map((name) => [name.raw, name] as const))('%j', (raw, name) => {
    const { kept } = name;
    const got = cleanTitle(raw);
    expect(got.title).toBe(kept?.title ?? name.want);
    expect(got.year).toBe(kept === undefined ? name.year : kept.year);
    if (kept !== undefined) return;
    expect(got.tags).toStrictEqual(name.tags);
    expect(got.langTags).toStrictEqual(name.lang);
  });

  it('is clean in 95 % of the names or more: the table of docs/briefs/US-29b.md §7', () => {
    const table = Object.fromEntries(
      Object.entries(NAME_GROUPS).map(([group, names]: [string, readonly NameCase[]]) => [
        group,
        `${names.filter(isClean).length} of ${names.length}`,
      ]),
    );
    expect(table).toStrictEqual({
      French: '50 of 53',
      English: '50 of 55',
      Arabic: '52 of 53',
      'Turkish and others': '20 of 21',
      'Must stay': '38 of 38',
      'Title is a code': '11 of 13',
      'Country kept': '5 of 5',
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

  it.each(NAME_CASES.map(({ raw }) => [raw] as const))('%j loses only tags and its year', (raw) => {
    const { title, year } = cleanTitle(raw);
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
      expect(isTag || word === String(year), `${word} went from ${raw}`).toBe(true);
    }
  });

  it('cleans a clean title no further, but for a second year in brackets or a second code', () => {
    for (const { raw } of NAME_CASES) {
      const { title } = cleanTitle(raw);
      if (/\(\d{4}\)|^(US|IT) /.test(title)) continue;
      expect(titleOf(title), raw).toBe(title);
    }
  });

  it('gives an empty title only for an empty name', () => {
    for (const { raw } of NAME_CASES) expect(titleOf(raw) === '', raw).toBe(raw === '');
  });

  it('shows no private-use mark, in a title or in a tag', () => {
    // Every two of these, joined each way.
    const pieces = ['FR', 'US', 'It', '4K', '(Full [FR] HD)', '(UK [4K] HD)', '|FR|', '(US 2019)'];
    pieces.push('[MULTI [4K] SUB]', FILM, 'مترجم عربي', '\uE000', '\uE001');
    const raws = NAME_CASES.map(({ raw }) => raw);
    for (const joint of [' ', ' | ', '|', ' - ', ': ', '']) {
      for (const a of pieces) {
        for (const b of pieces) raws.push(a + joint + b, `${a}${joint}${FILM} ${b}`);
      }
    }
    for (const raw of raws) {
      const { title, tags } = cleanTitle(raw);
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
    for (const raw of ['EN | IT', 'EN | IT (2031)', 'IT - FR (2031)', 'FR | US HD', '4K (US)']) {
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
  it('is typed, and is dataVersion 2', () => {
    expectTypeOf(TITLE_RULES).toEqualTypeOf<TitleRules>();
    expectTypeOf(cleanTitle).returns.toEqualTypeOf<CleanTitle>();
    expect(TITLE_RULES.dataVersion).toBe(2);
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
    const start = Date.now();
    for (let at = 0; at < 5000; at += 1) {
      cleanTitle((NAME_CASES[at % NAME_CASES.length] as NameCase).raw);
    }
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it('gives back a name longer than a title, and is not kept busy by a hostile one', () => {
    const long = `FR - ${'Umbrella '.repeat(40)}`;
    expect(titleOf(long)).toBe(long);
    const start = Date.now();
    for (const piece of ['- ', ' -', '| ', '(', '[]', ':FR ', '4K :', 'FR - ', ' - a', ' HD|']) {
      cleanTitle(piece.repeat(150).slice(0, 300));
    }
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
