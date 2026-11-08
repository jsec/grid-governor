import react from '@jarsec/oxlint-config/lint/react';
import { defineConfig } from 'oxlint';

export default defineConfig({
    extends: [react],
    ignorePatterns: ['dist', 'src/routeTree.gen.ts'],
    rules: {
        curly: ['error', 'all'],
    },
});
