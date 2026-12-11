import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Each PGlite database takes a second or more to boot, and several test files boot
    // them in parallel, so the 5s default is too tight on a cold start.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
