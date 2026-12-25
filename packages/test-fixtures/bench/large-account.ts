// A second panel for the companion's memory benchmark (CMP-03a; `pnpm companion:memory
// --large-account` starts it): lists of the lengths and the sizes of the largest
// account measured (docs/09 §2.7, account-5). It says where it listens as the mock provider does.
//
// Every name is invented (QA-04's generator). The generator knows about 1,000 words, where a real
// catalogue has tens of thousands, and the matcher keeps each different one: so the words of each
// title end in one of 100 ways, as in the search's own benchmark (US-38). Its films say their genres,
// as some panels do (US-64): the generator gives the series some, and the films none.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { containsArabic, createCatalogue, FULL_SPEC } from '../generate-catalogue/index.ts';

const { live, vod, series } = FULL_SPEC;
const catalogue = createCatalogue({
  ...FULL_SPEC,
  live: { ...live, channels: 13_931, categories: 253 },
  vod: { ...vod, films: 57_910, categories: 148 },
  series: { ...series, series: 9_421, categories: 57 },
});
/** As measured, in bytes. */
const SIZES: Readonly<Record<string, number>> = {
  get_live_streams: 4_613_416,
  get_vod_streams: 21_819_708,
  get_series: 13_836_137,
};

const LATIN = [...'abcdefghij'];
const ARABIC = [...'بتثجحخدذرز'];
const endedIn = (text: string, at: number): string =>
  text.replace(/\p{L}{3,}/gu, (word) => {
    const letters = containsArabic(word) ? ARABIC : LATIN;
    return `${word}${letters[at % 10] ?? ''}${letters[Math.floor(at / 10) % 10] ?? ''}`;
  });

const GENRES = (catalogue.respond('get_series', {}) as { readonly genre: string }[]).map(
  ({ genre }) => genre,
);

/** Its genre, in the place of two fields that Salon doesn't read: the list keeps its size. */
const filmAt = (at: number) => ({
  ...{ direct_source: undefined, stream_type: undefined },
  genre: GENRES[at % GENRES.length],
});

const sizeOf = (list: readonly object[]): number => Buffer.byteLength(JSON.stringify(list));

function answerTo(action: string): string {
  const list = catalogue.respond(action, {}) as { name: string; title?: string }[];
  const size = SIZES[action];
  if (size === undefined) return JSON.stringify(list);
  const named = list.map((entry, at) => ({
    ...entry,
    name: endedIn(entry.name, at),
    ...(entry.title === undefined ? {} : { title: endedIn(entry.title, at) }),
    ...(action === 'get_vod_streams' ? filmAt(at) : {}),
    custom_sid: '',
  }));
  // The rest is what a panel writes and Salon doesn't read.
  const custom_sid = 'x'.repeat(Math.max(0, Math.round((size - sizeOf(named)) / named.length)));
  return JSON.stringify(named.map((entry) => ({ ...entry, custom_sid })));
}

const answers = new Map<string, string>();
const server = createServer((request, response) => {
  const action =
    new URL(request.url ?? '', 'http://panel.example').searchParams.get('action') ?? '';
  const answer = answers.get(action) ?? answerTo(action);
  answers.set(action, answer);
  response.end(answer);
});
for (const action of Object.keys(SIZES)) answers.set(action, answerTo(action));
server.listen(0, '127.0.0.1', () => {
  const { port } = server.address() as AddressInfo;
  process.stdout.write(`mock provider: http://127.0.0.1:${String(port)} (account USER / PASS;\n`);
});
