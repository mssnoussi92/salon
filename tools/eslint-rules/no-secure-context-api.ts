// salon/no-secure-context-api (ADR-0013 §1–§2, AGENTS.md rule 6, docs/04 §1.6).
// Every Salon page is served over plain HTTP, so it is never a secure context and these APIs are
// missing on the devices. Each entry says what to use instead.
import { AST_NODE_TYPES, ASTUtils, type TSESLint, type TSESTree } from '@typescript-eslint/utils';
import { createRule, keyName, memberPath, rootIdentifier } from './create-rule.ts';

const QUOTA = 'Handle QuotaExceededError and keep the eviction canary (03 §6.5).';
const CLIPBOARD = 'Show the text in a selectable field (US-45 AC3).';

export const BANNED: ReadonlyMap<string, string> = new Map([
  [
    'crypto.subtle',
    'Use crypto.getRandomValues for IDs and codes; keyed hashing runs on the server.',
  ],
  ['crypto.randomUUID', 'Build IDs from crypto.getRandomValues.'],
  ['navigator.clipboard', CLIPBOARD],
  ['ClipboardItem', CLIPBOARD],
  ['navigator.serviceWorker', 'No offline shell: content-hashed assets and /version.json.'],
  ['caches', 'No Cache Storage: content-hashed assets and the HTTP cache.'],
  ['navigator.storage.persist', QUOTA],
  ['navigator.storage.persisted', QUOTA],
  ['navigator.storage.estimate', QUOTA],
  ['navigator.wakeLock', 'Playing video keeps the screen awake.'],
]);

/** Bare global names in BANNED (reached without a member access). */
const BANNED_GLOBALS = [...BANNED.keys()].filter((key) => !key.includes('.'));

const GLOBAL_OBJECTS = new Set(['window', 'self', 'globalThis']);

/** `window.navigator.clipboard` and `self.crypto.subtle` name the same API as the bare form. */
function normalise(path: readonly string[]): string {
  let start = 0;
  while (path.length - start > 1 && GLOBAL_OBJECTS.has(path[start] ?? '')) start += 1;
  return path.slice(start).join('.');
}

export const noSecureContextApi = createRule({
  meta: {
    type: 'problem',
    docs: { description: 'Disallow APIs that need a secure context (Salon is served over HTTP)' },
    schema: [],
    messages: {
      banned:
        '`{{api}}` needs a secure context, and Salon pages are plain HTTP (ADR-0013). {{instead}}',
    },
  },
  defaultOptions: [],
  create(context) {
    const { sourceCode } = context;

    /** True when the identifier is the global one, not a local variable, import or parameter. */
    function isGlobal(id: TSESTree.Identifier): boolean {
      const variable = ASTUtils.findVariable(sourceCode.getScope(id), id);
      return variable === null || variable.defs.length === 0;
    }

    function report(node: TSESTree.Node, api: string): void {
      context.report({ node, messageId: 'banned', data: { api, instead: BANNED.get(api) } });
    }

    return {
      MemberExpression(node) {
        const path = memberPath(node);
        const root = rootIdentifier(node);
        if (path === null || root === null || !isGlobal(root)) return;
        const api = normalise(path);
        if (BANNED.has(api)) report(node, api);
      },

      // const { subtle } = crypto;  const { clipboard } = window.navigator;
      VariableDeclarator(node) {
        if (node.id.type !== AST_NODE_TYPES.ObjectPattern || node.init === null) return;
        const path = memberPath(node.init);
        const root = rootIdentifier(node.init);
        if (path === null || root === null || !isGlobal(root)) return;
        for (const property of node.id.properties) {
          if (property.type !== AST_NODE_TYPES.Property) continue;
          const key = keyName(property);
          const api = key === null ? null : normalise([...path, key]);
          if (api !== null && BANNED.has(api)) report(property, api);
        }
      },

      // Bare globals: `caches.open(…)`, `new ClipboardItem(…)`, `typeof caches`.
      'Program:exit'(program) {
        const globalScope = sourceCode.getScope(program);
        for (const name of BANNED_GLOBALS) {
          const variable = globalScope.set.get(name);
          const references: TSESLint.Scope.Reference[] = [
            ...(variable !== undefined && variable.defs.length === 0 ? variable.references : []),
            ...globalScope.through.filter((reference) => reference.identifier.name === name),
          ];
          for (const reference of references) {
            if (reference.isValueReference) report(reference.identifier, name);
          }
        }
      },
    };
  },
});
