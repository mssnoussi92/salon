// The count over real names (US-72 PR 1; ADR-0024 §8): what the rules read, in numbers and in our own
// phrases, never a word of a name. The orchestrator runs it on the owner's computer with
// `node tools/measure-categories.ts`; nothing of the app does. What no rule knew is asked for apart
// (`unreadIn`), so that a report can't hold it by mistake. Pure.
import { CATALOGUE_KINDS, type CatalogueKind } from '../catalogue.ts';
import { isInArabicLetters } from '../language/arabic-letters.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { FILM_YEARS } from './order.ts';
import { readName, type NameReading } from './read.ts';
import {
  NO_VOICE,
  placeOf,
  SIGNAL_RULES,
  voicesOfItems,
  withVoice,
  type Voices,
} from './signals.ts';
import { THEME_RULES } from './themes.ts';
import type {
  CategoryReading,
  KindCount,
  MeasuredList,
  ReadingReport,
  SalonCategoryId,
  SalonGroup,
  SignalCount,
  UnreadLists,
} from './types.ts';

interface ReadList extends NameReading {
  readonly list: MeasuredList;
}

/** An account whose server isn't said stands for one. */
const serverOf = ({ server, account }: MeasuredList): string | undefined => server ?? account;

/** Each list read, once: one that two accounts of a server have is the same list. */
function readAll(lists: readonly MeasuredList[]): readonly ReadList[] {
  const byKey = new Map<string, ReadList>();
  for (const list of lists) {
    const { kind, name, id, items } = list;
    const key = JSON.stringify([kind, serverOf(list), id, name]);
    const known = byKey.get(key);
    if (known === undefined) byKey.set(key, { list, ...readName(name, kind) });
    else if (known.list.items === undefined && items !== undefined) {
      byKey.set(key, { ...known, list: { ...known.list, items } });
    }
  }
  return [...byKey.values()];
}

const isAdult = ({ reading }: ReadList): boolean => reading.themes.includes('adult');
const saysLanguage = ({ reading }: ReadList): boolean => !reading.groups.includes('unsaid');
const saysNothing = (read: ReadList): boolean =>
  !saysLanguage(read) &&
  !read.saysTheme &&
  read.reading.years.length === 0 &&
  read.reading.countries.length === 0;

/** The entries that a list is in. A year is one for this year and the two before it (OD-29). */
function entriesOf(kind: CatalogueKind, reading: CategoryReading, thisYear: number) {
  const ids = reading.groups.flatMap((group) =>
    reading.themes.map((theme): SalonCategoryId => `${kind}/${group}/${theme}`),
  );
  const years = kind === 'movie' ? reading.years : [];
  for (const year of years) {
    if (year <= thisYear && year > thisYear - FILM_YEARS) ids.push(`${kind}/all/${year}`);
  }
  return ids;
}

function countSignal(
  reads: readonly ReadList[],
  /** Null: the signal reads something of it, and places it nowhere. Undefined: there is nothing to read. */
  placeFor: (read: ReadList) => SalonGroup | null | undefined,
): SignalCount {
  const count = { given: 0, tried: 0, right: 0, wouldPlace: 0 };
  for (const read of reads) {
    const place = placeFor(read);
    if (place === undefined) continue;
    count.given += 1;
    if (place === null) continue;
    if (!saysLanguage(read)) count.wouldPlace += 1;
    else {
      count.tried += 1;
      if (read.reading.groups.includes(place)) count.right += 1;
    }
  }
  return count;
}

/** What the lists of each account say of their languages, the adult ones apart. */
function voicesByAccount(
  reads: readonly ReadList[],
  kind: CatalogueKind,
  all: readonly MeasuredList[],
) {
  const groups = new Map(reads.map(({ list, reading }) => [list.name, reading.groups]));
  const voices = new Map<string, Voices>();
  for (const { account, name, kind: itsKind } of all) {
    const said = groups.get(name);
    if (account === undefined || itsKind !== kind || said === undefined) continue;
    voices.set(account, withVoice(voices.get(account) ?? NO_VOICE, said));
  }
  return voices;
}

