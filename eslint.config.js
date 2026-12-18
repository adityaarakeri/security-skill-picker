import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'brag-output*/', '.agents/', '.claude/', 'node_modules/', 'test/fixtures/'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_' }] },
  },
];
