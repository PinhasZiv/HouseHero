// Lint rules for the app, its tests and the shared Supabase function code.
// Three plugins and no style rules: TypeScript's own recommended checks,
// the rules of hooks (the code already carries exhaustive-deps exceptions,
// which only mean something once a linter reads them), and accessibility
// checks for JSX - the app is used one-handed, often with a screen reader's
// help, in two directions.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import globals from 'globals'

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'coverage', 'playwright-report', 'test-results', 'public/sw.js'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      // Every sheet closes on a tap outside it; the keyboard path is Escape,
      // which useDialog handles for the whole dialog, so the backdrop's
      // click is a mouse convenience, not the only way out.
      'jsx-a11y/click-events-have-key-events': 'off',
      'jsx-a11y/no-static-element-interactions': 'off',
      'jsx-a11y/no-noninteractive-element-interactions': 'off',
      // Scrollable lists take tabIndex={0} on purpose, so a keyboard can
      // scroll them (axe's scrollable-region-focusable asks for exactly that).
      'jsx-a11y/no-noninteractive-tabindex': 'off',
      // Focus moves into a sheet's first field when it opens, which is what
      // a dialog should do.
      'jsx-a11y/no-autofocus': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
)
