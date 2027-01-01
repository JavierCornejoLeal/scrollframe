import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELP } from "../src/options.js";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const reference = read("docs/reference.md");
const block = (source: string, start: RegExp) => {
  const from = source.search(start);
  expect(from, String(start)).toBeGreaterThanOrEqual(0);
  return source.slice(from, source.indexOf("\n}", from));
};
const members = (source: string) => [...source.matchAll(/^ {2}(?:"([\w-]+)"|(\w+))\??:/gm)].map((m) => m[1] ?? m[2]!);

/** docs/reference.md is what a version promises to keep: nothing public is left out of it. */
describe("docs/reference.md", () => {
  it.each(["README.md", "docs/reference.md", "packages/element/README.md"])("%s loads from the CDN the version it explains", (file) => {
    const [major, minor] = JSON.parse(read("packages/element/package.json")).version.split(".");
    const versions = read(file).match(/element@[\w.]+/g) ?? [];
    expect(versions.length).toBeGreaterThanOrEqual(2);
    expect([...new Set(versions)]).toEqual([`element@${major}.${minor}`]);
  });

  it("has every option of the command", () => {
    const flags = [...new Set(HELP.match(/--[a-z\d][a-z-]+/g))];
    expect(flags.length).toBeGreaterThan(15);
    expect(flags.filter((flag) => !reference.includes(`\`${flag}\``))).toEqual([]);
  });

  it.each([
    ["the engine", "packages/core/src/sequence.ts", /export interface ScrollSequenceOptions/, 11],
    ["the React component", "packages/react/src/index.tsx", /export interface ScrollSequenceProps/, 11],
    ["manifest.json", "packages/core/src/manifest.ts", /export interface SequenceManifest/, 8],
  ])("has every option of %s", (_name, path, start, atLeast) => {
    const names = members(block(read(path), start));
    expect(names.length).toBeGreaterThanOrEqual(atLeast);
    expect(names.filter((name) => !reference.includes(`\`${name}\``))).toEqual([]);
  });

  it("has every attribute and event of the element", () => {
    const source = read("packages/element/src/index.ts");
    const attributes = [.../observedAttributes[^[]*\[([^\]]+)\]|OBSERVED[^[]*\[([^\]]+)\]/.exec(source)!].slice(1).join("").match(/[a-z-]+/g)!;
    const events = [...new Set(source.match(/sf-(?:progress|ready|error)/g))];
    expect(attributes.length).toBe(6);
    expect(events.length).toBe(3);
    expect([...attributes, ...events].filter((name) => !reference.includes(`\`${name}\``))).toEqual([]);
  });
});
