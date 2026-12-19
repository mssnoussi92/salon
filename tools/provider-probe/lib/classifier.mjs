// G0-7: a THROWAWAY copy of the ADR-0019 rule kinds (markers, prefixes, language words,
// country names), only to count how many categories each rule keeps, per section.
// It is not the app's classifier (that is CORE work in packages/core/src/domain/language/).
// The rules describe languages and markers only, never a provider's category names.
// Names are read in memory and never output: the result is counts per rule and section.

const AR = (s) => s; // Arabic words are written literally; they are normalised like names.

/**
 * ADR-0019 §7 normalisation, simplified for Node. Invisible characters are written as
 * \u escapes: zero-width and bidi controls, the BOM and the tatweel (removed); Arabic
 * harakat and Quranic marks (removed); Latin letters with accents and their combining
 * marks (accents dropped).
 */
export function normalise(name) {
  let s = String(name || '').normalize('NFC');
  s = s.replace(/[\u200b-\u200f\u061c\u202a-\u202e\u2066-\u2069\ufeff\u0640]/g, '');
  s = s.replace(/[\u064b-\u065f\u0670\u06d6-\u06ed]/g, '');
  s = s.replace(/[آأإٱ]/g, 'ا');
  s = s.replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ی/g, 'ي').replace(/ک/g, 'ك');
  s = s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  s = s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
  s = s.replace(/[\u00c0-\u024f\u1e00-\u1eff]/g, (ch) =>
    ch.normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
  );
  s = s.toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss');
  s = s.replace(/[^\p{L}\p{N}]+/gu, ' ');
  return s.trim();
}

export function tokenize(part) {
  const tokens = normalise(part).split(' ').filter(Boolean);
  const out = [];
  for (const t of tokens) {
    out.push(t);
    // ADR-0019 §7: an Arabic token starting with "ال" and >= 4 letters also yields the bare form
    if (t.startsWith('ال') && t.length >= 4 && /^[ء-ي]+$/.test(t)) out.push(t.slice(2));
  }
  return out;
}

// 1. Markers (token sequences after normalisation). A marker consumes its words.
const MARKERS = [
  { id: 'marker:sub:mutarjam', tag: 'sub', seq: [AR('مترجم')] },
  { id: 'marker:sub:mutarjama', tag: 'sub', seq: [AR('مترجمه')] },
  { id: 'marker:sub:subtitled', tag: 'sub', seq: ['subtitled'] },
  { id: 'marker:sub:english-sub', tag: 'sub', seq: ['english', 'sub'] },
  { id: 'marker:sub:eng-sub', tag: 'sub', seq: ['eng', 'sub'] },
  { id: 'marker:sub:multi-sub', tag: 'sub', seq: ['multi', 'sub'] },
  { id: 'marker:sub:multisub', tag: 'sub', seq: ['multisub'] },
  { id: 'marker:sub:vostfr', tag: 'sub', seq: ['vostfr'] },
  { id: 'marker:dub-ar:mudablaj', tag: 'dub-ar', seq: [AR('مدبلج')] },
  { id: 'marker:dub-ar:mudablaja', tag: 'dub-ar', seq: [AR('مدبلجه')] },
  { id: 'marker:dub-ar:modblj', tag: 'dub-ar', seq: ['modblj'] },
  { id: 'marker:dub-ar:ar-dub', tag: 'dub-ar', seq: ['ar', 'dub'] },
];

// 2. Prefixes: the 2-3 letters before the first |, : or -.
const PREFIX_RE = /^\s*([A-Za-z]{2,3})\s*[|:\-]/;
const PREFIX_TAG = { FR: 'fr', AR: 'ar', EN: 'en' };
const OTHER_CODES = new Set([
  'DE',
  'IT',
  'ES',
  'PT',
  'TR',
  'NL',
  'PL',
  'RU',
  'GR',
  'AL',
  'IN',
  'KR',
  'JP',
  'CN',
  'IR',
  'KU',
  'UR',
  'HI',
  'SE',
  'NO',
  'DK',
  'FI',
  'RO',
  'BG',
  'HU',
  'CZ',
  'SR',
  'HR',
  'AF',
  'PK',
  'BR',
  'LAT',
  'GER',
  'ITA',
  'ESP',
  'TUR',
  'POR',
  'RUS',
  'IND',
  'KOR',
]);

// 3. Language words, either script.
const WORDS = {
  fr: ['french', 'francais', 'française', 'vf', AR('فرنسي'), AR('فرنسيه')],
  ar: ['arabic', 'arab', 'arabe', AR('عربي'), AR('عربيه')],
  en: ['english', 'anglais', AR('انجليزي'), AR('انجليزيه'), AR('انكليزي')],
  other: [
    'german',
    'deutsch',
    'allemand',
    'turkish',
    'turc',
    'turk',
    AR('تركي'),
    AR('تركيه'),
    'spanish',
    'espanol',
    'italian',
    'italiano',
    'portuguese',
    'hindi',
    'indian',
    AR('هندي'),
    AR('هنديه'),
    'korean',
    AR('كوري'),
    AR('كوريه'),
    'japanese',
    'chinese',
    'persian',
    'farsi',
    'kurdish',
    'russian',
    'dutch',
    'polish',
    'greek',
    'albanian',
    'urdu',
  ],
};

