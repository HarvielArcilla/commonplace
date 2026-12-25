// Lint: mistakes, not style. Undefined names and unused variables (a
// field left out on purpose with `...rest` is fine). Run: npm run lint.
import globals from 'globals'

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/release/**', 'apps/desktop/src/*.bundle.js', 'apps/desktop/src/{ocr,pdf,speech}/**'] },
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-undef': 'error',
      'no-dupe-class-members': 'error',
      'no-unused-vars': ['error', { args: 'none', ignoreRestSiblings: true }]
    }
  }
]
