// ESLint 10 flat config (docs/04 §1.6, §1.7; ADR-0015 §4, §6; FND-04, FND-05).
// Typed typescript-eslint rules everywhere; the Chromium 79 / iOS 16 floor and the safety rules on
// code that ships to devices. No stylistic rules: Prettier owns formatting (eslint-config-prettier
// comes last). Node 26 loads the local rules from TypeScript source.
import vitest from '@vitest/eslint-plugin';
import prettier from 'eslint-config-prettier/flat';
import compat from 'eslint-plugin-compat';
import noUnsanitized from 'eslint-plugin-no-unsanitized';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import { salonPlugin } from './tools/eslint-rules/index.ts';

/** Code that runs on the TVs, the iPhone and desktop browsers (ADR-0013). */
const DEVICE_CODE = [
  'packages/{core,focus,ui,platform-web,platform-android}/src/**/*.{ts,tsx}',
  'apps/web/src/**/*.{ts,tsx}',
];
const TESTS = ['**/*.test.{ts,tsx}', '**/*.spec.ts'];

export default defineConfig(
  {
    name: 'salon/ignores',
    ignores: [
      '**/dist/',
      '**/coverage/',
      'docs/',
      'infra/',
      // Agent worktrees live under .claude/worktrees/ (git-ignored): each is a whole checkout.
      '.claude/',
      // Hand-written ES5 probe with its own rules and CSP (GZ-01); dependency-cruiser isolates it.
      'tools/gate0-probe/',
      // Code samples for the rule tests, linted by the tests themselves.
      'tools/eslint-rules/fixtures/',
    ],
  },
  {
    name: 'salon/typescript',
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { salon: salonPlugin },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      // ADR-0004 §5: the rule itself allows the top-level server/ folder.
      'salon/no-list-all-items-on-device': 'error',
      // 03 §4.5, §6.6: never log or store PlaybackSource.url.
      'salon/no-raw-stream-url-log': 'error',
    },
  },
  {
    name: 'salon/javascript',
    files: ['**/*.{js,cjs,mjs}'],
    extends: [tseslint.configs.recommended, tseslint.configs.disableTypeChecked],
  },
  {
    name: 'salon/commonjs',
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { module: 'writable', require: 'readonly' },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // The Chromium 79 floor, layer 2 (04 §1.6), and the DOM sinks (03 §7.2).
    name: 'salon/device-code',
    files: DEVICE_CODE,
    extends: [compat.configs['flat/recommended'], noUnsanitized.configs.recommended],
    rules: {
      'salon/no-secure-context-api': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'PrivateIdentifier',
          message: 'Use TypeScript `private`: Chromium 79 has no #private methods (04 §1.6).',
        },
        {
          // The build moves such a handler inside Vite's own wait for the chunk's stylesheets: one
          // that fails goes past it (04 B7; CHORE-SIZE-18, CHORE-SHELL-17).
          selector:
            'CallExpression > MemberExpression.callee:matches([property.name="catch"], [property.name="finally"]) > ImportExpression.object, CallExpression[arguments.length=2] > MemberExpression.callee[property.name="then"] > ImportExpression.object',
          message:
            'Await the import in a function of its own and catch outside it: a stylesheet that fails goes past a handler here (04 B7).',
        },
      ],
    },
  },
  {
    // Logging goes through the Logger port, which redacts (03 §6.6).
    name: 'salon/no-console-in-src',
    files: ['**/src/**/*.{ts,tsx}'],
    rules: { 'no-console': 'error' },
  },
  {
    // Interface text comes from the catalogues (US-61 AC1). Tests may render literal children.
    name: 'salon/jsx',
    files: ['**/*.tsx'],
    ignores: TESTS,
    rules: { 'salon/no-jsx-literal-text': 'error' },
  },
  {
    name: 'salon/tests',
    files: TESTS,
    extends: [vitest.configs.recommended],
    rules: {
      // Vitest's expect takes an optional message as its second argument.
      'vitest/valid-expect': ['error', { maxArgs: 2 }],
      // Shared assertion helpers are named expect…, e.g. expectOd01Patterns (QA-04).
      'vitest/expect-expect': ['error', { assertFunctionNames: ['expect', 'expect*'] }],
    },
  },
  prettier,
);
