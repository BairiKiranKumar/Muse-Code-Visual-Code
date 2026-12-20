'use strict';
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  {
    ignores: ['node_modules/**', 'media/dist/**', 'vendor/**', 'dist/**', '.vscode-test/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  {
    files: [
      'test/**/*.js',
      'scripts/split-f2.js',
      'scripts/gen-*.js',
      'src/chat/attachments.js',
      'src/chat/events.js',
      'src/chat/history.js',
      'src/chat/messages.js',
      'src/chat/modes.js',
      'src/chat/review.js',
      'src/chat/rewind.js',
      'src/chat/session.js',
      'src/chat/webview.js',
      'src/host/{process,review-setup,trust,usage}.js',
    ],
    rules: {
      'no-unused-vars': 'off',
      'no-regex-spaces': 'off',
      'no-useless-assignment': 'off',
    },
  },
  {
    files: ['src/shared/format.js', 'src/security/trust-scan.js', 'webview/markdown.js'],
    rules: { 'no-useless-assignment': 'off', 'no-control-regex': 'off' },
  },
  {
    files: ['src/chat/controller.js'],
    rules: { 'no-unused-vars': ['error', { varsIgnorePattern: '^approvalHandler$' }] },
  },
  {
    files: ['hook/review-hook.js'],
    rules: { 'no-useless-assignment': 'off' },
  },
  {
    files: ['test/integration/panel/panel.test.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
];