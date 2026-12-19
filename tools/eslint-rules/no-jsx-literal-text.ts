// salon/no-jsx-literal-text (PRD US-61 AC1 / I18N-01, docs/04 §1.7).
// Interface text comes from the en/fr catalogues, never from literals in JSX. Flagged: JSX text
// with a letter in it, string or template literals rendered as children, and literal values of the
// props that screen readers or users read (aria-label, title, alt, placeholder, …). Text without a
// letter (`·`, `/`, `–`, digits) is allowed, so is provider text from an expression (`{item.title}`).
import { AST_NODE_TYPES, type TSESTree } from '@typescript-eslint/utils';
import { createRule } from './create-rule.ts';

const DEFAULT_TEXT_ATTRIBUTES: readonly string[] = [
  'aria-label',
  'aria-description',
  'aria-placeholder',
  'aria-roledescription',
  'aria-valuetext',
  'alt',
  'label',
  'placeholder',
  'title',
];

const LETTER = /\p{L}/u;

type Options = [{ attributes?: readonly string[] }];

function attributeName(node: TSESTree.JSXAttribute): string {
  return node.name.type === AST_NODE_TYPES.JSXIdentifier
    ? node.name.name
    : `${node.name.namespace.name}:${node.name.name.name}`;
}

export const noJsxLiteralText = createRule<Options, 'text' | 'attribute'>({
  meta: {
    type: 'problem',
    docs: { description: 'Disallow hard-coded interface text in JSX (use the i18n catalogue)' },
    schema: [
      {
        type: 'object',
        properties: { attributes: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    messages: {
      text: 'Interface text must come from the i18n catalogue, not a literal in JSX (US-61 AC1).',
      attribute:
        'The `{{name}}` text must come from the i18n catalogue, not a literal (US-61 AC1).',
    },
  },
  defaultOptions: [{ attributes: DEFAULT_TEXT_ATTRIBUTES }],
  create(context, [options]) {
    const attributes = new Set(options.attributes ?? DEFAULT_TEXT_ATTRIBUTES);

    /** Literal text with a letter, also inside `a ? 'x' : 'y'` and `a || 'x'`. */
    function literalsIn(node: TSESTree.Node): TSESTree.Node[] {
      switch (node.type) {
        case AST_NODE_TYPES.Literal:
          return typeof node.value === 'string' && LETTER.test(node.value) ? [node] : [];
        case AST_NODE_TYPES.TemplateLiteral:
          return node.quasis.some((quasi) => LETTER.test(quasi.value.cooked ?? quasi.value.raw))
            ? [node]
            : [];
        case AST_NODE_TYPES.ConditionalExpression:
          return [...literalsIn(node.consequent), ...literalsIn(node.alternate)];
        case AST_NODE_TYPES.LogicalExpression:
          return [...literalsIn(node.left), ...literalsIn(node.right)];
        case AST_NODE_TYPES.TSAsExpression:
        case AST_NODE_TYPES.TSSatisfiesExpression:
          return literalsIn(node.expression);
        default:
          return [];
      }
    }

    return {
      JSXText(node) {
        if (LETTER.test(node.value)) context.report({ node, messageId: 'text' });
      },
      JSXExpressionContainer(node) {
        const parent = node.parent.type;
        if (parent !== AST_NODE_TYPES.JSXElement && parent !== AST_NODE_TYPES.JSXFragment) return; // props: see JSXAttribute
        if (node.expression.type === AST_NODE_TYPES.JSXEmptyExpression) return;
        for (const literal of literalsIn(node.expression)) {
          context.report({ node: literal, messageId: 'text' });
        }
      },
      JSXAttribute(node) {
        const name = attributeName(node);
        if (!attributes.has(name) || node.value === null) return;
        const value = node.value;
        const literals =
          value.type === AST_NODE_TYPES.Literal
            ? literalsIn(value)
            : value.type === AST_NODE_TYPES.JSXExpressionContainer &&
                value.expression.type !== AST_NODE_TYPES.JSXEmptyExpression
              ? literalsIn(value.expression)
              : [];
        for (const literal of literals) {
          context.report({ node: literal, messageId: 'attribute', data: { name } });
        }
      },
    };
  },
});