// 4. Country names, live sections only, used only when no prefix or language word matched.
const COUNTRIES = {
  fr: ['france', 'belgique', AR('فرنسا')],
  ar: [
    'tunisia',
    'tunisie',
    AR('تونس'),
    'algeria',
    'algerie',
    AR('جزاير'),
    AR('جزائر'),
    'morocco',
    'maroc',
    AR('مغرب'),
    'egypt',
    'egypte',
    AR('مصر'),
    'saudi',
    'ksa',
    AR('سعوديه'),
    'emirates',
    'uae',
    AR('امارات'),
    'qatar',
    AR('قطر'),
    'kuwait',
    AR('كويت'),
    'lebanon',
    'liban',
    AR('لبنان'),
    'syria',
    AR('سوريا'),
    'iraq',
    AR('عراق'),
    'jordan',
    AR('اردن'),
    'palestine',
    AR('فلسطين'),
    'libya',
    AR('ليبيا'),
    'oman',
    'bahrain',
    'yemen',
    'sudan',
  ],
  en: ['uk', 'usa', 'england', 'britain', 'ireland', 'australia'],
  other: [
    'germany',
    'deutschland',
    'turkey',
    'turkiye',
    'italy',
    'italia',
    'spain',
    'espana',
    'portugal',
    'netherlands',
    'india',
    'pakistan',
    'korea',
    'iran',
    'kurdistan',
    'albania',
    'greece',
    'poland',
    'russia',
    'romania',
    'sweden',
  ],
};

function normList(obj) {
  const m = new Map();
  for (const [tag, words] of Object.entries(obj)) for (const w of words) m.set(normalise(w), tag);
  return m;
}
const WORD_TAG = normList(WORDS);
const COUNTRY_TAG = normList(COUNTRIES);
const MARKER_SEQS = MARKERS.map((m) => ({ ...m, seq: m.seq.map(normalise) }));

function findSeq(tokens, seq, used) {
  for (let i = 0; i + seq.length <= tokens.length; i++) {
    let ok = true;
    for (let j = 0; j < seq.length; j++) {
      if (used[i + j] || tokens[i + j] !== seq[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

/** Returns { tags: string[], rules: string[] } for one category name. */
export function classifyCategory(name, section) {
  const tags = new Set();
  const rules = new Set();
  const raw = String(name || '');
  const parts = raw.split('|');
  let prefixHit = false;
  let wordHit = false;
  const leftovers = [];

  parts.forEach((part, pi) => {
    const tokens = tokenize(part);
    const used = tokens.map(() => false);
    for (const m of MARKER_SEQS) {
      for (;;) {
        const at = findSeq(tokens, m.seq, used);
        if (at < 0) break;
        for (let j = 0; j < m.seq.length; j++) used[at + j] = true;
        tags.add(m.tag);
        rules.add(m.id);
      }
    }
    if (pi === 0) {
      const pm = PREFIX_RE.exec(raw);
      const code = pm ? pm[1].toUpperCase() : null;
      if (code && tokens.length && tokens[0] === code.toLowerCase() && !used[0]) {
        const tag = PREFIX_TAG[code] || (OTHER_CODES.has(code) ? 'other' : null);
        if (tag) {
          used[0] = true;
          tags.add(tag);
          rules.add(`prefix:${tag === 'other' ? 'other' : code}`);
          prefixHit = true;
        }
      }
    }
    tokens.forEach((t, i) => {
      if (used[i]) return;
      const tag = WORD_TAG.get(t);
      if (tag) {
        used[i] = true;
        tags.add(tag);
        rules.add(`word:${tag}`);
        wordHit = true;
      }
    });
    leftovers.push(tokens.filter((_, i) => !used[i]));
  });

  if (section === 'live' && !prefixHit && !wordHit) {
    for (const tokens of leftovers) {
      for (const t of tokens) {
        const tag = COUNTRY_TAG.get(t);
        if (tag) {
          tags.add(tag);
          rules.add(`country:${tag}`);
        }
      }
    }
  }
  return { tags: [...tags].sort(), rules: [...rules].sort() };
}

const SHOWN_TAGS = ['fr', 'ar', 'dub-ar', 'en', 'sub'];

/** Counts for one section: never a name. */
export function classifySection(names, section) {
  const out = {
    categories: names.length,
    byTag: { fr: 0, ar: 0, en: 0, sub: 0, 'dub-ar': 0, other: 0 },
    notSure: 0,
    onlyOther: 0,
    shownWithAllFourOn: 0,
    byRuleKind: { marker: 0, prefix: 0, word: 0, country: 0 },
    byRule: {},
  };
  for (const n of names) {
    const { tags, rules } = classifyCategory(n, section);
    for (const t of tags) out.byTag[t]++;
    if (!tags.length) out.notSure++;
    if (tags.length && tags.every((t) => t === 'other')) out.onlyOther++;
    if (!tags.length || tags.some((t) => SHOWN_TAGS.includes(t))) out.shownWithAllFourOn++;
    const kinds = new Set(rules.map((r) => r.split(':')[0]));
    for (const k of kinds) out.byRuleKind[k]++;
    for (const r of rules) out.byRule[r] = (out.byRule[r] || 0) + 1;
  }
  return out;
}
