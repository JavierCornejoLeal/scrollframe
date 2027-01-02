// Size budgets: gzip size (default level) of each package's built entry, in bytes.
// Run after `pnpm build`; this script never builds. Fails when an entry is missing, empty,
// or over its budget. Optional first argument: repository root (defaults to this repo).
import { readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

// Core went from 8700 to 9200 and the element from 11800 to 12300 for the sharp picture at rest: light
// frames while the scroll moves, and the one on screen in full quality once it stops.
const BUDGETS = [
  { file: "packages/core/dist/index.js", limit: 9200 },
  { file: "packages/core/dist/internal.js", limit: 4800 },
  { file: "packages/react/dist/index.js", limit: 1250 },
  { file: "packages/element/dist/index.global.js", limit: 12300 },
];

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), ".."));
let failed = false;

for (const { file, limit } of BUDGETS) {
  const path = join(root, file);
  let stat;
  try {
    stat = statSync(path);
  } catch {
    console.error(`FAIL ${file}: missing (run pnpm build first)`);
    failed = true;
    continue;
  }
  if (!stat.isFile() || stat.size === 0) {
    console.error(`FAIL ${file}: empty`);
    failed = true;
    continue;
  }
  const gzip = gzipSync(readFileSync(path)).length;
  if (gzip > limit) {
    console.error(`FAIL ${file}: ${gzip} B gzip > ${limit} B budget`);
    failed = true;
  } else {
    console.log(`ok   ${file}: ${gzip} B gzip <= ${limit} B budget`);
  }
}

process.exit(failed ? 1 : 0);
