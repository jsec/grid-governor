import node from '@jarsec/oxlint-config/lint/node';
import { defineConfig } from 'oxlint';

export default defineConfig({
    extends: [node],
    rules: {
        curly: ['error', 'all'],
    },
});
