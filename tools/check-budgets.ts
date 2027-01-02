// tools/check-budgets: the size budgets of PRD §5.1, measured as the browser downloads them: the
// .gz sibling when there is one, the file otherwise (docs/04 §1.5 B6, §7.6 G9; PRD US-57 AC2,
// PERF-12; FND-08). It reads the Vite manifest of dist/web:
//   - first download: the entry chunks, their static imports and the data worker     ≤ 150 KB
//   - each lazy chunk (a dynamic import) with the static imports it adds               ≤ 60 KB
//   - the rules that read a category's name, a file of the data worker's (CORE-18c,
//     US-72)                                                                           ≤ 18 KB
//   - entry CSS: the stylesheets index.html links (the first download's CSS)           ≤ 15 KB
//   - CSS, all files: the entry's and every lazy chunk's                      ≤ 64 KB
//   - the app's own images, all files                                                  ≤ 50 KB
//   - the Latin font, preloaded (UI-13a)                                               ≤ 28 KB
//   - the Arabic font, loaded with the first Arabic letter (UI-13a)                    ≤ 20 KB
//   - first load: index.html, the first-download JS, the entry CSS, the images and
//     the Latin font                                                                   ≤ 400 KB
//   - About's licence list (tools/licences.ts, US-54), loaded when it opens            ≤ 5 KB
// KB = 1,000 bytes, the stricter reading. Playback engines (hls.js) are only kept out of the first
// download (PRD §5.1, US-43 AC2); their lazy chunks have no size limit. The parts of LAZY_PARTS are
// kept out of it too (CHORE-SIZE-17): each loads with the screens that use it. A part that loads
// after its screen, or beside it, is kept out of that screen's chunk as well (CHORE-SIZE-18).
// CHORE-BUDGET-1 split the CSS line: the entry CSS blocks the first paint, so it keeps a tight
// limit; a lazy screen's CSS loads only when the screen opens, and each new file pays gzip's
// restart (all the CSS as one file is about two thirds of the per-file sum), so the total has room.
// It was 45 KB, then up to 70 while old and new screens lived side by side (UI-21, UI-14, CHORE-BUDGET-3).
// UI-20 deleted what was left of the old ones and measured 62.8 KB: 64, just above. 45 is out of reach
// without taking styles from the new screens: about 25 KB of the sum is gzip starting again in 56 files.
//
//   node tools/check-budgets.ts [dir]      dir defaults to dist/web
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LICENCES_FILE } from './licences.ts';
import { DEFAULT_DIR, transferSize } from './precompress.ts';

const KB = 1000;
export const BUDGETS = {
  firstDownloadJs: 150 * KB,
  lazyChunk: 60 * KB,
  categoryRules: 18 * KB,
  entryCss: 15 * KB,
  css: 64 * KB,
  images: 50 * KB,
  latinFont: 28 * KB,
  arabicFont: 20 * KB,
  firstLoad: 400 * KB,
  licences: 5 * KB,
} as const;

