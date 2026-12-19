// salon/no-raw-stream-url-log (03 §4.5 "Never stored", §6.6; AGENTS.md rule 12; docs/04 §1.7).
// `PlaybackSource.url` is the provider's original stream URL, with the account's credentials in its
// path. It lives only in the PlaybackController's memory for the current attempt: never in a log
// line, storage, a cookie, the URL hash or history state. Passing the whole PlaybackSource counts.
// A value read or made from the URL counts too (`src.url.slice(0, 20)`, `src.url.split('/')[3]`,
// `new URL(src.url).pathname`): the credentials survive trimming and splitting. Only a number or
// a boolean read from it (`src.url.length`, `u.startsWith('http:')`) is let through, and only
// with types. With type information (the normal, typed lint) PlaybackSource and the sinks are
// found by type; without it, by the usual variable names.
import { AST_NODE_TYPES, ASTUtils, ESLintUtils, type TSESTree } from '@typescript-eslint/utils';
import ts from 'typescript';
import { createRule, keyName, memberPath, propertyName } from './create-rule.ts';

const isSourceType = (name: string): boolean => name === 'PlaybackSource';
const isLoggerType = (name: string): boolean => name === 'Console' || /Logger$/.test(name);
const isStorageType = (name: string): boolean =>
  ['Db', 'DbTx', 'Storage', 'IDBObjectStore', 'SecretStore'].includes(name);

const LOG_METHODS = new Set(['debug', 'info', 'warn', 'error', 'log', 'trace']);
const LOGGER_NAME = /^(log|logger|console)$|Logger$/;
const STORAGE_METHODS = new Set(['put', 'add', 'set', 'setItem']);
const STORAGE_NAME = /^(db|tx|objectStore|localStorage|sessionStorage)$/;
const HISTORY_METHODS = new Set(['pushState', 'replaceState']);
const ASSIGNED_SINKS = new Set(['document.cookie', 'location.hash']);
const GLOBAL_OBJECTS = new Set(['window', 'self', 'globalThis']);
/** Without type information: names that usually hold a PlaybackSource. */
const SOURCE_NAME = /^(src|source|stream)$|Source$/;
/** Types that cannot carry the URL's text. */
const SCALAR =
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.Void |
  ts.TypeFlags.Undefined |
  ts.TypeFlags.Null;

/** True when the type, a union or intersection member, an alias argument or an array element is named so. */
function matchesType(
  type: ts.Type,
  isName: (name: string) => boolean,
  checker: ts.TypeChecker,
  seen = new Set<ts.Type>(),
): boolean {
  if (seen.has(type)) return false;
  seen.add(type);
  for (const symbol of [type.aliasSymbol, type.getSymbol()]) {
    if (symbol !== undefined && isName(symbol.getName())) return true;
  }
  const parts: readonly ts.Type[] = [
    ...(type.isUnionOrIntersection() ? type.types : []),
    ...(type.aliasTypeArguments ?? []),
    // The cast is safe: isArrayType() has just said it is a reference to Array<T>.
    ...(checker.isArrayType(type) ? checker.getTypeArguments(type as ts.TypeReference) : []),
  ];
  return parts.some((part) => matchesType(part, isName, checker, seen));
}

function isNode(value: unknown): value is TSESTree.Node {
  return (
    typeof value === 'object' && value !== null && typeof Reflect.get(value, 'type') === 'string'
  );
}

function lastName(node: TSESTree.Node): string | null {
  if (node.type === AST_NODE_TYPES.Identifier) return node.name;
  if (node.type === AST_NODE_TYPES.MemberExpression) return propertyName(node);
  return null;
}

