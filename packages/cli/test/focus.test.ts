import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseManifest } from "@scrollframe/core";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateSequence, resolveFfmpeg } from "../src/generate.js";
import { HELP, UsageError, cropLeft, parseCliArgs, type GenerateOptions } from "../src/options.js";
import { runCli, type RunDeps } from "../src/run.js";
import { withoutQuality } from "./before-swap.js";

function options(argv: string[]): GenerateOptions {
  const parsed = parseCliArgs(argv);
  if (parsed === "help") throw new Error("unexpected help");
  return parsed;
}

const ffmpeg = resolveFfmpeg();
const hasFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
const scratch = mkdtempSync(join(tmpdir(), "scrollframe-focus-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const at = (name: string) => join(scratch, name);

async function cli(argv: string[], deps: Partial<RunDeps> = {}) {
  let stdout = "";
  let stderr = "";
  const code = await runCli(
    argv,
    { stdout: { write: (chunk) => (stdout += chunk) }, stderr: { write: (chunk) => (stderr += chunk) } },
    { cwd: scratch, interactive: false, ...deps },
  );
  return { code, stdout, stderr };
}

const WIDTHS_ERROR =
  "--focus cannot be used with --widths: those sizes are not cropped, so there is nothing to move. Leave out --widths to get crops for phones and tablets.";
const invalid = (value: string) =>
  `--focus must be a percentage of the width from 0% to 100%, or left, center or right; two values are phone,tablet, and a range moves while scrolling. For example: --focus 70%, --focus 70%,60% or --focus 26%-74% (got "${value}").`;

describe("cropLeft", () => {
  it("50% is the centred crop of always, for even and odd widths", () => {
    for (let width = 2; width <= 400; width++) {
      for (let kept = 1; kept <= width; kept++) {
        if (cropLeft(width, kept, 50) !== Math.floor((width - kept) / 2)) expect.fail(`${width} ${kept}`);
      }
    }
    expect([cropLeft(3840, 1296, 50), cropLeft(1921, 648, 50), cropLeft(1920, 647, 50)]).toEqual([1272, 636, 636]);
  });

  it.each([
    [0, 0],
    [16, 0], // 160 - 200 would start outside
    [20, 0],
    [30, 100],
    [33.35, 133],
    [70, 500],
    [80, 600],
    [81, 600],
    [100, 600],
  ])("%d%% of 1000 px keeps 400 px from %d", (focus, left) => {
    expect(cropLeft(1000, 400, focus)).toBe(left);
  });

  it("a crop as wide as the video cannot move", () => {
    expect([0, 50, 100].map((focus) => cropLeft(641, 641, focus))).toEqual([0, 0, 0]);
  });
});

describe("--focus: options", () => {
  it.each([
    ["70%", 70, 70],
    ["70", 70, 70],
    ["0%", 0, 0],
    ["100%", 100, 100],
    ["33.5%", 33.5, 33.5],
    ["left", 0, 0],
    ["center", 50, 50],
    ["right", 100, 100],
    ["70%,60%", 70, 60],
    ["right, 12.5", 100, 12.5],
  ])("%s", (value, mobile, tablet) => {
    expect(options(["a.mp4", "--focus", value]).focus).toEqual({ mobile, tablet });
  });

  it("is optional and documented", () => {
    expect(options(["a.mp4"]).focus).toBeUndefined();
    expect(HELP).toMatch(/--focus <x>/);
  });

  it.each(["", "middle", "101%", "100.1", "-1%", "70%%", "1e1", "70%,", "70%,60%,50%", "70%,top"])('"%s" is an error with an example', async (value) => {
    const argv = ["a.mp4", `--focus=${value}`];
    expect(() => parseCliArgs(argv)).toThrowError(new UsageError(invalid(value)));
    expect(await cli(argv)).toEqual({ code: 2, stdout: "", stderr: `${invalid(value)}\n\n${HELP}` });
  });

  it("with --widths is an error that explains why", async () => {
    const argv = ["a.mp4", "--focus", "70%", "-w", "720,1280,1920"];
    expect(await cli(argv)).toEqual({ code: 2, stdout: "", stderr: `${WIDTHS_ERROR}\n\n${HELP}` });
    // Also for callers of the API, which do not go through the parser.
    const video = at("exists.mp4");
    writeFileSync(video, "");
    const given = { ...options([video, "-w", "720,1280,1920"]), focus: { mobile: 70, tablet: 70 } };
    await expect(generateSequence(given)).rejects.toThrow(new UsageError(WIDTHS_ERROR));
  });

  it.each([
    [["--focus", "70%,60%"], " --focus 70,60 "],
    [["--focus", "right"], " --focus 100 "],
    [["--focus", "33.5%,left"], ' --focus "33.5,0" '],
    [["--focus", "center"], " --focus 50 "],
    [[], null],
  ])("the retry command repeats %j", async (flag, printed) => {
    const { stdout } = await cli(["hero.mp4", ...flag], {
      interactive: true,
      ask: async () => "n",
      generate: async (given) => ({
        manifestPath: "m",
        bytesBySet: {},
        manifest: { ...parseManifest({ version: 1, frameCount: 2, baseUrl: given.baseUrl, pattern: "{index}", padding: 4, poster: "p", sets: [{ name: "d", dir: "d", width: 2, height: 2, maxViewportWidth: null }] }), lightSets: undefined },
      }),
    });
    expect(stdout).toContain("npx @scrollframe/cli hero.mp4 --force ");
    if (printed) expect(stdout).toContain(printed);
    else expect(stdout).not.toContain("--focus");
  });
});

describe.skipIf(!hasFfmpeg)("--focus: generation", () => {
  /** A clip whose left, middle and right thirds are red, green and blue. */
  const thirds = (name: string, width: number, height: number) => {
    const third = width / 3;
    const boxes = `drawbox=x=${third}:w=${third}:color=lime:t=fill,drawbox=x=${2 * third}:w=${third}:color=blue:t=fill`;
    const source = `color=red:size=${width}x${height}:rate=10:duration=0.5`;
    const made = spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", source, "-vf", boxes, at(name)]);
    if (made.status !== 0) throw new Error(made.stderr.toString());
  };
  beforeAll(() => {
    thirds("main.mp4", 1920, 1080);
    thirds("phone.mp4", 180, 320);
  }, 60_000);

  /** The colours at 10%, 50% and 90% of the width of an image, such as "RGB". */
  const colours = async (file: string) => {
    const { data, info } = await sharp(readFileSync(file)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return [0.1, 0.5, 0.9]
      .map((x) => {
        const from = (Math.floor(info.height / 2) * info.width + Math.floor(x * info.width)) * 3;
        const pixel = [...data.subarray(from, from + 3)];
        return "RGB"[pixel.indexOf(Math.max(...pixel))];
      })
      .join("");
  };
  /** Every file written, with its content. */
  const files = (out: string) =>
    Object.fromEntries(
      readdirSync(out, { recursive: true })
        .map(String)
        .sort()
        .filter((file) => statSync(join(out, file)).isFile())
        .map((file) => [file, readFileSync(join(out, file)).toString("base64")]),
    );
  const summary = (stdout: string) => stdout.split("\nDone:")[0]!;
  const run = async (out: string, ...argv: string[]) => {
    const result = await cli([at("main.mp4"), "-o", at(out), "-b", "/s", "-f", "2", ...argv]);
    expect([result.code, result.stderr]).toEqual([0, ""]);
    return result.stdout;
  };

  it.each([
    // The phone crop is 648 px wide and the tablet one 864, in thirds of 640.
    ["left", "RRR", "RRG", "mobile on 0%, tablet on 0%"],
    ["center", "GGG", "RGB", "mobile on 50%, tablet on 50%"],
    ["right", "BBB", "GBB", "mobile on 100%, tablet on 100%"],
    ["70%,30%", "GBB", "RRG", "mobile on 70%, tablet on 30%"],
  ])("%s moves the crops, their light sets and their posters", async (focus, mobile, tablet, told) => {
    const out = `thirds-${focus}`;
    const stdout = await run(out, "--focus", focus);
    for (const [set, expected] of [["mobile", mobile], ["tablet", tablet], ["desktop", "RGB"]] as const) {
      for (const dir of [set, `${set}-light`]) {
        for (const file of ["poster.webp", "frame-0000.webp", "frame-0001.webp"]) {
          expect([dir, file, await colours(join(at(out), dir, file))]).toEqual([dir, file, expected]);
        }
      }
    }
    expect(summary(stdout)).toContain(`\n  (crops centred by --focus: ${told})\n`);
  }, 60_000);

  it("without it everything is as before, and 50% gives the same files", async () => {
    const before = await run("none");
    const centred = await run("half", "--focus", "50%");
    expect(withoutQuality(summary(before)).replace(/\d+\.\d MB/g, "# MB").split("\n")).toEqual([
      "Extracting 2 frames from 0.50s of video...",
      "  mobile        648x1080  # MB",
      "  tablet        864x1080  # MB",
      "  desktop       1920x1080  # MB",
      "  mobile-light  388x646  # MB",
      "  tablet-light  518x648  # MB",
      "  desktop-light 1152x648  # MB",
      "  (*-light: used instead of their set only on a slow connection)",
      "",
    ]);
    expect(summary(centred).replace("  (crops centred by --focus: mobile on 50%, tablet on 50%)\n", "")).toBe(summary(before));
    expect(files(at("half"))).toEqual(files(at("none")));
    expect(JSON.parse(readFileSync(at("none/manifest.json"), "utf8"))).toEqual({
      version: 1,
      frameCount: 2,
      baseUrl: "/s",
      pattern: "frame-{index}.webp",
      padding: 4,
      poster: "poster.webp",
      blockOverscroll: false,
      sets: [
        { name: "mobile", dir: "mobile", maxViewportWidth: 767, maxAspectRatio: 0.6, width: 648, height: 1080 },
        { name: "tablet", dir: "tablet", maxViewportWidth: 1023, maxAspectRatio: 0.8, width: 864, height: 1080 },
        { name: "desktop", dir: "desktop", maxViewportWidth: null, width: 1920, height: 1080 },
      ],
      lightSets: [
        { name: "mobile-light", dir: "mobile-light", width: 388, height: 646, base: "mobile" },
        { name: "tablet-light", dir: "tablet-light", width: 518, height: 648, base: "tablet" },
        { name: "desktop-light", dir: "desktop-light", width: 1152, height: 648, base: "desktop" },
      ],
      scrollLength: "300vh",
    });
  }, 60_000);

  it("a screen with its own video ignores it", async () => {
    const stdout = await run("own", "--mobile", at("phone.mp4"), "--focus", "right");
    expect(await colours(at("own/mobile/poster.webp"))).toBe("RGB");
    expect(await colours(at("own/tablet/poster.webp"))).toBe("GBB");
    expect(summary(stdout)).toContain("\n  (crops centred by --focus: tablet on 100%)\n");
  }, 60_000);

  it.each([
    ["both screens have their own video", "main.mp4", ["--mobile", "phone.mp4", "--tablet", "phone.mp4"]],
    ["the main video is portrait", "phone.mp4", []],
  ])("goes on and says it had nothing to move when %s", async (name, main, own) => {
    const out = at(`nothing ${name}`);
    const argv = own.map((arg) => (arg.startsWith("--") ? arg : at(arg)));
    const { code, stdout, stderr } = await cli([at(main), ...argv, "-o", out, "-f", "2", "--focus", "left"]);
    expect([code, stderr, existsSync(join(out, "manifest.json"))]).toEqual([0, "", true]);
    expect(stdout.match(/^.*--focus.*$/gm)).toEqual(["  (--focus had nothing to move: no set is a crop)"]);
  }, 60_000);
});