/** Playback engine sources: never in the first download, no limit when lazy. */
const ENGINE_SOURCES: readonly RegExp[] = [/(^|\/)hls\.js\//];
export interface LazyPart {
  readonly source: string;
  readonly text: string;
  /** The screen it is a part of, by its chunk's name: it is kept out of that chunk too. */
  readonly partOf?: string;
  /** The data worker has a copy of its own, which it needs at the start: only the page's files count. */
  readonly inWorkerToo?: true;
  /** A file that the data worker loads: no chunk of the manifest, so it is found and measured by its name. */
  readonly file?: { readonly name: RegExp; readonly label: string; readonly budget: number };
}
/**
 * Modules that load with the screens that use them, never with the first download (CHORE-SIZE-17).
 * One import too many brings a module back whole, and the manifest names no module inside a chunk;
 * so each is known by a text of its own, which the minifier keeps, looked for in every file of the
 * first download, the data worker's included. With `partOf`, in every file its screen's chunk adds
 * too. A text that is in no file at all would let its module go anywhere unseen: the check fails
 * (CHORE-SIZE-18). The languages' words don't count there: they name what they translate.
 */
export const LAZY_PARTS: readonly LazyPart[] = [
  // The reader of pasted logins: one of its label words.
  { source: 'packages/core/src/sources/xtream/paste.ts', text: 'بورتال' },
  // The reader of a subtitle file: an entity it knows.
  { source: 'packages/core/src/app/playback/subtitles.ts', text: 'nbsp' },
  // The expiry line, in Home's chunk: a message of its own.
  {
    source: 'packages/ui/src/features/accounts/expiry-banner.tsx',
    text: 'accounts.line.ended.named',
  },
  // Two of Settings': Data and privacy's actions, and About's version. Words of their errors.
  { source: 'apps/web/src/data-privacy.ts', text: 'the app was reset' },
  { source: 'packages/ui/src/features/settings/version.ts', text: 'about: version.json' },
  // What only a press on an account needs (CHORE-BUDGET-3): the changes of the saved accounts, loaded
  // after the first screen; the form's check and its Save; the session where a browser keeps no data.
  // Lines of their logs.
  {
    source: 'packages/core/src/app/accounts/account-changes.ts',
    text: 'accounts: account replaced',
  },
  { source: 'apps/web/src/login-check.ts', text: 'session: the account was not saved' },
  { source: 'apps/web/src/page-session.ts', text: 'session: the session did not open' },
  // The page asks its server nothing before the first screen (CORE-12): a header it reads.
  {
    source: 'packages/platform-web/src/http/fetch-transport.ts',
    text: 'content-length',
    inWorkerToo: true,
  },
  // The categories' language rules, which the data worker loads with the first list (CORE-18c): a
  // country as it writes itself.
  {
    source: 'packages/core/src/domain/language/category-rules.ts',
    text: 'Magyarország',
    file: {
      name: /(^|\/)category-tagger-[^/]*\.js$/,
      label: 'category rules, with the first list',
      budget: BUDGETS.categoryRules,
    },
  },
  // The themes of Salon's own categories, in the same file (US-72).
  { source: 'packages/core/src/domain/salon/themes.ts', text: 'Telenovelas' },
  // The player's parts (CHORE-SIZE-18). The channel list, a channel's alone: its second panel.
  {
    source: 'packages/ui/src/features/player/guide.tsx',
    text: 'guide-rail-panel',
    partOf: 'player-screen',
  },
  // What a press opens over the picture: ⋯ More's options, with the sources, sound and subtitles, the link.
  {
    source: 'packages/ui/src/features/player/options-sheet.tsx',
    text: 'player-options',
    partOf: 'player-screen',
  },
  {
    source: 'packages/ui/src/features/player/sources-sheet.tsx',
    text: 'player.sources.foot',
    partOf: 'player-screen',
  },
  {
    source: 'packages/ui/src/features/tracks/track-panel.tsx',
    text: 'tracks.timing.hint',
    partOf: 'player-screen',
  },
  {
    source: 'packages/ui/src/features/stream-link/stream-link.tsx',
    text: 'link.warning.sentence',
    partOf: 'player-screen',
  },
  // The seasons and the episodes, an episode's alone, in a part beside that one (US-34b).
  {
    source: 'packages/ui/src/features/player/episodes-sheet.tsx',
    text: 'player-episodes',
    partOf: 'player-screen',
  },
];
/** The languages' words, a chunk each (packages/ui/src/i18n). */
const WORDS = /(^|\/)i18n\/[a-z]{2}\.ts$/;
const FONT = /\.(woff2?|ttf|otf)$/i;
const LATIN_FONT = /(^|\/)salon-latin[-.][^/]*$/;
const ARABIC_FONT = /(^|\/)salon-arabic[-.][^/]*$/;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;

export interface ManifestChunk {
  readonly file: string;
  readonly src?: string;
  readonly name?: string;
  readonly isEntry?: boolean;
  readonly isDynamicEntry?: boolean;
  readonly imports?: readonly string[];
  readonly dynamicImports?: readonly string[];
  readonly css?: readonly string[];
  readonly assets?: readonly string[];
}
export type Manifest = Readonly<Record<string, ManifestChunk>>;

export interface Measure {
  readonly label: string;
  readonly bytes: number;
  /** Undefined: reported, not limited. */
  readonly budget: number | undefined;
}

export interface BudgetReport {
  readonly measures: readonly Measure[];
  readonly problems: readonly string[];
}

/** The chunk keys reachable from `start` through static imports. */
function staticClosure(manifest: Manifest, start: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...start];
  for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
    if (seen.has(key)) continue;
    seen.add(key);
    queue.push(...(manifest[key]?.imports ?? []));
  }
  return seen;
}

