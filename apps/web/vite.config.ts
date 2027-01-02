// The web build (FND-07; docs/04 §1.5 B1–B9; ADR-0009 §4; ADR-0015 §3). From the repository root:
//   pnpm build        production mode → dist/web, then gzip siblings (tools/precompress.ts)
//   pnpm build:test   test mode: staging only, production refuses it (ADR-0009 §4)
//   pnpm build:check  the build gates (FND-08)
// dist/web holds index.html and version.json at its root and every asset under assets/ (About's
// licence list among them, US-54), referenced as /r/<buildId>/assets/…: Caddy serves /r/<buildId>/…
// from releases/<buildId>/…, and index.html and /version.json from the channel's link (06 §3.4).
// The same bytes serve both channels; the Staging badge is decided at run time from the page's port.
import { preact } from '@preact/preset-vite';
import { gitShortSha } from '@salon/tools/build-id';
import { licences } from '@salon/tools/licences';
import { retryStyles } from '@salon/tools/retry-styles';
import { shortClassNames } from '@salon/tools/short-class-names';
import { strictBuild } from '@salon/tools/strict-build';
import { toLightningCssTargets, viteTargets } from '@salon/tools/targets';
import { buildStamp, versionJson } from '@salon/tools/version-json';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type ConfigEnv, type Plugin, type UserConfig } from 'vite';

const appRoot = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/** The product version lives in the root package.json (04 §7.5). */
function productVersion(): string {
  const manifest = JSON.parse(readFileSync(`${repoRoot}package.json`, 'utf8')) as {
    version: string;
  };
  return manifest.version;
}

/**
 * Rolldown's advice about slow plugins (PLUGIN_TIMINGS) is about the machine, not the code: a loaded one
 * gets it, and G8 would fail the build. Only this check is off. The data worker is a bundle of its own.
 */
const checks = { bundlerTimings: false };

/** Where the web build and the Android app's (vite.android.config.ts) differ. */
export interface Variant {
  /** Under dist/. */
  readonly dir: string;
  readonly base: (buildId: string) => string;
  /** Rolldown's pattern of an asset's name, without its extension. */
  readonly assetName: string;
  /** Beside dist/web, and so never deployed: what each short class name stands for. */
  readonly classNames: string;
  readonly plugins?: readonly Plugin[];
  readonly define?: (buildId: string) => Record<string, string>;
}

const WEB: Variant = {
  dir: 'web',
  base: (buildId) => `/r/${buildId}/`,
  // No hash: each build has a folder of its own, and a buildId is never used again (ADR-0009). Vite writes
  // the name of every lazy file into the entry, for its preloads, and a hash is what gzip can't shorten:
  // 2.5 KB of the first download for about 230 files (CHORE-BUDGET-3).
  assetName: 'assets/[name]',
  classNames: 'class-names.json',
  // The literal drops what it guards: the web's files have nothing of the app's (ui/src/assets.d.ts).
  define: () => ({ 'import.meta.env.SALON_ANDROID': 'false' }),
};

/**
 * Leaves hls.js's own worker (118 KB) out of a bundle. Vite writes the file for platform-web's
 * `import … from 'hls.js/dist/hls.worker.js?url'` alone, whether or not the engine that has it stays:
 * the data worker takes platform-web's `fetch` and no engine, and had a copy that nothing asked for.
 */
export function noHlsWorker(): Plugin {
  const nothing = '\0salon:no-hls-worker';
  return {
    name: 'salon:no-hls-worker',
    enforce: 'pre',
    resolveId: (source) => (source === 'hls.js/dist/hls.worker.js?url' ? nothing : null),
    load: (id) => (id === nothing ? "export default '';" : null),
  };
}

