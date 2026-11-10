import node from '@jarsec/oxlint-config/lint/node';
import { defineConfig } from 'oxlint';

export default defineConfig({
    extends: [node],
    options: { typeAware: false },
    rules: {
        'curly': ['error', 'all'],
        'import/consistent-type-specifier-style': 'off',
        'import/no-duplicates': ['error', { preferInline: true }],
        'typescript/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    },
});
