#!/usr/bin/env node
// Writes the version of @scrollframe/element in the CDN addresses of the docs: what they explain is what
// that version does. `pnpm version-packages` runs it after `changeset version`; packages/cli/test/reference.test.ts
// fails when they differ.
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root), "utf8");
const [major, minor] = JSON.parse(read("packages/element/package.json")).version.split(".");

for (const file of ["README.md", "docs/reference.md", "packages/element/README.md"]) {
  const before = read(file);
  const after = before.replace(/element@\d+\.\d+(?=[/"`])/g, `element@${major}.${minor}`);
  if (after === before) continue;
  writeFileSync(new URL(file, root), after);
  console.log(`${file}: element@${major}.${minor}`);
}
