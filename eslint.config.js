// @ts-check
const eslint = require('@eslint/js');
const angular = require('angular-eslint');
const tailwind = require('eslint-plugin-better-tailwindcss');
const prettier = require('eslint-plugin-prettier');
const { defineConfig, globalIgnores } = require('eslint/config');
const tseslint = require('typescript-eslint');
const quotedAttributes = require('./scripts/quoted-attributes.cjs');

const testFiles = ['**/*.{spec,test}.*', '**/{test,tests,__tests__}/**'];

module.exports = defineConfig([
  globalIgnores(['.angular/**', 'coverage/**', 'dist/**', 'out-tsc/**', 'tmp/**']),

  {
    files: ['**/*.{ts,js,mjs,cjs}'],
    rules: {
      'padding-line-between-statements': [
        'error',
        { blankLine: 'never', prev: ['import', 'cjs-import'], next: ['import', 'cjs-import'] },
        // ESLint also matches expressions starting with import(), which run at call time.
        { blankLine: 'any', prev: 'expression', next: '*' },
        { blankLine: 'any', prev: '*', next: 'expression' },
      ],
    },
  },

  {
    files: ['**/*.{ts,js,mjs,cjs}'],
    ignores: testFiles,
    plugins: { prettier },
    rules: { 'prettier/prettier': 'error' },
  },

  {
    files: testFiles.map((pattern) => [pattern, '**/*.{js,cjs,mjs}']),
    extends: [eslint.configs.recommended],
    languageOptions: {
      globals: { process: 'readonly', URL: 'readonly' },
    },
  },

  {
    files: ['**/*.ts', '**/*.html'],
    extends: [tailwind.configs.correctness],
    settings: {
      'better-tailwindcss': {
        cwd: __dirname,
        entryPoint: 'src/tailwind.css',
      },
    },
    rules: {
      // Component SCSS classes are defined outside the Tailwind entry point.
      'better-tailwindcss/no-unknown-classes': 'off',
    },
  },

  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          prefix: 'app',
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'app',
          style: 'kebab-case',
        },
      ],
    },
  },

  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    plugins: { local: { rules: { 'quoted-attributes': quotedAttributes } } },
    rules: { 'local/quoted-attributes': 'error' },
  },
]);
