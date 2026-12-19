// Shared helpers for the four local safety rules (docs/04 §1.7, FND-05).
import { AST_NODE_TYPES, ESLintUtils, type TSESTree } from '@typescript-eslint/utils';

// The rules carry no docs URL: they are documented in 04 §1.7. (They were written while the
// repository was private; it is public since OD-12, so a URL to that section could be added.)
export const createRule = ESLintUtils.RuleCreator.withoutDocs;

/** The static name of a member's property: `a.b` and `a['b']` give `'b'`; `a[b]` gives null. */
export function propertyName(node: TSESTree.MemberExpression): string | null {
  if (!node.computed && node.property.type === AST_NODE_TYPES.Identifier) return node.property.name;
  if (node.property.type === AST_NODE_TYPES.Literal && typeof node.property.value === 'string') {
    return node.property.value;
  }
  return null;
}

/** The static name of an object-pattern key: `{ a }`, `{ a: b }` and `{ 'a': b }` give `'a'`. */
export function keyName(node: TSESTree.Property): string | null {
  if (!node.computed && node.key.type === AST_NODE_TYPES.Identifier) return node.key.name;
  if (node.key.type === AST_NODE_TYPES.Literal && typeof node.key.value === 'string')
    return node.key.value;
  return null;
}

/**
 * The dotted path of a member chain made only of identifiers and static properties:
 * `window.navigator.storage.persist` gives `['window', 'navigator', 'storage', 'persist']`.
 * Returns null when any link is dynamic (a call, a computed key, `this`).
 */
export function memberPath(node: TSESTree.Node): string[] | null {
  if (node.type === AST_NODE_TYPES.Identifier) return [node.name];
  if (node.type !== AST_NODE_TYPES.MemberExpression) return null;
  const name = propertyName(node);
  const head = memberPath(node.object);
  return name === null || head === null ? null : [...head, name];
}

/** The innermost identifier of a member chain (`a` in `a.b.c`), or null. */
export function rootIdentifier(node: TSESTree.Node): TSESTree.Identifier | null {
  if (node.type === AST_NODE_TYPES.Identifier) return node;
  if (node.type === AST_NODE_TYPES.MemberExpression) return rootIdentifier(node.object);
  return null;
}
