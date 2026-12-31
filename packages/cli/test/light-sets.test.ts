import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { generateSequence, resolveFfmpeg } from "../src/generate.js";
import { HELP, buildManifest, parseCliArgs, planAdaptiveSets, planLightSets, planOutputSets, type GenerateOptions } from "../src/options.js";

function options(argv: string[]): GenerateOptions {
  const parsed = parseCliArgs(argv);
  if (parsed === "help") throw new Error("unexpected help");
  return parsed;
}

const light = (width: number, height: number) =>
  planLightSets(planAdaptiveSets(width, height)).map((set) => [set.name, set.dir, set.width, set.height, set.base, set.quality]);

describe("--no-light-sets", () => {
  it("light sets are on by default and the flag turns them off", () => {
    expect(options(["a.mp4"]).lightSets).toBe(true);
    expect(options(["a.mp4", "--no-light-sets"]).lightSets).toBe(false);
  });

  it("is documented in the help", () => {
    expect(HELP).toContain("--no-light-sets");
    expect(HELP).toMatch(/slow connection/);
  });
});

describe("planning light sets", () => {
  it("4K landscape: one light set per set, 0.6 of its width, even sizes, same quality", () => {
    expect(light(3840, 2160)).toEqual([
      ["mobile-light", "mobile-light", 778, 1296, "mobile", 82],
      ["tablet-light", "tablet-light", 864, 1080, "tablet", 84],
      ["desktop-light", "desktop-light", 1152, 648, "desktop", 84],
      ["large-light", "large-light", 1536, 864, "large", 84],
    ]);
  });

  it("720p: 345.6 rounds to an even 346, and a light set under 320 wide is skipped", () => {
    // mobile is 432 wide: 0.6 of it is 260, under 320.
    expect(light(1280, 720)).toEqual([
      ["tablet-light", "tablet-light", 346, 432, "tablet", 84],
      ["desktop-light", "desktop-light", 768, 432, "desktop", 84],
    ]);
  });

  it("320 wide is kept, 318 is not", () => {
    const set = (name: string, width: number) => ({ name, dir: name, maxViewportWidth: null, width, height: 300, quality: 80 });
    expect(planLightSets([set("a", 534), set("b", 530)]).map((s) => [s.name, s.width, s.height])).toEqual([["a-light", 320, 180]]);
  });

  it("a cropped set keeps its crop shape", () => {
    const [mobile] = planLightSets(planAdaptiveSets(3840, 2160));
    // 3:5 like the mobile crop it comes from.
    expect(mobile!.width / mobile!.height).toBeCloseTo(0.6, 2);
  });
});

describe("planOutputSets", () => {
  it("adaptive sets are planned exactly as before, plus the light sets", () => {
    const { sets, lightSets } = planOutputSets(options(["a.mp4"]), 3840, 2160);
    expect(sets).toEqual([
      { name: "mobile", dir: "mobile", maxViewportWidth: 767, maxAspectRatio: 0.6, width: 1296, height: 2160, quality: 82 },
      { name: "tablet", dir: "tablet", maxViewportWidth: 1023, maxAspectRatio: 0.8, width: 1440, height: 1800, quality: 84 },
      { name: "desktop", dir: "desktop", maxViewportWidth: 1920, width: 1920, height: 1080, quality: 84 },
      { name: "large", dir: "large", maxViewportWidth: null, width: 2560, height: 1440, quality: 84 },
    ]);
    expect(lightSets.map((set) => set.name)).toEqual(["mobile-light", "tablet-light", "desktop-light", "large-light"]);
  });

  it("--quality applies to the light sets too", () => {
    const { lightSets } = planOutputSets(options(["a.mp4", "-q", "60"]), 3840, 2160);
    expect(lightSets.map((set) => set.quality)).toEqual([60, 60, 60, 60]);
  });

  it("--widths plans no light sets", () => {
    const { sets, lightSets } = planOutputSets(options(["a.mp4", "-w", "720,1280,1920"]), 3840, 2160);
    expect(sets.map((set) => [set.name, set.width, set.height, set.quality])).toEqual([
      ["mobile", 720, 405, 80],
      ["tablet", 1280, 720, 80],
      ["desktop", 1920, 1080, 80],
    ]);
    expect(lightSets).toEqual([]);
  });

  it("--no-light-sets plans none", () => {
    expect(planOutputSets(options(["a.mp4", "--no-light-sets"]), 3840, 2160).lightSets).toEqual([]);
  });
});

