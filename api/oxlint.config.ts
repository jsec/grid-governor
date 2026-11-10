import node from '@jarsec/oxlint-config/lint/node';
import { defineConfig } from 'oxlint';

import root from '../oxlint.config.ts';

export default defineConfig({
    ...root,
    extends: [node],
    overrides: [
        {
            files: ['**/*.test.*', '**/*.spec.*'],
            plugins: ['vitest'],
            rules: {
                'vitest/prefer-lowercase-title': ['error', { ignore: ['describe'] }],
            },
        },
    ],
});
