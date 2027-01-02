import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { expect, it, onTestFinished } from "vitest";
import { resolveFfmpeg } from "../src/generate.js";
import { startComparison } from "../src/quality.js";

const ffmpeg = resolveFfmpeg();
sharp.cache(false); // it keeps the files it read open, and Windows cannot remove those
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

it.skipIf(!hasVmaf)("if a frame cannot be read halfway, there is no figure from the others", async () => {
  const out = mkdtempSync(join(tmpdir(), "scrollframe-keep-"));
  onTestFinished(() => rmSync(out, { recursive: true, force: true }));
  const set = { name: "desktop", dir: "desktop", width: 64, height: 36 };
  const pixels = Buffer.alloc(64 * 36 * 3, 90);
  const frame = (index: number) => join(out, `${index}.webp`);
  for (const index of [0, 1]) writeFileSync(frame(index), await sharp(pixels, { raw: { width: 64, height: 36, channels: 3 } }).webp().toBuffer());
  const comparison = (await startComparison(ffmpeg, out, [set], 2, false, () => {}))!;
  for (const index of [0, 1]) await comparison.keep(set, index, () => Promise.resolve(pixels));
  expect((await comparison.measure((_, index) => frame(index), 2, () => false))?.get("desktop")).toBeGreaterThan(90);
  rmSync(frame(1));
  expect(await comparison.measure((_, index) => frame(index), 2, () => false)).toBeNull();
  await comparison.end();
});
