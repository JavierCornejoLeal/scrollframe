import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseManifest, type FrameSet } from "@scrollframe/core";
import { selectFrameSet } from "../../core/src/manifest.js";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ordinaryCommand, retryCommand } from "../src/closing.js";
import { generateSequence, resolveFfmpeg } from "../src/generate.js";
import { HELP, UsageError, buildManifest, parseCommandLine, planAdaptiveSets, planOutputSets } from "../src/options.js";
import { runCli } from "../src/run.js";

const ffmpeg = resolveFfmpeg();
const hasFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
const scratch = mkdtempSync(join(tmpdir(), "scrollframe-4k-"));
sharp.cache(false); // it keeps the files it read open, and Windows cannot replace or remove those
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const at = (...names: string[]) => join(scratch, ...names);

function parse(...argv: string[]) {
  const parsed = parseCommandLine(argv);
  if (parsed === "help") throw new Error("unexpected help");
  return parsed;
}
const WITH_WIDTHS =
  "--4k cannot be used with --widths, which can already make a size of up to 7680. For example: --widths 1280,1920,3840. Leave out --widths to add 4K to the usual sizes.";

describe("--4k", () => {
  it("is off unless it is given, and in the help", () => {
    expect(parse("a.mp4").generate).not.toHaveProperty("fourK", true);
    expect(parse("a.mp4", "--4k").generate.fourK).toBe(true);
    expect(HELP).toMatch(/^ {6}--4k /m);
  });

  it("is refused with --widths, also from edit and the generator", async () => {
    expect(() => parse("a.mp4", "--4k", "-w", "720,1280,3840")).toThrowError(new UsageError(WITH_WIDTHS));
    for (const argv of [["a.mp4", "--4k", "-w", "720,1280,3840"], ["edit", "a.mp4", "--4k", "-w", "720,1280,3840"]]) {
      let stderr = "";
      const io = { stdout: { write: () => {} }, stderr: { write: (text: string) => (stderr += text) } };
      expect(await runCli(argv, io, { cwd: scratch, interactive: false })).toBe(2);
      expect(stderr).toBe(`${WITH_WIDTHS}\n\n${HELP}`);
    }
    writeFileSync(at("any.mp4"), "");
    const { generate } = parse(at("any.mp4"), "-w", "720,1280,3840");
    await expect(generateSequence({ ...generate, fourK: true })).rejects.toThrow(WITH_WIDTHS);
  });

  it("is repeated in the commands printed", () => {
    const { generate, scaffold } = parse("a.mp4", "--4k", "--focus", "30%");
    expect(retryCommand(generate, scaffold, null)).toBe("npx @scrollframe/cli a.mp4 --force --focus 30 --4k -o public/sequence");
    expect(ordinaryCommand(generate, scaffold)).toContain(" --4k ");
    expect(ordinaryCommand(parse("a.mp4").generate, scaffold)).not.toContain("4k");
  });

  const full = (width: number, height: number) =>
    planAdaptiveSets(width, height, true).filter((set) => set.maxAspectRatio === undefined).map((set) => [set.name, set.width, set.height, set.maxViewportWidth]);
  it.each([
    [3840, 2160, [["desktop", 1920, 1080, 1920], ["large", 2560, 1440, 2560], ["4k", 3840, 2160, null]]],
    [3200, 1800, [["desktop", 1920, 1080, 1920], ["large", 2560, 1440, 2560], ["4k", 3200, 1800, null]]],
    [2816, 1584, [["desktop", 1920, 1080, 1920], ["large", 2560, 1440, null]]], // not clearly wider than 2560
    [1920, 1080, [["desktop", 1920, 1080, null]]],
    [2160, 3840, [["mobile", 1080, 1920, 767], ["desktop", 1920, 3413, 1920], ["large", 2160, 3840, null]]],
  ])("full frames of a video of %dx%d", (width, height, sets) => {
    expect(full(width, height)).toEqual(sets);
  });

  it("adds one set and its lighter one, and changes nothing else", () => {
    const plain = planOutputSets(parse("a.mp4").generate, 3840, 2160);
    const wide = planOutputSets(parse("a.mp4", "--4k").generate, 3840, 2160);
    expect(wide.sets.slice(0, 3)).toEqual(plain.sets.slice(0, 3));
    expect(wide.sets[3]).toEqual({ ...plain.sets[3], maxViewportWidth: 2560 });
    expect(wide.sets.slice(4)).toEqual([{ name: "4k", dir: "4k", maxViewportWidth: null, width: 3840, height: 2160, quality: 84 }]);
    expect(wide.lightSets.slice(0, 4)).toEqual(plain.lightSets);
    expect(wide.lightSets.slice(4)).toEqual([{ name: "4k-light", dir: "4k-light", width: 2304, height: 1296, base: "4k", quality: 84 }]);
    const own = planOutputSets(parse("a.mp4", "--4k", "--mobile", "b.mp4", "--tablet", "c.mp4").generate, 3840, 2160, {
      mobile: { width: 1080, height: 1920 },
      tablet: { width: 1080, height: 1440 },
    });
    expect(own.sets.map(({ name }) => name)).toEqual(["mobile", "tablet", "desktop", "large", "4k"]);
  });

  it("is what screens with the pixels for it get", () => {
    const { sets } = planOutputSets(parse("a.mp4", "--4k").generate, 3840, 2160);
    const manifest = parseManifest(buildManifest({ baseUrl: "/s" }, 2, sets.map(({ quality: _quality, ...set }): FrameSet => set)));
    const chosen = (width: number, height: number, density: number) => selectFrameSet(manifest, width, height, density).name;
    expect(chosen(1512, 850, 2)).toBe("4k"); // MacBook
    expect(chosen(3840, 2000, 1)).toBe("4k");
    expect(chosen(2560, 1300, 1)).toBe("large");
    expect(chosen(1920, 1000, 1)).toBe("desktop");
    expect(chosen(390, 844, 3)).toBe("mobile");
  });
});

