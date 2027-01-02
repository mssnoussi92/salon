// The Android app's page (AND-03; ADR-0021 §2): the web app's build with its own entry, data worker and
// platform pieces, into dist/android, which the APK packs as it is (apps/android).
//   pnpm build         makes it with the web's; `pnpm --filter @salon/web build:android` alone
//   pnpm build:check   checks it (tools/check-android-build.ts)
// One page in one APK: no /r/<buildId>/, no .gz, and no update from the server.
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { appConfig, type Variant } from './vite.config.ts';

const file = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
/** What app.ts and companion.ts take from src/platform: both files give way to the one below. */
const WEB_PLATFORM = [file('src/platform/index.ts'), file('src/platform/companion-base.ts')];
const ANDROID_PLATFORM = file('src/android/platform.ts');
const WEB_ENTRY = 'src="/src/main.ts"';

function androidPage(): Plugin {
  const replaced = new Set<string>();
  return {
    name: 'salon:android-page',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (importer === undefined || !source.includes('/platform/')) return null;
      const found = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (found === null || !WEB_PLATFORM.includes(found.id)) return null;
      replaced.add(found.id);
      return ANDROID_PLATFORM;
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (!html.includes(WEB_ENTRY)) throw new Error(`index.html has no ${WEB_ENTRY}`);
        return html.replace(WEB_ENTRY, 'src="/src/android/main.ts"');
      },
    },
    // Without this the page would call the provider itself, and the CSP would refuse each request.
    buildEnd(error) {
      if (error === undefined && replaced.size < WEB_PLATFORM.length) {
        throw new Error('nothing imports src/platform: the page would have the web’s pieces');
      }
    },
  };
}

/**
 * hls.js's worker. Vite writes the file for platform-web's import alone, in the page's bundle and in the
 * data worker's, though no engine of the web's is in this page (src/android/platform.ts): without it
 * the APK is 118 KB smaller.
 */
function noHlsWorker(): Plugin {
  const nothing = '\0salon:no-hls-worker';
  return {
    name: 'salon:no-hls-worker',
    enforce: 'pre',
    resolveId: (source) => (source === 'hls.js/dist/hls.worker.js?url' ? nothing : null),
    load: (id) => (id === nothing ? "export default '';" : null),
  };
}

const ANDROID: Variant = {
  dir: 'android',
  base: () => '/',
  // With the hash: every version of the app serves its files at the same address, for ever (PageFiles.kt).
  assetName: 'assets/[name]-[hash]',
  classNames: 'android-class-names.json',
  plugins: [androidPage(), noHlsWorker()],
  workerPlugins: () => [noHlsWorker()],
  define: (buildId) => ({
    'import.meta.env.SALON_ANDROID': 'true',
    'import.meta.env.SALON_BUILD_ID': JSON.stringify(buildId),
  }),
};

export default defineConfig((env) => appConfig(ANDROID, env));
