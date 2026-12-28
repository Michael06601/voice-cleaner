import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the built app also works from a sub-folder.
  base: './',
  worker: { format: 'es' },
  test: { include: ['test/**/*.test.ts'], testTimeout: 60_000 },
});
