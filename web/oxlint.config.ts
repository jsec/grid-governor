import react from '@jarsec/oxlint-config/lint/react';
import { defineConfig } from 'oxlint';

import root from '../oxlint.config.ts';

export default defineConfig({
    ...root,
    extends: [react],
    ignorePatterns: ['dist', 'src/routeTree.gen.ts'],
});
