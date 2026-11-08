import node from '@jarsec/oxlint-config/lint/node';
import { defineConfig } from 'oxlint';

export default defineConfig({
    extends: [node],
    ignorePatterns: ['src/db/types.ts'],
    rules: {
        'curly': ['error', 'all'],
        'no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
});
