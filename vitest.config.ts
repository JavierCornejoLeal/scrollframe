import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Tests run against sources, so no build step is needed first.
    alias: { "@scrollframe/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)) },
  },
  test: {
    include: ["packages/*/test/**/*.test.ts", "packages/*/test/**/*.test.tsx"],
    coverage: {
      provider: "v8",
      // Listing sources (not just imported ones) reports untested files at 0%.
      include: ["packages/*/src/**/*.{ts,tsx}"],
      reporter: ["text", "html"],
      // Floors sit at the measured baseline (whole percent) so coverage cannot regress.
      thresholds: { lines: 98, statements: 98, branches: 93, functions: 99 },
    },
  },
});
