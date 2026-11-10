import node from '@jarsec/oxlint-config/lint/node';
import { defineConfig } from 'oxlint';

import root from '../oxlint.config.ts';

export default defineConfig({
    ...root,
    extends: [node],
    ignorePatterns: ['src/db/types.ts'],
    rules: {
        ...root.rules,
        'no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
});