const isEngine = (chunk: ManifestChunk | undefined) =>
  ENGINE_SOURCES.some((pattern) => pattern.test(chunk?.src ?? ''));

export function measureBudgets(
  dir: string,
  manifest: Manifest,
  parts: readonly LazyPart[] = LAZY_PARTS,
): BudgetReport {
  const size = (file: string) => transferSize(file, readFileSync(join(dir, file)));
  const sum = (files: Iterable<string>) => [...new Set(files)].reduce((n, f) => n + size(f), 0);
  const problems: string[] = [];

  const keys = Object.keys(manifest);
  const first = staticClosure(
    manifest,
    keys.filter((key) => manifest[key]?.isEntry === true),
  );
  const firstChunks = [...first].map((key) => manifest[key]);
  const pageJs = firstChunks.flatMap((chunk) => (chunk === undefined ? [] : [chunk.file]));
  // The data worker is emitted as an asset of the chunk that starts it (04 §1.5 B3).
  const firstJs = firstChunks.flatMap((chunk) => [
    ...(chunk === undefined ? [] : [chunk.file]),
    ...(chunk?.assets ?? []).filter((file) => /\.m?js$/.test(file)),
  ]);
  const firstCss = firstChunks.flatMap((chunk) => chunk?.css ?? []);
  for (const key of first) {
    if (isEngine(manifest[key])) {
      problems.push(`${key}: a playback engine is in the first download (PRD §5.1, US-43 AC2)`);
    }
  }

  // The entry names every lazy file, and gzip can't shorten a hash (04 B4).
  const hashed = Object.values(manifest).filter(
    ({ file, name }) => name !== undefined && file.startsWith(`assets/${name}-`),
  );
  if (hashed.length > 0) {
    problems.push(
      `${hashed[0]?.file ?? ''}: ${hashed.length} file name(s) with a hash, and the first download names them all (04 B4)`,
    );
  }

  const all = readdirSync(dir, { recursive: true, encoding: 'utf8' });
  const words = keys.flatMap((key) => (WORDS.test(key) ? [manifest[key]?.file] : []));
  const texts = new Map(
    all
      .filter((file) => /\.m?js$/.test(file) && !words.includes(file))
      .map((file) => [file, readFileSync(join(dir, file), 'utf8')]),
  );
  const holds = (files: readonly string[], text: string) =>
    files.some((file) => texts.get(file)?.includes(text) === true);
  const workerParts: Measure[] = [];
  for (const { source, text, partOf, inWorkerToo, file } of parts) {
    if (file !== undefined) {
      const files = [...texts.keys()].filter((name) => file.name.test(name));
      if (files.length === 0) problems.push(`${source}: no file of the build is ${file.name}`);
      else workerParts.push({ label: file.label, bytes: sum(files), budget: file.budget });
    }
    if (!holds([...texts.keys()], text)) {
      problems.push(`${source}: its text “${text}” is in no file of the build; name another one`);
    }
    if (holds(inWorkerToo === true ? pageJs : firstJs, text)) {
      problems.push(`${source} is in the first download: it loads with the screens that use it`);
    }
    if (partOf === undefined) continue;
    const screen = keys.find((key) => manifest[key]?.name === partOf);
    if (screen === undefined) {
      problems.push(`${source}: no chunk is named ${partOf}, the screen it is a part of`);
      continue;
    }
    const added = [...staticClosure(manifest, [screen])]
      .filter((key) => !first.has(key))
      .map((key) => manifest[key]?.file ?? key);
    if (holds(added, text)) {
      problems.push(`${source} is in the chunk of ${partOf}: it is a part of its own`);
    }
  }

  const css = all.filter((file) => file.endsWith('.css'));
  const images = all.filter((file) => IMAGE.test(file));
  const fonts = all.filter((file) => FONT.test(file));
  const latin = fonts.filter((file) => LATIN_FONT.test(file));
  const arabic = fonts.filter((file) => ARABIC_FONT.test(file));
  for (const file of fonts) {
    if (![...latin, ...arabic].includes(file)) {
      problems.push(
        `${file}: a font without a budget (docs/05 §2.4: the Latin and the Arabic file)`,
      );
    }
  }
  const indexHtml = existsSync(join(dir, 'index.html')) ? ['index.html'] : [];

  const measures: Measure[] = [
    { label: 'first-download JS', bytes: sum(firstJs), budget: BUDGETS.firstDownloadJs },
    { label: 'entry CSS', bytes: sum(firstCss), budget: BUDGETS.entryCss },
    { label: 'CSS, all files', bytes: sum(css), budget: BUDGETS.css },
    { label: 'images', bytes: sum(images), budget: BUDGETS.images },
    ...(latin.length > 0
      ? [{ label: 'Latin font', bytes: sum(latin), budget: BUDGETS.latinFont }]
      : []),
    ...(arabic.length > 0
      ? [{ label: 'Arabic font, on demand', bytes: sum(arabic), budget: BUDGETS.arabicFont }]
      : []),
    {
      label: 'first load',
      bytes: sum([...indexHtml, ...firstJs, ...firstCss, ...images, ...latin]),
      budget: BUDGETS.firstLoad,
    },
    ...workerParts,
    // Its presence is tools/check-web-build.ts's to check; this is its size.
    ...(existsSync(join(dir, LICENCES_FILE))
      ? [{ label: 'licence list', bytes: size(LICENCES_FILE), budget: BUDGETS.licences }]
      : []),
  ];
  // Every dynamic import's target. Rolldown can put a lazy screen's module in a chunk that another
  // lazy screen imports statically; Vite then lists that chunk as shared (`_name-hash.js`, no
  // `isDynamicEntry`), and the screen would go unmeasured (the film page, CHORE-BUDGET-2).
  const targets = new Set(Object.values(manifest).flatMap((chunk) => chunk.dynamicImports ?? []));
  const lazyKeys = keys.filter((k) => manifest[k]?.isDynamicEntry === true || targets.has(k));
  for (const key of lazyKeys.sort()) {
    const added = [...staticClosure(manifest, [key])].filter((k) => !first.has(k));
    const engine = added.some((k) => isEngine(manifest[k]));
    measures.push({
      label: `lazy ${manifest[key]?.name ?? key}${engine ? ' (playback engine)' : ''}`,
      bytes: sum(added.map((k) => manifest[k]?.file ?? k)),
      budget: engine ? undefined : BUDGETS.lazyChunk,
    });
  }
  for (const m of measures) {
    if (m.budget !== undefined && m.bytes > m.budget) {
      problems.push(
        `${m.label}: ${kb(m.bytes)} is over the ${kb(m.budget)} budget (PRD §5.1, 04 B6)`,
      );
    }
  }
  return { measures, problems };
}

const kb = (bytes: number) => `${(bytes / KB).toFixed(1)} KB`;

export function main(args: readonly string[]): number {
  if (args.length > 1) {
    process.stderr.write('usage: node tools/check-budgets.ts [dir]\n');
    return 2;
  }
  const dir = args[0] ?? DEFAULT_DIR;
  const manifestPath = join(dir, '.vite', 'manifest.json');
  if (!existsSync(manifestPath)) {
    process.stderr.write(`check-budgets: ${manifestPath} is missing; run \`pnpm build\` first\n`);
    return 2;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
  const { measures, problems } = measureBudgets(dir, manifest);
  const rows = measures.map(
    (m) =>
      `  ${m.label.padEnd(36)} ${kb(m.bytes).padStart(9)}${m.budget === undefined ? '' : ` / ${kb(m.budget)}`}`,
  );
  process.stdout.write(`Size budgets (as downloaded; KB = 1,000 B):\n${rows.join('\n')}\n`);
  if (problems.length === 0) return 0;
  process.stderr.write(
    `check-budgets: ${problems.length} problem(s)\n  ${problems.join('\n  ')}\n`,
  );
  return 1;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
