// So many invented names of films and series, no two alike, for the companion's benchmark of the film
// database (CMP-06; `pnpm companion:films` starts it): a line of JSON, `[["movie" | "series", name], …]`.
//
//   node packages/test-fixtures/bench/film-titles.ts 133647
import { containsArabic, createCatalogue, FULL_SPEC } from '../generate-catalogue/index.ts';

const count = Number(process.argv[2]);

/** A word of its own for each name, in the name's own letters. */
const ownWord = (name: string, at: number): string => {
  const letters = containsArabic(name) ? 'بتثجحخدذرز' : 'abcdefghij';
  return [...String(at)].map((digit) => letters[Number(digit)] ?? '').join('');
};

const names: (readonly [kind: string, name: string])[] = [];
for (let seed = 1; names.length < count; seed += 1) {
  const catalogue = createCatalogue({ ...FULL_SPEC, seed });
  for (const [kind, action] of [
    ['series', 'get_series'],
    ['movie', 'get_vod_streams'],
  ] as const) {
    for (const { name } of catalogue.respond(action, {}) as { readonly name: string }[]) {
      names.push([kind, `${name} ${ownWord(name, names.length)}`]);
    }
  }
}
process.stdout.write(`${JSON.stringify(names.slice(0, count))}\n`);
