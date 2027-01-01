// Vitest projects and coverage floors (docs/04 §6.1, §6.2, §6.7; FND-06).
// One process runs every project. `pnpm test:affected` (pre-push) runs the Node and happy-dom
// projects on the files changed since origin/main; `pnpm verify` runs everything with coverage.
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import { hangGuard } from './tools/hang-guard.ts';

/** A V8 floor: lines and branches, in per cent (04 §6.7). CI fails below it. */
const floor = (lines: number, branches: number) => ({ lines, branches });

export default defineConfig({
  // A file that says nothing for two minutes, or for longer than its tests may take, is named, and the
  // run ends (CHORE-FLAKE-17).
  plugins: [hangGuard()],
  test: {
    // The workspace starts empty; a project with no test files yet is not a failure.
    passWithNoTests: true,
    projects: [
      {
        // The framework-free core: domain, search, sources, data, app, rpc, schemas. No DOM.
        test: {
          name: 'core',
          environment: 'node',
          include: ['packages/core/src/**/*.test.ts'],
          // It ends a hang, and measures nothing: a test that has a second of work passed Vitest's 5 s
          // on a busy machine (CHORE-FLAKE-21). What must be fast says so itself.
          testTimeout: 30_000,
        },
      },
      {
        // Focus engine, input normaliser, screen models, views and the composition root.
        test: {
          name: 'focus-ui',
          environment: 'happy-dom',
          // What the web never has of the interface is there too (packages/ui/src/assets.d.ts); a test of
          // the web's own look takes it away with `vi.stubEnv`.
          env: { SALON_ANDROID: '1' },
          include: [
            '{packages/focus,packages/ui,packages/platform-android,apps/web}/src/**/*.test.{ts,tsx}',
          ],
          // The web app's browser tests (the data worker, CORE-07c) run in the platform-web project,
          // the UI's in ui-layout.
          exclude: ['**/*.browser.test.{ts,tsx}', '**/node_modules/**'],
          // Vitest empties every stylesheet it doesn't process, `?raw` included; the design-system
          // tests read the stylesheets as text (UI-02a). Other CSS imports stay empty.
          css: { include: [/\.css\?raw$/] },
        },
      },
      {
        // Web adapters in a real Chromium: idb Db, worker runtime, html5 and hls.js engines.
        test: {
          name: 'platform-web',
          include: ['packages/platform-web/src/**/*.test.ts', 'apps/web/src/**/*.browser.test.ts'],
          // QA-02's mock provider, one per suite: the engine contract tests (PLY-01c), the data
          // worker (CORE-07c).
          globalSetup: ['packages/test-fixtures/mock-provider/vitest-global-setup.ts'],
          browser: {
            enabled: true,
            provider: playwright({
              launchOptions: {
                args: [
                  // Autoplay with sound needs a user gesture, as on a device: `blocked` (US-20b).
                  '--autoplay-policy=document-user-activation-required',
                  // `audioTracks`, as Safari has it; Chrome ships it behind this flag (GA-10).
                  '--enable-blink-features=AudioVideoTracks',
                ],
              },
            }),
            headless: true,
            // A failure screenshot gives the page a user activation, and with it audible autoplay
            // to every test after it (an ancestor frame's activation counts): the autoplay tests
            // would all fail behind one failure (PLY-01c flake, CI run 48197884463).
            screenshotFailures: false,
            instances: [{ browser: 'chromium' }],
          },
        },
      },
      {
        // The shell's layouts in a real Chromium with the real stylesheets (UI-06a): the boxes
        // happy-dom can't lay out, such as the header keeping to the room the shell keeps for it.
        test: {
          name: 'ui-layout',
          include: ['packages/ui/src/**/*.browser.test.tsx'],
          env: { SALON_ANDROID: '1' },
          // Every stylesheet, the CSS Modules and the global one read `?raw` (the test injects it:
          // this package has no Vite types for a side-effect CSS import).
          css: { include: [/\.css(\?raw)?$/] },
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            screenshotFailures: false,
            instances: [{ browser: 'chromium' }],
          },
        },
      },
      {
        // Gates, lint rules, the hook and the fixture package: Node-side developer code.
        test: {
          name: 'tools',
          environment: 'node',
          include: ['tools/**/*.test.ts', 'packages/test-fixtures/**/*.test.ts'],
          exclude: ['tools/gate0-probe/**', '**/node_modules/**'],
          // The first typed lint case builds a TypeScript program with the DOM lib: 3–6 s cold on
          // the laptop under coverage, above Vitest's 5 s default.
          testTimeout: 30_000,
        },
      },
      {
        // The companion (CMP-01): its routes and guards through Fastify's `inject()`, the start and
        // the laptop's dev server on loopback sockets; the memory benchmark's own rules (QA-15).
        test: {
          name: 'server',
          environment: 'node',
          include: ['server/*/{src,dev,bench}/**/*.test.ts'],
          // As in `core`: the first test of a file also starts Fastify and compiles its schemas.
          testTimeout: 30_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary'],
      include: [
        'packages/*/src/**/*.{ts,tsx}',
        'apps/web/src/**/*.{ts,tsx}',
        'server/*/src/**/*.ts',
        'tools/**/*.ts',
      ],
      exclude: [
        '**/*.test.{ts,tsx}',
        // Test-only helpers (`catalogue.test-support.ts`, `db/test-support.ts`, …): they would
        // inflate the floors below (#42).
        '**/*.test-support.{ts,tsx}',
        '**/test-support.{ts,tsx}',
        '**/*.d.ts',
        'packages/test-fixtures/**',
        'tools/gate0-probe/**',
        'tools/eslint-rules/fixtures/**',
      ],
      thresholds: {
        'packages/core/src/{domain,search,sources}/**': floor(90, 85),
        'packages/core/src/{data,app,rpc}/**': floor(85, 80),
        'packages/focus/src/**': floor(90, 85),
        // Screen models only; views are covered by component and E2E tests, not gated.
        'packages/ui/src/**/{model,*-model,*.model}.ts': floor(75, 70),
        'packages/platform-web/src/**': floor(70, 60),
        'packages/platform-android/src/**': floor(85, 80),
        'server/companion/src/**': floor(85, 80),
        'tools/**': floor(80, 70),
      },
    },
  },
});
