// Stylelint (docs/04 §1.6 "CSS 1" and "CSS 2", §3.2; ADR-0013 §3; PRD US-61 AC5; FND-04).
// Chromium 79 has the logical longhands (margin-inline-start, …) but not the shorthands, inset-*,
// logical corner radii or logical keywords for float/clear, so this config asks for logical CSS and
// bans the parts the TVs can't apply. Lightning CSS lowers nesting and the like at build time.
import stylelint from 'stylelint';
import unsupportedFeatures from 'stylelint-no-unsupported-browser-features';

const UNSUPPORTED = unsupportedFeatures.ruleName;

// The published rule gives every finding the same severity. 04 §1.6 (CSS 2) wants flexbox `gap` as
// an error and the other findings as warnings, so this wrapper runs the rule unchanged and then
// raises only the flexbox-gap findings. (Grid `gap` is not reported: doiuse checks for display: flex.)
const unsupportedWithFlexGapError = stylelint.createPlugin(UNSUPPORTED, (on, options, context) => {
  const check = unsupportedFeatures.rule(on, options, context);
  return async (root, result) => {
    await check(root, result);
    for (const message of result.messages) {
      if (message.rule === UNSUPPORTED && message.text.includes('"flexbox-gap"')) {
        message.severity = 'error';
      }
    }
  };
});

const NOT_IN_CHROMIUM_79 = 'is not available in Chromium 79 (ADR-0013); see docs/04 §1.6';

/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard'],
  plugins: ['stylelint-plugin-logical-css', unsupportedWithFlexGapError],
  ignoreFiles: [
    '**/node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    'tools/gate0-probe/**',
    '.claude/**',
  ],
  rules: {
    // Logical properties and keywords (US-61 AC5). Ignored: `top`, `bottom` and `overflow-x/y`,
    // whose meaning doesn't change with the text direction. `left`/`right` stay flagged: the few
    // positioned elements use them with a [dir="rtl"] override and a disable comment with the reason.
    'logical-css/require-logical-properties': [
      true,
      { ignore: ['top', 'bottom', 'overflow-x', 'overflow-y'] },
    ],
    'logical-css/require-logical-keywords': [
      true,
      { ignore: ['caption-side', 'offset-anchor', 'offset-position'] },
    ],
    // vi/vb units need Chromium 108; TV mode sizes the root font from vw (UX-2).
    'logical-css/require-logical-units': null,

    // The logical shorthands and the other logical forms Chromium 79 lacks (04 §1.6 CSS 1).
    'property-disallowed-list': [
      [
        /^(margin|padding|border)-(inline|block)$/,
        /^border-(inline|block)-(color|style|width)$/,
        /^inset(-|$)/,
        /^border-(start|end)-(start|end)-radius$/,
        /^overflow-(inline|block)$/,
        'aspect-ratio',
      ],
      { message: (property) => `"${property}" ${NOT_IN_CHROMIUM_79}` },
    ],
    // stylelint-config-standard asks for a shorthand when both longhands are set; the logical
    // shorthands are banned above, so both longhands stay (found by FND-07's first stylesheet).
    'declaration-block-no-redundant-longhand-properties': [
      true,
      {
        ignoreShorthands: [
          /^(margin|padding|border)-(inline|block)(-(color|style|width))?$/,
          /^inset(-(inline|block))?$/,
        ],
      },
    ],
    'declaration-property-value-disallowed-list': [
      { float: [/^inline-/], clear: [/^inline-/], resize: ['block', 'inline'] },
      { message: (property, value) => `"${property}: ${value}" ${NOT_IN_CHROMIUM_79}` },
    ],
    'selector-pseudo-class-disallowed-list': [
      ['focus-visible', 'is', 'where'],
      { message: (pseudo) => `":${pseudo}" ${NOT_IN_CHROMIUM_79}; use a focus-ring class` },
    ],
    'at-rule-disallowed-list': [
      ['layer', 'container'],
      { message: (name) => `"@${name}" ${NOT_IN_CHROMIUM_79}` },
    ],
    // UX §2.9: no filters on TV styles (the TV GPUs are slow).
    'rule-selector-property-disallowed-list': {
      '/\\[data-ui=["\']?tv/': ['filter', 'backdrop-filter'],
    },

    // 04 §3.2: no !important; no raw colours outside tokens.css; CSS Module classes in camelCase.
    'declaration-no-important': true,
    'color-no-hex': true,
    'selector-class-pattern': [
      /^[a-z][a-zA-Z0-9]*$/,
      { message: (selector) => `Class "${selector}" should be camelCase (04 §7.3)` },
    ],

    // Everything else the compatibility data knows about is a warning; flexbox gap is an error
    // (see the wrapper above). Partial support is not reported: it flagged every logical longhand.
    [UNSUPPORTED]: [true, { severity: 'warning', ignorePartialSupport: true }],
  },
  overrides: [{ files: ['**/tokens.css'], rules: { 'color-no-hex': null } }],
};
