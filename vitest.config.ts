import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const source = (file: string) => fileURLToPath(new URL(`./packages/core/src/${file}`, import.meta.url));

export default defineConfig({
  resolve: {
    // Tests run against sources, so no build step is needed first.
    alias: [
      { find: /^@scrollframe\/core$/, replacement: source("index.ts") },
      { find: /^@scrollframe\/core\/internal$/, replacement: source("internal.ts") },
    ],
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
