import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const run = vi.hoisted(() => ({ loaded: 0, runCli: vi.fn(async () => 7) }));
vi.mock("../src/run.js", () => {
  run.loaded++;
  return { runCli: run.runCli };
});

const versions = Object.getOwnPropertyDescriptor(process, "versions")!;
let stderr = "";

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  run.loaded = 0;
  stderr = "";
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += chunk;
    return true;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(process, "versions", versions);
  process.exitCode = undefined;
});

/** Runs the command's entry as if Node had this version. */
async function start(node: string) {
  Object.defineProperty(process, "versions", { ...versions, value: { ...process.versions, node } });
  await import("../src/cli.js");
  await vi.waitFor(() => expect(process.exitCode).toBeDefined());
  return process.exitCode;
}

it.each(["18.20.8", "20.19.0", "21.7.3", "22.0.0", "22.11.0"])("with Node %s it says which one it needs and loads nothing else", async (node) => {
  expect(await start(node)).toBe(1);
  expect(stderr).toBe(
    `Scrollframe needs Node.js 22.12 or later, and this is ${node}. Install a newer one from https://nodejs.org and run the command again.\n`,
  );
  expect(run.loaded).toBe(0);
});

it.each(["22.12.0", "23.0.0", "24.15.0", "100.0.0"])("with Node %s it runs, and ends with the exit code of the command", async (node) => {
  expect(await start(node)).toBe(7);
  expect(run.runCli).toHaveBeenCalledWith(process.argv.slice(2), process);
  expect(stderr).not.toContain("Scrollframe needs");
});

it("asks for the same version as package.json", () => {
  const { engines } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  expect(engines).toEqual({ node: ">=22.12.0" });
});
