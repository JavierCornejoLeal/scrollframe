import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file: string) => readFileSync(join(root, file), "utf8");

describe("@scrollframe/cli is only a command", () => {
  it.each(["@scrollframe/cli", "@scrollframe/cli/dist/cli.js"])("%s cannot be imported", (specifier) => {
    // A package can import itself by name, through the same `exports` everyone else gets.
    const script = `import(${JSON.stringify(specifier)}).then(() => "imported", (error) => error.code).then(console.log)`;
    const { stdout } = spawnSync(process.execPath, ["-e", script], { cwd: root, encoding: "utf8" });
    expect(stdout).toBe("ERR_PACKAGE_PATH_NOT_EXPORTED\n");
  });

  it("publishes the command and nothing to import", () => {
    const manifest = JSON.parse(read("package.json"));
    expect(manifest.bin).toEqual({ scrollframe: "./dist/cli.js" });
    expect(manifest).not.toHaveProperty("main");
    expect(manifest).not.toHaveProperty("types");
    expect(Object.keys(manifest.exports)).toEqual(["./package.json"]);
  });
});
