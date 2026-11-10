import { defineConfig } from 'oxlint';

export default defineConfig({
    options: { typeAware: false },
    rules: {
        'curly': ['error', 'all'],
        'import/consistent-type-specifier-style': 'off',
        'import/no-duplicates': ['error', { preferInline: true }],
        'typescript/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    },
});