export function appConfig(variant: Variant, { command }: ConfigEnv): UserConfig {
  // The buildId names the asset folder; the dev server needs none. The plugin adds the mode.
  const stamp =
    command === 'build'
      ? buildStamp({ version: productVersion(), at: new Date(), sha: gitShortSha(repoRoot) })
      : undefined;
  // G8: any warning fails the build, top-level await included (04 §1.6 layer 3, §7.6).
  const strict = strictBuild();
  // US-54: the npm packages the app's and the data worker's bundles hold, with their licences.
  const listed = licences();
  // B11: class names of two characters; dist/class-names.json says where each one comes from.
  const classNames = shortClassNames(repoRoot, `${repoRoot}dist/${variant.classNames}`);
  // B1: from .browserslistrc, for the JS, the CSS minifier and the CSS Modules step alike.
  const targets = viteTargets();

  return {
    root: appRoot,
    base: stamp === undefined ? '/' : variant.base(stamp.buildId),
    define: variant.define?.(stamp?.buildId ?? 'dev') ?? {},
    customLogger: strict.logger,
    // No react → preact/compat aliases: the app uses Preact itself (04 §2.1).
    plugins: [
      ...(variant.plugins ?? []),
      preact({ reactAliasesEnabled: false }),
      ...classNames,
      retryStyles(),
      ...(stamp === undefined ? [] : [versionJson(stamp), listed.plugin, strict.plugin]),
    ],
    // Vite gives Lightning CSS `build.cssTarget` only when it minifies; the CSS Modules step reads
    // `css.lightningcss.targets` (Chrome 111 by default), where a selector list holding :global()
    // became :is(…), which Chromium 79 drops (BUG-CSS-IS-1). tools/check-css-floor.ts checks it.
    css: { transformer: 'lightningcss', lightningcss: { targets: toLightningCssTargets(targets) } },
    // The first download takes the modules the first screen uses (B6, CHORE-BUDGET-2). Without a
    // `sideEffects` declaration, rolldown keeps every module a barrel (`@salon/ui`,
    // `@salon/core/app`) reaches that might act when imported (a CSS import, a top-level call, an
    // import of such a module), and in it all of its code any lazy chunk uses. So
    // packages/ui/package.json declares its stylesheets only and packages/core/package.json
    // nothing; tools/side-effects.test.ts holds the code to it. A kit component's stylesheet then
    // loads with the first lazy screen that uses it, before that screen's own stylesheet
    // (docs/briefs/CHORE-BUDGET-2.md §11: the cascade check).
    build: {
      outDir: `${repoRoot}dist/${variant.dir}`,
      emptyOutDir: true,
      // B1: from .browserslistrc; also the CSS target. Oxc lowers the syntax to Chromium 79.
      target: targets,
      // B6: tools/check-budgets.ts reads it (dist/web/.vite/manifest.json).
      manifest: true,
      // Not yet: maps would ship dependency sources and comments, and SEC-08 would have to scan
      // them. Diagnostics can add `hidden` maps with a deploy exclusion later (FND-07 brief §11).
      sourcemap: false,
      // Every image stays a file, so SEC-08 can match it against the app's own icons; an inlined
      // data: URL would hide it.
      assetsInlineLimit: 0,
      // tools/check-budgets.ts measures gzip sizes; skipping Vite's own report saves laptop time.
      reportCompressedSize: false,
      // Two parts of the kit stay one chunk each, though a chunk may use half of one: the pictures
      // (artwork, ornament, plate, thread; lazy), and the buttons with their icons and the tabs with
      // their kin (first download: every device's frame draws the sections' tabs with its first screen).
      // The laptop's frame and window (UI-13b) would cut them in five, 1 KB of stylesheets dearer:
      // each file restarts gzip, and one under 1 KB isn't compressed.
      // `small`: the little modules that the first download shares with lazy chunks. Each was a file
      // of its own, most under 1 KB and so sent uncompressed. List here only what the first download
      // already takes whole: a module that only lazy chunks use would join it.
      // The last four of the shell are 0.3 KB there: each frame and each first screen has them (UI-13b).
      rolldownOptions: {
        checks,
        output: {
          entryFileNames: `${variant.assetName}.js`,
          chunkFileNames: `${variant.assetName}.js`,
          assetFileNames: `${variant.assetName}[extname]`,
          codeSplitting: {
            // Only the parts themselves: what they import stays where it is.
            includeDependenciesRecursively: false,
            groups: [
              {
                name: 'pictures',
                test: /\/ui\/src\/components\/(?:artwork|ornament|picture|plate|thread)\./,
              },
              {
                name: 'button',
                test: /\/ui\/src\/(?:icons\/|components\/(?:button|choice|spinner)\.)/,
              },
              {
                name: 'small',
                test: /\/core\/src\/(?:domain\/(?:account|adult\/(?:match|rules)|catalogue|errors|language-prefs|library|ids\/ids|language\/(?:plain-letters|visibility)|progress\/progress|text\/(?:channel-name|marks|normalise))|ports\/(?:capabilities|logger|player|store)|data\/upgrade|app\/(?:accounts\/(?:countdown|nickname|records|sources)|diagnostics\/redactor|library\/(?:library-db|records|snapshot|storage-abort)|playback\/(?:types|zap))|sources\/xtream\/(?:config|server-url))\.ts$|\/ui\/src\/(?:features\/(?:accounts\/(?:status-path|usable)|onboarding\/mask)|i18n\/(?:bidi|provider-text|use-translator)|shell\/(?:header\/sections|lazy-part|nicknames|screen|stage\/use-stage|touch-layout)|styles\/classes)\.tsx?$/,
              },
            ],
          },
        },
      },
      // In kB minified, not gzip. Above the lazy hls.js chunk (the full build, about 590 kB, 04
      // §4.1; PLY-01d), whose warning G8 would make an error; tools/check-budgets.ts holds every
      // other chunk to its gzip budget (60 KB lazy, 150 KB first download).
      chunkSizeWarningLimit: 650,
    },
    // B3: the data worker is a classic worker, one IIFE file (module workers need Chrome 80).
    worker: {
      format: 'iife',
      plugins: () => [noHlsWorker(), ...(stamp === undefined ? [] : [listed.worker()])],
      rolldownOptions: { checks },
    },
  };
}

export default defineConfig((env) => appConfig(WEB, env));