export const noRawStreamUrlLog = createRule({
  meta: {
    type: 'problem',
    docs: { description: 'Disallow passing PlaybackSource.url to the logger or to storage' },
    schema: [],
    messages: {
      leak: 'Never pass a stream URL (`PlaybackSource.url`) or a whole PlaybackSource to {{sink}}: it carries the account credentials (03 §4.5, §6.6). Use the item kind and id instead.',
    },
  },
  defaultOptions: [],
  create(context) {
    const services = ESLintUtils.getParserServices(context, true);
    const checker = services.program?.getTypeChecker() ?? null;
    const { sourceCode } = context;

    /** null: no type information (or `any`), so the caller falls back to names. */
    function hasType(node: TSESTree.Node, isName: (name: string) => boolean): boolean | null {
      if (checker === null || services.program === null) return null;
      const type = services.getTypeAtLocation(node);
      if ((type.flags & ts.TypeFlags.Any) !== 0) return null;
      return matchesType(type, isName, checker);
    }

    function isSourceObject(node: TSESTree.Node): boolean {
      const byType = hasType(node, isSourceType);
      if (byType !== null) return byType;
      const name = lastName(node);
      return name !== null && SOURCE_NAME.test(name);
    }

    /** With types: a number or a boolean (`src.url.length`, `u.startsWith('http:')`). */
    function isScalar(node: TSESTree.Node): boolean {
      if (services.program === null) return false;
      const type = services.getTypeAtLocation(node);
      return (type.isUnion() ? type.types : [type]).every((part) => (part.flags & SCALAR) !== 0);
    }

    /**
     * `src.url`; a value read or made from it: `src.url.slice(0, 20)`, `src.url?.split('/')[3]`,
     * `new URL(src.url).pathname`; or a variable holding one of those: `const u = src.url`,
     * `const { url } = src`, `({ url }: PlaybackSource)`.
     */
    function isStreamUrl(node: TSESTree.Node, depth = 0): boolean {
      switch (node.type) {
        case AST_NODE_TYPES.MemberExpression:
          return (
            (propertyName(node) === 'url' && isSourceObject(node.object)) ||
            isStreamUrl(node.object, depth)
          );
        case AST_NODE_TYPES.CallExpression:
          return isStreamUrl(node.callee, depth);
        case AST_NODE_TYPES.ChainExpression:
        case AST_NODE_TYPES.TSNonNullExpression:
          return isStreamUrl(node.expression, depth);
        case AST_NODE_TYPES.NewExpression: {
          const [input] = node.arguments;
          return (
            lastName(node.callee) === 'URL' && input !== undefined && isStreamUrl(input, depth)
          );
        }
        case AST_NODE_TYPES.Identifier:
          return holdsStreamUrl(node, depth);
        default:
          return false;
      }
    }

    function holdsStreamUrl(node: TSESTree.Identifier, depth: number): boolean {
      if (depth > 4) return false; // `const a = b; const b = a;` doesn't run, but it parses
      const definition = ASTUtils.findVariable(sourceCode.getScope(node), node)?.defs[0];
      if (definition === undefined) return false;
      const declarator = definition.node;
      if (
        declarator.type === AST_NODE_TYPES.VariableDeclarator &&
        declarator.id === definition.name
      ) {
        return declarator.init !== null && isStreamUrl(declarator.init, depth + 1);
      }
      let binding: TSESTree.Node = definition.name;
      if (binding.parent?.type === AST_NODE_TYPES.AssignmentPattern) binding = binding.parent; // { url = '' }
      const property = binding.parent;
      if (property?.type !== AST_NODE_TYPES.Property || keyName(property) !== 'url') return false;
      const pattern = property.parent;
      if (pattern.type !== AST_NODE_TYPES.ObjectPattern) return false;
      const holder = pattern.parent;
      const from =
        holder.type === AST_NODE_TYPES.VariableDeclarator && holder.init !== null
          ? holder.init
          : pattern;
      return isSourceObject(from);
    }

    /** The first stream URL or whole PlaybackSource inside an argument, or null. */
    function findLeak(node: TSESTree.Node): TSESTree.Node | null {
      switch (node.type) {
        case AST_NODE_TYPES.ArrowFunctionExpression:
        case AST_NODE_TYPES.FunctionExpression:
          return null; // a callback is not the logged value
        case AST_NODE_TYPES.Identifier:
        case AST_NODE_TYPES.MemberExpression:
          // Only the source itself or its URL: `src.mode` and `src.container` are fine.
          if (hasType(node, isSourceType) === true) return node;
          return isStreamUrl(node) && !isScalar(node) ? node : null;
        case AST_NODE_TYPES.CallExpression:
        case AST_NODE_TYPES.NewExpression:
          // Made from the URL: judge the result, not its callee (`src.url.startsWith` is a function).
          if (isStreamUrl(node)) return isScalar(node) ? null : node;
          break; // otherwise look at its arguments: `String(src.url)`
        case AST_NODE_TYPES.Property:
          return (node.computed ? findLeak(node.key) : null) ?? findLeak(node.value);
        default:
          break;
      }
      if (hasType(node, isSourceType) === true) return node; // e.g. a call that returns one
      for (const key of sourceCode.visitorKeys[node.type] ?? []) {
        const value: unknown = Reflect.get(node, key);
        for (const child of Array.isArray(value) ? value : [value]) {
          const leak = isNode(child) ? findLeak(child) : null;
          if (leak !== null) return leak;
        }
      }
      return null;
    }

    /** What the call writes to, or null when it is not a log or storage sink. */
    function sinkOf(receiver: TSESTree.Node, method: string): string | null {
      const name = lastName(receiver);
      const named = (pattern: RegExp): boolean => name !== null && pattern.test(name);
      if (
        LOG_METHODS.has(method) &&
        (hasType(receiver, isLoggerType) === true || named(LOGGER_NAME))
      ) {
        return 'the logger';
      }
      if (
        STORAGE_METHODS.has(method) &&
        (hasType(receiver, isStorageType) === true || named(STORAGE_NAME))
      ) {
        return 'storage';
      }
      if (HISTORY_METHODS.has(method) && name === 'history') return 'history state';
      return null;
    }

    function check(value: TSESTree.Node, sink: string): void {
      const leak = findLeak(value);
      if (leak !== null) context.report({ node: leak, messageId: 'leak', data: { sink } });
    }

    return {
      CallExpression(node) {
        const callee =
          node.callee.type === AST_NODE_TYPES.ChainExpression
            ? node.callee.expression
            : node.callee;
        if (callee.type !== AST_NODE_TYPES.MemberExpression) return;
        const method = propertyName(callee);
        const sink = method === null ? null : sinkOf(callee.object, method);
        if (sink !== null) for (const argument of node.arguments) check(argument, sink);
      },
      // document.cookie = …; location.hash = …
      AssignmentExpression(node) {
        const path = memberPath(node.left)?.filter((part) => !GLOBAL_OBJECTS.has(part));
        if (path !== undefined && ASSIGNED_SINKS.has(path.join('.'))) {
          check(node.right, `\`${path.join('.')}\``);
        }
      },
    };
  },
});
