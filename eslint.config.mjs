// Lint: mistakes, not style. Undefined names and unused variables (a
// field left out on purpose with `...rest` is fine). Run: npm run lint.
import globals from 'globals'

// The browser's own replaceChildren() and append() write a null as the word
// “null” (our el() leaves it out): '' there, or a filtered list.
const PUT = 'CallExpression[callee.property.name=/^(replaceChildren|append|prepend|before|after)$/]'
const NULL = { message: 'This would show the word “null”. Use an empty string.' }

export default [
  { ignores: ['site/out/**', '**/node_modules/**', '**/dist/**', '**/release/**', 'apps/desktop/src/*.bundle.js', 'apps/desktop/src/{ocr,pdf,speech}/**'] },
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-restricted-syntax': ['error', { selector: `${PUT} > ConditionalExpression.arguments > Literal[value=null]`, ...NULL }, { selector: `${PUT} > ConditionalExpression.arguments > ConditionalExpression > Literal[value=null]`, ...NULL }, { selector: `${PUT} > SpreadElement.arguments > ArrayExpression > ConditionalExpression > Literal[value=null]`, ...NULL }],
      'no-undef': 'error',
      'no-dupe-class-members': 'error',
      'no-unused-vars': ['error', { args: 'none', ignoreRestSiblings: true }]
    }
  }
]