describe("buildManifest", () => {
  const sets = [{ name: "desktop", dir: "desktop", maxViewportWidth: null, width: 1280, height: 720 }];

  it("writes lightSets after sets, naming their base", () => {
    const manifest = buildManifest({ baseUrl: "/s" }, 10, sets, [
      { name: "desktop-light", dir: "desktop-light", width: 768, height: 432, base: "desktop" },
    ]);
    expect(Object.keys(manifest)).toEqual(["version", "frameCount", "baseUrl", "pattern", "padding", "poster", "blockOverscroll", "sets", "lightSets"]);
    expect(manifest.lightSets).toEqual([{ name: "desktop-light", dir: "desktop-light", width: 768, height: 432, base: "desktop" }]);
  });

  it("writes no lightSets key when there are none", () => {
    expect(buildManifest({ baseUrl: "/s" }, 10, sets, [])).not.toHaveProperty("lightSets");
    expect(buildManifest({ baseUrl: "/s" }, 10, sets)).not.toHaveProperty("lightSets");
  });
});

const ffmpeg = resolveFfmpeg();
const hasFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
const scratch = mkdtempSync(join(tmpdir(), "scrollframe-light-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe.skipIf(!hasFfmpeg)("generateSequence writes the light sets", () => {
  const video = join(scratch, "clip.mp4");
  const raw = (out: string) => JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));

  it("encodes them like their base, lists them, and counts their bytes", async () => {
    spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=1280x720:rate=30:duration=2", video]);
    const out = join(scratch, "default");
    const lines: string[] = [];
    const result = await generateSequence(options([video, "-o", out, "-f", "4"]), (line) => lines.push(line));

    const manifest = raw(out);
    expect(manifest.sets.map((set: { name: string }) => set.name)).toEqual(["mobile", "tablet", "desktop"]);
    expect(manifest.lightSets).toEqual([
      { name: "tablet-light", dir: "tablet-light", width: 346, height: 432, base: "tablet" },
      { name: "desktop-light", dir: "desktop-light", width: 768, height: 432, base: "desktop" },
    ]);
    expect(result.manifest).toEqual(manifest);
    for (const set of manifest.lightSets) {
      expect(readdirSync(join(out, set.dir)).sort()).toEqual(["frame-0000.webp", "frame-0001.webp", "frame-0002.webp", "frame-0003.webp", "poster.webp"]);
      const { width, height } = await sharp(readFileSync(join(out, set.dir, "frame-0003.webp"))).metadata();
      expect([width, height]).toEqual([set.width, set.height]);
      expect(result.bytesBySet[set.name]).toBeGreaterThan(0);
      expect(lines.some((line) => new RegExp(`^\\s+${set.name}\\s+${set.width}x${set.height}\\s`).test(line))).toBe(true);
    }

    // Same crop as the tablet set: its frame scaled down looks like the light one. Frames are read into buffers:
    // sharp opening a path keeps it open on Windows, and the --force test below then cannot rename the folder.
    const pixels = async (file: string) =>
      (await sharp(readFileSync(file)).resize(346, 432, { fit: "fill" }).removeAlpha().raw().toBuffer()) as Buffer;
    const [tablet, tabletLight] = await Promise.all([
      pixels(join(out, "tablet", "frame-0000.webp")),
      pixels(join(out, "tablet-light", "frame-0000.webp")),
    ]);
    let diff = 0;
    for (let i = 0; i < tablet.length; i++) diff += Math.abs(tablet[i]! - tabletLight[i]!);
    expect(diff / tablet.length).toBeLessThan(12);
  }, 60_000);

  it("--widths writes none, and --force removes the previous ones", async () => {
    const out = join(scratch, "default");
    const result = await generateSequence(options([video, "-o", out, "-f", "4", "-w", "320,640,1280", "--force"]));
    expect(raw(out)).not.toHaveProperty("lightSets");
    expect(Object.keys(result.bytesBySet)).toEqual(["mobile", "tablet", "desktop"]);
    expect(existsSync(join(out, "tablet-light"))).toBe(false);
    expect(existsSync(join(out, "desktop-light"))).toBe(false);
  }, 60_000);

  it("--no-light-sets writes none", async () => {
    const out = join(scratch, "none");
    await generateSequence(options([video, "-o", out, "-f", "4", "--no-light-sets"]));
    expect(raw(out)).not.toHaveProperty("lightSets");
    expect(readdirSync(out).sort()).toEqual(["desktop", "manifest.json", "mobile", "tablet"]);
  }, 60_000);
});
