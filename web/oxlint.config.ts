import react from '@jarsec/oxlint-config/lint/react';
import { defineConfig } from 'oxlint';

export default defineConfig({
    extends: [react],
    ignorePatterns: ['dist', 'src/routeTree.gen.ts'],
    options: { typeAware: false },
    rules: {
        'curly': ['error', 'all'],
        'import/consistent-type-specifier-style': 'off',
        'import/no-duplicates': ['error', { preferInline: true }],
        'typescript/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    },
});
