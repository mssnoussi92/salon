// AND-00 (branch exp/and-00-measure-tv, never merged): what goes into the measuring app's assets.
//   node tools/android-measure/prepare.ts [--out out/android-measure/assets]
// - web/   the production build (dist/web, `pnpm build` first), with page/ added
// - mock/  what the app's own small server answers: the synthetic catalogue (QA-04), its pictures
//          pointed at 127.0.0.1 (images.example answers nothing, so nothing would be decoded)
// media.sh adds the pictures and the films. Synthetic only: SEC-08's fixture rules run on mock/.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  FULL_SPEC,
  createCatalogue,
} from '../../packages/test-fixtures/generate-catalogue/index.ts';
import { startMockProvider } from '../../packages/test-fixtures/mock-provider/index.ts';
import { scanTree } from '../sec08-scan.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(HERE, '../..');
export const MOCK_ORIGIN = 'http://127.0.0.1:8899';
/** Small categories beside the two large ones, so that Home and the rails have something to show. */
const SMALL_CATEGORIES = 12;
const SMALL_ITEMS = 60;

/** What several accounts together have (UI-21): the rail beside the channels is as long as theirs. */
const LIVE_CATEGORIES = 1_800;
const KINDS = ['News', 'Sports', 'Kids', 'Cinema', 'Music', 'Regional', 'Series', 'Culture'];
/** The catalogue's own first, then made-up ones, which all have the same channels (`small`). */
function manyCategories<T extends object>(own: readonly T[]): readonly object[] {
  const more = Array.from({ length: LIVE_CATEGORIES - own.length }, (_, at) => ({
    category_id: String(100_001 + at),
    // No language in the name: Salon shows the languages that were chosen, and these must all stay.
    category_name: `Example ${String(KINDS[at % KINDS.length])} ${String(at + 1)}`,
    parent_id: 0,
  }));
  return [...own, ...more];
}

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const out = resolve(values.out ?? join(ROOT, 'out/android-measure/assets'));
const web = join(ROOT, 'dist/web');
if (!existsSync(join(web, 'index.html'))) {
  console.error('prepare: no dist/web, run `pnpm build` first');
  process.exit(2);
}

// The web build. The page keeps its /r/<buildId>/ addresses; the app takes that prefix off.
rmSync(join(out, 'web'), { recursive: true, force: true });
cpSync(web, join(out, 'web'), {
  recursive: true,
  filter: (path) => !path.endsWith('.gz') && !path.includes('/.vite'),
});
// Beside them, part 3's pages: the lighter look's sheet, and the bare page.
cpSync(join(HERE, 'page'), join(out, 'web'), { recursive: true });
const index = readFileSync(join(out, 'web/index.html'), 'utf8');
const tags =
  '<link rel="stylesheet" href="/measure.css"><script src="/measure-costs.js"></script><script src="/measure.js"></script>';
if (!index.includes('</title>')) throw new Error('prepare: index.html has no </title>');
writeFileSync(join(out, 'web/index.html'), index.replace('</title>', `</title>${tags}`));

// The answers.
const mock = join(out, 'mock');
rmSync(mock, { recursive: true, force: true });
mkdirSync(mock, { recursive: true });
const save = (name: string, value: unknown): void => {
  const text = JSON.stringify(value).replaceAll('http://images.example/', `${MOCK_ORIGIN}/img/`);
  writeFileSync(join(mock, name), text);
};

const provider = await startMockProvider({ port: 0 });
const account = await fetch(`${provider.url}/player_api.php?username=USER&password=PASS`);
// It never ends: no notice on the screen, whenever the app is opened.
const answer = (await account.json()) as { user_info: Record<string, unknown> };
save('account.json', { ...answer, user_info: { ...answer.user_info, exp_date: null } });
await provider.close();

const catalogue = createCatalogue(FULL_SPEC);
const { largeLiveCategoryId, largeVodCategoryId } = catalogue.special;
save('get_live_categories.json', manyCategories(catalogue.liveCategories()));
save('get_vod_categories.json', catalogue.vodCategories());
save('get_series_categories.json', catalogue.seriesCategories());
const small = <T>(items: readonly T[]): readonly T[] => items.slice(0, SMALL_ITEMS);
for (const { category_id: id } of catalogue.liveCategories().slice(0, SMALL_CATEGORIES)) {
  const streams = catalogue.liveStreams(id);
  save(`get_live_streams.${id}.json`, id === largeLiveCategoryId ? streams : small(streams));
}
// What every other category answers (MockServer.kt): opening one costs what a real one does.
const some = catalogue
  .liveCategories()
  .slice(0, SMALL_CATEGORIES)
  .find(({ category_id: id }) => id !== largeLiveCategoryId);
save('get_live_streams.small.json', small(catalogue.liveStreams(some?.category_id ?? '')));
for (const { category_id: id } of catalogue.vodCategories().slice(0, SMALL_CATEGORIES)) {
  const streams = catalogue.vodStreams(id);
  save(`get_vod_streams.${id}.json`, id === largeVodCategoryId ? streams : small(streams));
}

// What the app needs to know: the two large categories, by name for the page's rail.
const nameOf = (list: readonly { category_id: string; category_name: string }[], id: string) =>
  list.find((category) => category.category_id === id)?.category_name ?? '';
save('measure.json', {
  list: {
    id: largeLiveCategoryId,
    name: nameOf(catalogue.liveCategories(), largeLiveCategoryId),
    file: `get_live_streams.${largeLiveCategoryId}.json`,
  },
  wall: {
    id: largeVodCategoryId,
    name: nameOf(catalogue.vodCategories(), largeVodCategoryId),
    file: `get_vod_streams.${largeVodCategoryId}.json`,
  },
  build: (JSON.parse(readFileSync(join(web, 'version.json'), 'utf8')) as { buildId?: string })
    .buildId,
});

const findings = scanTree(mock, 'fixtures', { relativeTo: out, icons: new Set() });
for (const { file, line, rule, detail } of findings) {
  console.error(`SEC-08: ${file}:${line} ${rule}: ${detail}`);
}
if (findings.length > 0) process.exit(1);
console.log(`prepare: ${out} (SEC-08 clean on mock/)`);
process.exit(0);
