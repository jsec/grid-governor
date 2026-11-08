import fmt from '@jarsec/oxlint-config/fmt';
import { defineConfig } from 'oxfmt';

export default defineConfig({
    ...fmt,
    ignorePatterns: ['dist', 'src/routeTree.gen.ts'],
});
