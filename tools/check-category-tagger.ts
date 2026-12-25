// tools/check-category-tagger: runs the part of the data worker that reads the categories' names, as the
// build wrote it (CORE-18c; US-72). The worker loads it with `importScripts`, and it leaves the tagger on
// the global scope (apps/web/src/category-tagger.ts). The unit tests import it as a module, so nothing
// else sees a build that wraps, renames or forgets it; every category would then stay "not sure", and
// without a theme.
//
//   node tools/check-category-tagger.ts [dir]      dir defaults to dist/web
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { DEFAULT_DIR } from './precompress.ts';

const PART = /^category-tagger-[^/]*\.js$/;
const WORKER = /^data-worker-[^/]*\.js$/;

/** What the check uses of `CategoryTagger` (@salon/core/domain). */
interface Tagger {
  load(): Promise<(categories: readonly Tagged[]) => readonly Tagged[]>;
}
interface Tagged {
  readonly kind: string;
  readonly name: string;
  readonly langTags: readonly string[];
  readonly about?: { readonly themes: readonly string[] };
}
/** Only version 2 of the languages' rules reads it. */
const SAMPLE: Tagged = { kind: 'movie', name: 'FR • Comedies', langTags: [] };

export async function checkCategoryTagger(dir: string): Promise<string[]> {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' });
  const parts = files.filter((file) => PART.test(basename(file)));
  const [part] = parts;
  if (part === undefined || parts.length > 1) {
    return [`${String(parts.length)} files are named category-tagger-*.js, not one`];
  }
  const code = (file: string): string => readFileSync(join(dir, file), 'utf8');
  const problems: string[] = [];
  const workers = files.filter((file) => WORKER.test(basename(file)));
  if (!workers.some((file) => code(file).includes(basename(part)))) {
    problems.push(`${part}: the data worker doesn't name it`);
  }
  const scope: { self?: unknown; salonCategoryTagger?: Tagger } = {};
  scope.self = scope;
  try {
    runInNewContext(code(part), scope);
    const tag = await scope.salonCategoryTagger?.load();
    if (tag === undefined) problems.push(`${part}: it leaves no tagger on the global scope`);
    else {
      const [read] = tag([SAMPLE]);
      if (read?.langTags.join() !== 'fr') {
        problems.push(`${part}: it doesn't tag "${SAMPLE.name}"`);
      }
      if (read?.about?.themes.join() !== 'comedy') {
        problems.push(`${part}: it doesn't say what "${SAMPLE.name}" is about`);
      }
    }
  } catch (caught) {
    problems.push(`${part}: ${caught instanceof Error ? caught.message : String(caught)}`);
  }
  return problems;
}

export async function main(args: readonly string[]): Promise<number> {
  if (args.length > 1) {
    process.stderr.write('usage: node tools/check-category-tagger.ts [dir]\n');
    return 2;
  }
  const problems = await checkCategoryTagger(args[0] ?? DEFAULT_DIR);
  if (problems.length === 0) {
    process.stdout.write('category tagger: the built part tags a category and reads its theme\n');
    return 0;
  }
  process.stderr.write(`category tagger: ${problems.join('\n  ')}\n`);
  return 1;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
