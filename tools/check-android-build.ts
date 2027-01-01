// tools/check-android-build: the shape of dist/android, the page that the APK packs (AND-03; ADR-0021
// §2, §3.5). The app serves it from its own assets with the CSP of PageFiles.kt, so:
//   - what check-web-build asks of the web's: version.json, the licences, index.html with files of this
//     build only and nothing inline. Here every file is under `/`: one page in one APK;
//   - no source map and no compressed copy. The APK compresses its files itself, and a map would ship the
//     dependencies' sources;
//   - the app's own entry, and not the web's: the code that says hello to the app.
//
//   node tools/check-android-build.ts [dir]      dir defaults to dist/android
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkWebBuild, type WebBuildCheck } from './check-web-build.ts';

const DEFAULT_DIR = 'dist/android';
/** SALON_NATIVE_GLOBAL (core/ports/native.ts): a property's name, so no minifier changes it. */
const BRIDGE = 'SalonNative';

export function checkAndroidBuild(dir: string): WebBuildCheck {
  if (!existsSync(dir)) {
    return { buildId: undefined, mode: undefined, problems: [`${dir} is missing: build first`] };
  }
  const { problems, ...build } = checkWebBuild(dir, '/');
  const found = [...problems];
  let greets = false;
  for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
    if (/\.(?:map|gz|br)$/.test(file)) found.push(`${file}: not in an APK`);
    if (file.endsWith('.html') && file !== 'index.html') found.push(`${file}: a second page`);
    if (!/\.(?:js|css)$/.test(file)) continue;
    const text = readFileSync(join(dir, file), 'utf8');
    if (text.includes('sourceMappingURL=')) found.push(`${file}: names a source map`);
    greets ||= text.includes(BRIDGE);
  }
  if (!greets) found.push(`no file names ${BRIDGE}: this is the web's page, not the app's`);
  return { ...build, problems: found };
}

export function main(args: readonly string[]): number {
  if (args.length > 1) {
    process.stderr.write('usage: node tools/check-android-build.ts [dir]\n');
    return 2;
  }
  const { buildId, mode, problems } = checkAndroidBuild(args[0] ?? DEFAULT_DIR);
  if (problems.length === 0) {
    process.stdout.write(
      `android build: ${buildId ?? ''} (${mode ?? ''}) has the expected layout\n`,
    );
    return 0;
  }
  process.stderr.write(
    `android build: ${String(problems.length)} problem(s)\n  ${problems.join('\n  ')}\n`,
  );
  return 1;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
