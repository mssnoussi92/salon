// CLI of the synthetic catalogue generator (QA-04). Runs with Node's type stripping:
//   node packages/test-fixtures/generate-catalogue/cli.ts --out /tmp/catalogue
// The output is never committed: it goes outside the repository or into its gitignored out/.

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createCatalogue, type SyntheticCatalogue } from './catalogue.ts';
import {
  FULL_SPEC,
  HUGE_CATEGORY,
  HUGE_CATEGORY_ID,
  SAMPLE_SPEC,
  type CatalogueSpec,
} from './spec.ts';
import {
  GENERATOR_NAME,
  GENERATOR_VERSION,
  buildBundle,
  sampleDetailIds,
  toXtreamJson,
  type JsonEscape,
} from './serialise.ts';

const HERE = import.meta.dirname;
const REPO_ROOT = resolve(HERE, '../../..');
export const SAMPLE_PATH = join(HERE, 'sample', 'catalogue.sample.json');

const USAGE = `Synthetic Xtream catalogue (QA-04)

Usage: node packages/test-fixtures/generate-catalogue/cli.ts [options]

  --out <dir>            Output folder. Default: <repo>/out/synthetic-catalogue (gitignored).
                         Must be outside the repository or inside its out/ folder.
  --seed <n>             Seed (default 1). Same seed, same bytes.
  --size full|sample     full: 71,234 films, 8,573 series, 6,000 channels (default); sample: tiny.
  --huge                 Add the huge film category (category_id ${HUGE_CATEGORY_ID}), at least 40 MiB of JSON.
  --huge-min-bytes <n>   Minimum size of the huge category in bytes (implies --huge).
  --details first|all|none
                         get_vod_info / get_series_info files: the first film and series of each
                         category (default), every one (80,000 files at full size), or none.
  --escape none|php      none: plain UTF-8 JSON (default); php: \\/ and \\uXXXX like json_encode.
  --write-sample         Rewrite the committed sample (generate-catalogue/sample/) and exit.
  --help

Layout: manifest.json, get_{live,vod,series}_categories.json, get_live_streams.json (all),
get_live_streams/<category_id>.json, the same for get_vod_streams and get_series,
get_vod_info/<vod_id>.json, get_series_info/<series_id>.json.
`;

export interface CliOptions {
  out: string;
  spec: CatalogueSpec;
  details: 'first' | 'all' | 'none';
  escape: JsonEscape;
}

class CliError extends Error {}

function parseInteger(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new CliError(`--${name} must be a whole number ≥ 0`);
  return n;
}

/** Refuses a folder inside the repository unless it is inside the gitignored out/ folder. */
export function checkOutDir(out: string, repoRoot: string = REPO_ROOT): void {
  const fromRepo = relative(repoRoot, out);
  const insideRepo = fromRepo === '' || (!fromRepo.startsWith('..') && !isAbsolute(fromRepo));
  const fromOut = relative(join(repoRoot, 'out'), out);
  const insideOut = fromOut !== '' && !fromOut.startsWith('..') && !isAbsolute(fromOut);
  if (insideRepo && !insideOut) {
    throw new CliError(`refusing to write into the repository outside out/: ${out}`);
  }
}

async function prepareOutDir(out: string): Promise<void> {
  if (existsSync(out)) {
    const entries = await readdir(out);
    if (entries.length > 0) {
      const manifest = join(out, 'manifest.json');
      const ours =
        existsSync(manifest) && (await readFile(manifest, 'utf8')).includes(`"${GENERATOR_NAME}"`);
      if (!ours)
        throw new CliError(
          `${out} is not empty and holds no earlier catalogue; choose another folder`,
        );
      await rm(out, { recursive: true, force: true });
    }
  }
  await mkdir(out, { recursive: true });
}

export function parseCli(argv: readonly string[]): CliOptions | 'help' | 'write-sample' {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      out: { type: 'string' },
      seed: { type: 'string' },
      size: { type: 'string' },
      huge: { type: 'boolean' },
      'huge-min-bytes': { type: 'string' },
      details: { type: 'string' },
      escape: { type: 'string' },
      'write-sample': { type: 'boolean' },
      help: { type: 'boolean' },
    },
    strict: true,
  });
  if (values.help === true) return 'help';
  if (values['write-sample'] === true) return 'write-sample';
  const size = values.size ?? 'full';
  if (size !== 'full' && size !== 'sample') throw new CliError('--size must be full or sample');
  const details = values.details ?? 'first';
  if (details !== 'first' && details !== 'all' && details !== 'none')
    throw new CliError('--details must be first, all or none');
  const escape = values.escape ?? 'none';
  if (escape !== 'none' && escape !== 'php') throw new CliError('--escape must be none or php');
  const base = size === 'full' ? FULL_SPEC : SAMPLE_SPEC;
  const hugeMinBytes = values['huge-min-bytes'];
  const huge =
    hugeMinBytes !== undefined
      ? { minBytes: parseInteger('huge-min-bytes', hugeMinBytes, HUGE_CATEGORY.minBytes) }
      : values.huge === true
        ? HUGE_CATEGORY
        : null;
  const out = resolve(values.out ?? join(REPO_ROOT, 'out', 'synthetic-catalogue'));
  checkOutDir(out);
  return {
    out,
    details,
    escape,
    spec: { ...base, seed: parseInteger('seed', values.seed, base.seed), huge },
  };
}

