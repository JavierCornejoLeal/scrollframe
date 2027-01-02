import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { resolveFfmpeg } from "../src/generate.js";
import { startComparison } from "../src/quality.js";

const ffmpeg = resolveFfmpeg();
const hasVmaf = / libvmaf /.test(spawnSync(ffmpeg, ["-hide_banner", "-filters"]).stdout?.toString() ?? "");

it.skipIf(!hasVmaf)("without room to keep the pictures, there are no figures, nothing fails and nothing is left", async () => {
  const out = mkdtempSync(join(tmpdir(), "scrollframe-keep-"));
  onTestFinished(() => rmSync(out, { recursive: true, force: true }));
  const set = { name: "desktop", dir: "desktop", width: 64, height: 36 };
  const comparison = (await startComparison(ffmpeg, out, [set], 2, false, () => {}))!;
  await comparison.keep(set, 0, () => Promise.resolve(Buffer.alloc(64 * 36 * 3)));
  await comparison.keep(set, 1, () => Promise.reject(new Error("ENOSPC")));
  expect(await comparison.measure(() => "", 2, () => false)).toBeNull();
  await comparison.end();
  expect(readdirSync(out)).toEqual([]);
});
