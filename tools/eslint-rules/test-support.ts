// RuleTester set-up shared by the rule tests: Vitest runs ESLint's RuleTester cases.
import { fileURLToPath } from 'node:url';
import type { TSESLint } from '@typescript-eslint/utils';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, it } from 'vitest';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));

/** Every typed case is linted as this file, inside the small project in fixtures/. */
export const TYPED_FILE = `${FIXTURES}file.ts`;

/** For rules that need syntax only: TypeScript and JSX, no type information. */
export function syntaxTester(): RuleTester {
  return new RuleTester({
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  });
}

/** For rules that use types (salon/no-raw-stream-url-log). */
export function typedTester(): RuleTester {
  return new RuleTester({
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: FIXTURES },
    },
  });
}

type Tests = Parameters<RuleTester['run']>[2];

/** Runs RuleTester cases for one of our rules, as one Vitest `describe` block. */
export function run<MessageIds extends string, Options extends readonly unknown[]>(
  tester: RuleTester,
  name: string,
  rule: TSESLint.RuleModule<MessageIds, Options>,
  tests: Tests,
): void {
  // The cast only bridges two type packages: typescript-eslint's RuleModule and ESLint's
  // RuleDefinition describe the same object, and ESLint runs typescript-eslint rules unchanged.
  tester.run(name, rule as unknown as Parameters<RuleTester['run']>[1], tests);
}