/** Writes the catalogue tree; returns the manifest it wrote. */
export async function writeCatalogue(options: CliOptions): Promise<Record<string, unknown>> {
  const { out, escape } = options;
  const catalogue: SyntheticCatalogue = createCatalogue(options.spec);
  await prepareOutDir(out);
  // One sha256 per file; the manifest's digest covers them all, in path order.
  const fileHashes = new Map<string, string>();
  const bytes: Record<string, number> = {};
  const count = (group: string, body: string): void => {
    bytes[group] = (bytes[group] ?? 0) + Buffer.byteLength(body);
  };
  const write = async (path: string, body: string, group: string): Promise<void> => {
    const full = join(out, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, body);
    fileHashes.set(path, createHash('sha256').update(body).digest('hex'));
    count(group, body);
  };

  await write(
    'get_live_categories.json',
    toXtreamJson(catalogue.liveCategories(), escape),
    'get_live_categories',
  );
  await write(
    'get_vod_categories.json',
    toXtreamJson(catalogue.vodCategories(), escape),
    'get_vod_categories',
  );
  await write(
    'get_series_categories.json',
    toXtreamJson(catalogue.seriesCategories(), escape),
    'get_series_categories',
  );

  // Per category, and the unfiltered list (what the companion's listAllItems reads, ADR-0011):
  // the categories in panel order with `num` counted over the whole list. The unfiltered list
  // is streamed to its file, so the full catalogue never sits in memory as one string.
  const lists = [
    ['get_live_streams', catalogue.liveCategories(), catalogue.liveStreams],
    ['get_vod_streams', catalogue.vodCategories(), catalogue.vodStreams],
    ['get_series', catalogue.seriesCategories(), catalogue.series],
  ] as const;
  for (const [action, categories, listFor] of lists) {
    const allPath = `${action}.json`;
    const allFile = await open(join(out, allPath), 'w');
    const allHash = createHash('sha256');
    const append = async (chunk: string): Promise<void> => {
      await allFile.write(chunk);
      allHash.update(chunk);
      count(`${action} (all)`, chunk);
    };
    try {
      let num = 0;
      await append('[');
      for (const category of categories) {
        const items: readonly { num: number }[] = listFor(category.category_id);
        await write(
          `${action}/${category.category_id}.json`,
          toXtreamJson(items, escape),
          `${action} (per category)`,
        );
        if (items.length === 0) continue;
        const chunk = items
          .map((item) => toXtreamJson({ ...item, num: (num += 1) }, escape))
          .join(',');
        await append(num > items.length ? `,${chunk}` : chunk);
      }
      await append(']');
    } finally {
      await allFile.close();
    }
    fileHashes.set(allPath, allHash.digest('hex'));
  }

  if (options.details !== 'none') {
    const ids =
      options.details === 'first'
        ? sampleDetailIds(catalogue)
        : {
            vod: catalogue.vodStreams().map((item) => item.stream_id),
            series: catalogue.series().map((item) => item.series_id),
          };
    for (const id of ids.vod)
      await write(
        `get_vod_info/${id}.json`,
        toXtreamJson(catalogue.vodInfo(id), escape),
        'get_vod_info',
      );
    for (const id of ids.series)
      await write(
        `get_series_info/${id}.json`,
        toXtreamJson(catalogue.seriesInfo(id), escape),
        'get_series_info',
      );
  }

  const digest = createHash('sha256');
  for (const path of [...fileHashes.keys()].sort())
    digest.update(`${path} ${fileHashes.get(path) ?? ''}\n`);
  const manifest: Record<string, unknown> = {
    generator: { name: GENERATOR_NAME, version: GENERATOR_VERSION },
    spec: options.spec,
    escape,
    details: options.details,
    summary: catalogue.summary(),
    files: fileHashes.size,
    bytes,
    sha256: digest.digest('hex'),
  };
  await writeFile(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

export async function writeSample(path: string = SAMPLE_PATH): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(buildBundle(createCatalogue(SAMPLE_SPEC)), null, 2)}\n`);
}

async function main(argv: readonly string[]): Promise<void> {
  const parsed = parseCli(argv);
  if (parsed === 'help') {
    process.stdout.write(USAGE);
    return;
  }
  if (parsed === 'write-sample') {
    await writeSample();
    process.stdout.write(`wrote ${relative(REPO_ROOT, SAMPLE_PATH)}\n`);
    return;
  }
  const started = performance.now();
  const manifest = await writeCatalogue(parsed);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  const total = Object.values(manifest['bytes'] as Record<string, number>).reduce(
    (a, b) => a + b,
    0,
  );
  process.stdout.write(
    `wrote ${String(manifest['files'])} files, ${(total / 1024 / 1024).toFixed(1)} MiB, to ${parsed.out} in ${seconds} s\n` +
      `sha256 ${String(manifest['sha256'])}\n`,
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === import.meta.filename) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${error instanceof CliError ? error.message : String(error)}\n`);
    if (error instanceof CliError) process.stderr.write('Run with --help for the options.\n');
    process.exitCode = 1;
  });
}