describe.skipIf(!hasFfmpeg)("--4k: generation", () => {
  const big = at("big.mp4");
  const hd = at("hd.mp4");
  beforeAll(() => {
    for (const [file, size] of [[big, "3840x2160"], [hd, "1280x720"]]) {
      spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc=size=${size}:rate=4:duration=0.5`, "-preset", "ultrafast", file!]);
    }
  }, 60_000);
  const put = (file: string, text: string) => {
    mkdirSync(dirname(at(file)), { recursive: true });
    writeFileSync(at(file), text);
  };
  async function cli(...argv: string[]) {
    const out = { stdout: "", stderr: "" };
    const io = { stdout: { write: (text: string) => (out.stdout += text) }, stderr: { write: (text: string) => (out.stderr += text) } };
    return { code: await runCli([...argv, "-f", "2"], io, { cwd: scratch, interactive: false }), ...out };
  }
  const names = (out: string) => readdirSync(at(out)).sort();
  const USUAL = ["desktop", "desktop-light", "large", "large-light", "manifest.json", "mobile", "mobile-light", "tablet", "tablet-light"];
  const WITH_4K = ["4k", "4k-light", ...USUAL];

  it("writes them, and --force without it takes them away but never a folder of the user's", async () => {
    const made = await cli(big, "--4k", "-o", at("made"));
    expect([made.code, made.stderr]).toEqual([0, ""]);
    expect(made.stdout).toMatch(/^ {2}4k +3840x2160 {2}/m);
    expect(made.stdout).toMatch(/^ {2}4k-light +2304x1296 {2}/m);
    expect(made.stdout).not.toContain("--4k");
    expect(names("made")).toEqual(WITH_4K);
    const { width, height } = await sharp(readFileSync(at("made/4k/frame-0001.webp"))).metadata();
    expect([width, height]).toEqual([3840, 2160]);
    expect(await cli(big, "-o", at("made"), "--force")).toMatchObject({ code: 0, stderr: "" });
    expect(names("made")).toEqual(USUAL);

    // The same name, in a sequence whose manifest does not have it: it was there before --4k existed.
    put("made/4k/frame-0001.webp", "mine");
    expect(await cli(big, "-o", at("made"), "--force")).toMatchObject({ code: 0, stderr: "" });
    expect(readFileSync(at("made/4k/frame-0001.webp"), "utf8")).toBe("mine");
    const refused = await cli(big, "-o", at("made"), "--force", "--4k");
    expect(refused).toMatchObject({
      code: 2,
      stderr: `${at("made/4k")} is not Scrollframe's, and the new frames need that name. Move it or choose another folder with -o.\n`,
    });
    expect(refused.stdout).not.toContain("Extracting");
    expect(names("made")).toEqual(["4k", ...USUAL]);
  }, 120_000);

  it("goes on without it and says so when the video is not clearly wider than 2560", async () => {
    expect((await cli(hd, "-o", at("plain"))).stdout).not.toContain("--4k");
    const { code, stdout, stderr } = await cli(hd, "--4k", "-o", at("small"));
    expect([code, stderr]).toEqual([0, ""]);
    expect(stdout.match(/^.*--4k.*$/gm)).toEqual(["Without --4k: this video is 1280 px wide, and that size is for those clearly wider than 2560 px."]);
    expect(names("small")).toEqual(names("plain"));
    for (const file of ["desktop/frame-0001.webp", "tablet-light/poster.webp"]) expect(readFileSync(at("small", file))).toEqual(readFileSync(at("plain", file)));
  }, 60_000);
});
