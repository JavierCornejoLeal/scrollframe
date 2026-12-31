import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

/** With "/" also on Windows, as TypeScript writes them. */
const path = (file: string) => fileURLToPath(new URL(`../../${file}`, import.meta.url)).replaceAll("\\", "/");
const ENTRIES = {
  core: path("core/src/index.ts"),
  "core/internal": path("core/src/internal.ts"),
  element: path("element/src/index.ts"),
  react: path("react/src/index.tsx"),
};

/** The names each entry publishes, types included: `import *` would not show those. */
const program = ts.createProgram(Object.values(ENTRIES), {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  skipLibCheck: true,
  // The sources, so that nothing has to be built first.
  paths: { "@scrollframe/core": [ENTRIES.core], "@scrollframe/core/internal": [ENTRIES["core/internal"]] },
});
const checker = program.getTypeChecker();

function exportsOf(entry: keyof typeof ENTRIES): { values: string[]; types: string[] } {
  const values: string[] = [];
  const types: string[] = [];
  const source = program.getSourceFile(ENTRIES[entry]);
  const symbols = source ? checker.getExportsOfModule(checker.getSymbolAtLocation(source)!) : [];
  for (const symbol of symbols) {
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    (target.flags & ts.SymbolFlags.Value ? values : types).push(symbol.name);
  }
  return { values: values.sort(), types: types.sort() };
}

// Everything here is a promise to whoever installs the package. Add to a list only on purpose.
it("core exports the engine, the manifest and the stage for server templates", () => {
  expect(exportsOf("core")).toEqual({
    values: ["ManifestError", "ScrollSequence", "parseManifest", "renderStageMarkup"],
    types: ["FrameSet", "LightSet", "PosterMarkupOptions", "ScrollSequenceOptions", "SequenceManifest"],
  });
});

it("core/internal exports only what the other Scrollframe packages use", () => {
  expect(exportsOf("core/internal")).toEqual({
    values: [
      "PROGRESS_CSS_VAR",
      "STAGE_STYLE",
      "captionStyles",
      "frameUrl",
      "posterImage",
      "posterUrl",
      "renderPosterMarkup",
      "spanPage",
      "trackCaptions",
    ],
    types: [],
  });
});

it("element exports the element, how to register it and its stylesheet", () => {
  expect(exportsOf("element")).toEqual({
    values: ["DEFAULT_TAG_NAME", "PROGRESS_CSS_VAR", "ScrollSequenceElement", "defineScrollSequence", "scrollSequenceStyles"],
    types: ["ScrollSequenceErrorDetail", "ScrollSequenceProgressDetail", "SequenceManifest"],
  });
});

it("react exports the component and its props", () => {
  expect(exportsOf("react")).toEqual({
    values: ["PROGRESS_CSS_VAR", "ScrollSequence"],
    types: ["ScrollSequenceProps", "SequenceManifest"],
  });
});

// Its internals can change in any version, so nobody may get another one. pnpm publishes `workspace:*` as that version.
it.each(["cli", "element", "react"])("%s depends on the exact version of core", (name) => {
  const { dependencies } = JSON.parse(readFileSync(path(`${name}/package.json`), "utf8"));
  expect(dependencies["@scrollframe/core"]).toBe("workspace:*");
});
