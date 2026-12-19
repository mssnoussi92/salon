// salon/no-list-all-items-on-device (ADR-0004 §5, AGENTS.md rule 5, docs/04 §1.7).
// `SourceProvider.listAllItems()` downloads a whole catalogue. Only the companion's index builder
// under `server/` may call it; devices load one category at a time. Defining the method (in an
// interface, a class or an object literal) is allowed everywhere: only reading it is banned.
import { relative, sep } from 'node:path';
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule, keyName, propertyName } from './create-rule.ts';

const METHOD = 'listAllItems';

/** True for files under the repository's top-level `server/` folder. */
function isServerFile(cwd: string, filename: string): boolean {
  return relative(cwd, filename).split(sep).join('/').startsWith('server/');
}

/** `this.listAllItems = …` defines the member; it doesn't call it. */
function isAssignmentTarget(node: TSESTree.MemberExpression): boolean {
  return node.parent.type === AST_NODE_TYPES.AssignmentExpression && node.parent.left === node;
}

export const noListAllItemsOnDevice = createRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow listAllItems() outside server/ (no full catalogue on a device)',
    },
    schema: [],
    messages: {
      device:
        '`listAllItems` is for the companion under server/ only (ADR-0004 §5). On a device, load one category with `listItems`.',
    },
  },
  defaultOptions: [],
  create(context) {
    if (isServerFile(context.cwd, context.filename)) return {};
    return {
      // provider.listAllItems(…), provider?.listAllItems?.(…), provider['listAllItems'], const f = p.listAllItems
      MemberExpression(node) {
        if (propertyName(node) === METHOD && !isAssignmentTarget(node)) {
          context.report({ node: node.property, messageId: 'device' });
        }
      },
      // const { listAllItems } = provider;  function f({ listAllItems }: SourceProvider) {}
      'ObjectPattern > Property'(node: TSESTree.Property) {
        if (keyName(node) === METHOD) context.report({ node: node.key, messageId: 'device' });
      },
    };
  },
});
