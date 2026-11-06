import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import vue from 'eslint-plugin-vue'

export default [
  { ignores: ['.nuxt/**', '.output/**', 'node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...vue.configs['flat/essential'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.vue'] } }
  },
  {
    files: ['**/*.{ts,vue}'],
    rules: {
      // Nuxt auto-imports and runtime macros are resolved by Nuxt's generated types.
      'no-undef': 'off',
      '@typescript-eslint/no-explicit-any': 'off'
    }
  },
  {
    // Nuxt's file-based routes and layouts intentionally use single-word filenames.
    files: ['app/pages/**/*.vue', 'app/layouts/**/*.vue'],
    rules: { 'vue/multi-word-component-names': 'off' }
  },
  {
    // The control-character range is intentional input validation.
    files: ['server/api/search.get.ts'],
    rules: { 'no-control-regex': 'off' }
  }
]
