// dependency-cruiser: the module rules of docs/03 §3.1 and docs/04 §1.7 (gate G4; FND-04).
// Paths are relative to the repository root. Tests may use fixtures; nothing else may.
const TESTS = ['\\.test\\.tsx?$', '\\.spec\\.ts$'];
const CORE = '^packages/core/';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'No import cycles (04 §1.7).',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      comment: 'Every import resolves. A package not in the importer’s dependencies does not.',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'domain-imports-nothing',
      severity: 'error',
      comment: '03 §3.1 rule 1: core/domain holds pure types and rules and imports nothing else.',
      from: { path: '^packages/core/src/domain/', pathNot: TESTS },
      to: { pathNot: '^packages/core/src/domain/' },
    },
    {
      name: 'core-no-ui-platform-or-framework',
      severity: 'error',
      comment:
        '03 §3.1 rule 2: the core runs in the main thread, the worker and Node: no focus, ui, platform-*, Preact.',
      from: { path: CORE },
      to: { path: ['^packages/(focus|ui|platform-[^/]+)/', 'node_modules/(preact|@preact)/'] },
    },
    {
      name: 'core-no-node-builtins',
      severity: 'error',
      comment: '03 §3.1 rule 2, 04 §1.7: no Node built-ins in the core (tests may use them).',
      from: { path: CORE, pathNot: TESTS },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'core-layers',
      severity: 'error',
      comment:
        '03 §3.1 diagram: sources sit below data, data below app; the worker and rpc wire them.',
      from: { path: '^packages/core/src/sources/' },
      to: { path: '^packages/core/src/(data|app|worker|rpc)/' },
    },
    {
      name: 'core-data-below-app',
      severity: 'error',
      comment: '03 §3.1 diagram: data never imports app or the worker entry.',
      from: { path: '^packages/core/src/data/' },
      to: { path: '^packages/core/src/(app|worker)/' },
    },
    {
      name: 'focus-below-ui',
      severity: 'error',
      comment:
        '03 §3.1 diagram: focus uses ports only; it never reaches up into ui or the core services.',
      from: { path: '^packages/focus/' },
      to: { path: ['^packages/ui/', '^packages/core/src/(sources|data|app|worker|rpc)/'] },
    },
    {
      name: 'ui-uses-services-only',
      severity: 'error',
      comment:
        '03 §3.1 rule 3: ui and features talk to services and stores; never sources, data, the worker RPC and entry (rpc, worker: the composition root wires them) or a platform adapter.',
      from: { path: '^packages/ui/' },
      to: {
        path: ['^packages/core/src/(sources|data|rpc|worker)/', '^packages/platform-[^/]+/'],
      },
    },
    {
      name: 'only-roots-import-platform',
      severity: 'error',
      comment: '03 §3.1 rule 4: only apps/* and server/*/src/main.ts import platform-* adapters.',
      from: {
        pathNot: ['^apps/', '^server/[^/]+/src/main\\.ts$', '^packages/platform-[^/]+/'],
      },
      to: { path: '^packages/platform-[^/]+/' },
    },
    {
      name: 'fixtures-in-tests-only',
      severity: 'error',
      comment: '04 §1.7: nothing outside the test packages and test files imports test-fixtures.',
      // tools/android-measure: AND-00's throwaway branch only, its app carries the mock's answers.
      from: { pathNot: ['^packages/test-fixtures/', '^e2e/', '^tools/android-measure/', ...TESTS] },
      to: { path: '^packages/test-fixtures/' },
    },
    {
      name: 'server-no-ui',
      severity: 'error',
      comment: '04 §1.7: server/ may import the core, not the UI.',
      from: { path: '^server/' },
      to: { path: '^packages/(ui|focus)/' },
    },
    {
      name: 'gate0-probe-imports-nothing',
      severity: 'error',
      comment:
        '04 §1.7: the hand-written G0a probe imports nothing from the workspace or npm (Node built-ins only).',
      from: { path: '^tools/gate0-probe/' },
      to: { pathNot: '^tools/gate0-probe/', dependencyTypesNot: ['core'] },
    },
    {
      name: 'nothing-imports-gate0-probe',
      severity: 'error',
      comment: 'The probe stands alone in both directions.',
      from: { pathNot: '^tools/gate0-probe/' },
      to: { path: '^tools/gate0-probe/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: ['^tools/gate0-probe/vendor/', '^tools/eslint-rules/fixtures/'] },
    // Type-only imports count: a layer may not lean on another layer's types either.
    tsPreCompilationDeps: true,
    combinedDependencies: false,
    moduleSystems: ['es6', 'cjs'],
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.d.ts', '.json'],
      mainFields: ['module', 'main', 'types', 'typings'],
    },
    skipAnalysisNotInRules: true,
  },
};