function countKind(
  kind: CatalogueKind,
  all: readonly ReadList[],
  lists: readonly MeasuredList[],
): KindCount {
  const ofKind = all.filter(({ list }) => list.kind === kind);
  const reads = ofKind.filter((read) => !isAdult(read));
  const count = (is: (read: ReadList) => boolean): number => reads.filter(is).length;
  const accounts = voicesByAccount(reads, kind, lists);
  return {
    lists: ofKind.length,
    adult: ofKind.length - reads.length,
    both: count((read) => saysLanguage(read) && read.saysTheme),
    language: count((read) => saysLanguage(read) && !read.saysTheme),
    theme: count((read) => !saysLanguage(read) && read.saysTheme),
    neither: count((read) => !saysLanguage(read) && !read.saysTheme),
    year: count(({ reading }) => reading.years.length > 0),
    country: count(({ reading }) => reading.countries.length > 0),
    nothing: count(saysNothing),
    signals: {
      letters: countSignal(reads, ({ list: { name } }) =>
        isInArabicLetters(name) ? 'ar' : undefined,
      ),
      items: countSignal(reads, ({ list: { items } }) =>
        items === undefined
          ? undefined
          : (placeOf(voicesOfItems(items), SIGNAL_RULES.items) ?? null),
      ),
      account: countSignal(reads, ({ list: { account }, reading }) => {
        const voices = account === undefined ? undefined : accounts.get(account);
        return voices === undefined
          ? undefined
          : (placeOf(withVoice(voices, reading.groups, -1), SIGNAL_RULES.account) ?? null);
      }),
    },
  };
}

/** Counts what the rules read in these names. `thisYear` says which years have an entry. */
export function measureReading(lists: readonly MeasuredList[], thisYear: number): ReadingReport {
  const all = readAll(lists);
  const entries = new Map<SalonCategoryId, { lists: number; readonly servers: Set<string> }>();
  const phrases: Record<string, number> = {};
  for (const read of all.filter((one) => !isAdult(one))) {
    const server = serverOf(read.list);
    for (const id of entriesOf(read.list.kind, read.reading, thisYear)) {
      const entry = entries.get(id) ?? { lists: 0, servers: new Set() };
      entry.lists += 1;
      if (server !== undefined) entry.servers.add(server);
      entries.set(id, entry);
    }
    for (const phrase of read.reading.matched) phrases[phrase] = (phrases[phrase] ?? 0) + 1;
  }
  const count = (kind: CatalogueKind): KindCount => countKind(kind, all, lists);
  return {
    rules: { languages: CONTENT_LANGUAGE_RULES.dataVersion, themes: THEME_RULES.dataVersion },
    kinds: { live: count('live'), movie: count('movie'), series: count('series') },
    entries: [...entries]
      .map(([id, entry]) => ({ id, lists: entry.lists, servers: entry.servers.size }))
      .sort((a, b) => b.lists - a.lists || (a.id < b.id ? -1 : 1)),
    phrases,
  };
}

/** What no rule knew, for the one person who may read these names. */
export function unreadIn(lists: readonly MeasuredList[]): UnreadLists {
  const all = readAll(lists);
  const words = new Map<string, number>();
  for (const { reading } of all) {
    for (const word of reading.unread) words.set(word, (words.get(word) ?? 0) + 1);
  }
  return {
    lists: CATALOGUE_KINDS.flatMap((kind) =>
      all
        .filter((read) => read.list.kind === kind && !isAdult(read) && saysNothing(read))
        .map(({ list: { name } }) => ({ kind, name })),
    ),
    words: [...words]
      .map(([word, count]) => ({ word, lists: count }))
      .sort((a, b) => b.lists - a.lists || (a.word < b.word ? -1 : 1)),
  };
}
