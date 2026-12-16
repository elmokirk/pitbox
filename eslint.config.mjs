import js from '@eslint/js';
import { stripTypeScriptTypes } from 'node:module';
import { rules } from './tests/eslint/fs-rules.mjs';

const productFiles = ['{scripts,ui/server,plugins}/**/*.{js,mjs,cjs,ts}'];

export default [
  {
    ignores: ['node_modules/**', 'ui/.output/**', 'ui/.nuxt/**', 'ingest/**', 'skills/**', 'private/**', 'registry/**', 'dist/**']
  },
  { ...js.configs.recommended, ignores: ['**/*.ts'] },
  {
    files: ['scripts/**/*.mjs', 'tests/**/*.mjs', 'plugins/**/*.mjs', 'plugins/**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        process: 'readonly',
        console: 'readonly',
        Buffer: 'readonly',
        URL: 'readonly',
        fetch: 'readonly',
        structuredClone: 'readonly'
      }
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-control-regex': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-prototype-builtins': 'off',
      'no-async-promise-executor': 'off',
      'no-constant-condition': ['error', { checkLoops: false }],
      'no-useless-assignment': 'off'
    }
  },
  {
    files: ['{scripts,ui/server,plugins}/**/*.ts'],
    // Strip mode preserves source coordinates for the filesystem diagnostics.
    processor: {
      preprocess: source => [stripTypeScriptTypes(source)],
      postprocess: ([messages]) => messages,
    },
  },
  {
    files: ['ui/server/**/*.ts'],
    // The UI's own lint config checks these directives with its TypeScript rules enabled.
    linterOptions: { reportUnusedDisableDirectives: 'off' },
  },
  {
    files: productFiles,
    ignores: ['scripts/lib/fs-safe.mjs'],
    plugins: { pitbox: { rules } },
    rules: { 'pitbox/use-fs-safe': 'error', 'pitbox/no-fs-reexport': 'error' },
  },
  {
    files: ['scripts/{commands,lib}/**/*.{js,mjs,cjs,ts}'],
    // These two modules implement the filesystem and backed-delete boundaries.
    ignores: ['scripts/lib/fs-safe.mjs', 'scripts/lib/safe-delete.mjs'],
    rules: { 'pitbox/use-safe-delete': 'error' },
  },
];
