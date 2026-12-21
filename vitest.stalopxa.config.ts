/// <reference types="vitest/globals" />
// Acceptance run against the real Stalopxasine lab project (not part of `npm test`).
// See test/e2e-stalopxa/harness.ts.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    globalSetup: ['test/e2e-stalopxa/global-setup.ts'],
    include: ['test/e2e-stalopxa/**/*.e2e.ts'],
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 240_000,
    hookTimeout: 240_000,
    reporters: ['verbose'],
  },
});
